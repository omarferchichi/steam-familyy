import * as crypto from 'crypto';
import * as admin from 'firebase-admin';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { z } from 'zod';
import { encryptSecret, decryptSecret } from './crypto';
import { verifyAdMobSsvQuery } from './ssv';

admin.initializeApp();
const db = admin.firestore();

// 32-byte AES-256-GCM master key stored in Google Cloud Secret Manager
// Set via: firebase functions:secrets:set DROPS_ENCRYPTION_KEY
const DROPS_ENCRYPTION_KEY = defineSecret('DROPS_ENCRYPTION_KEY');

const DEFAULT_CONFIG = {
  dailyFreeUnlockLimit: 5,
  autoDisableReportThreshold: 5,
  maintenanceMode: false,
  donateUrl: 'https://buymeacoffee.com/steamdrop',
  vipMonthlyPriceUsd: 4.99,
  vipYearlyPriceUsd: 39.99,
  bannerSlotsEnabled: true,
  memberCountOffset: 30140,
};

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function levelFromXp(xp: number): number {
  // Progressive curve: Lv.1 = 0, Lv.2 = 100, Lv.3 = 250, Lv.4 = 450...
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1);
}

async function assertAuth(request: { auth?: { uid: string; token: Record<string, unknown> } }): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdminClaim: boolean;
}> {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in is required.');
  }
  const userSnap = await db.collection('users').doc(request.auth.uid).get();
  if (userSnap.exists && userSnap.data()?.disabled === true) {
    throw new HttpsError('permission-denied', 'Your account has been disabled.');
  }
  return {
    uid: request.auth.uid,
    email: String(request.auth.token.email ?? ''),
    emailVerified: request.auth.token.email_verified === true,
    isAdminClaim: request.auth.token.admin === true,
  };
}

/**
 * Dual admin verification: custom claim admin==true AND document in /admins/{uid}
 */
async function assertAdmin(request: { auth?: { uid: string; token: Record<string, unknown> } }): Promise<string> {
  const actor = await assertAuth(request);
  if (!actor.isAdminClaim) {
    throw new HttpsError('permission-denied', 'Admin custom claim required.');
  }
  const adminDoc = await db.collection('admins').doc(actor.uid).get();
  if (!adminDoc.exists) {
    throw new HttpsError('permission-denied', 'Admin allowlist entry missing.');
  }
  return actor.uid;
}

async function writeAuditLog(adminUid: string, action: string, targetId: string, details: Record<string, unknown>): Promise<void> {
  await db.collection('auditLog').add({
    adminUid,
    action,
    targetId,
    details,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

async function bumpDailyStat(field: string, delta = 1): Promise<void> {
  const dateKey = todayKey();
  await db.collection('stats').doc(dateKey).set(
    {
      date: dateKey,
      [field]: admin.firestore.FieldValue.increment(delta),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function getAppConfig() {
  const snap = await db.collection('config').doc('app').get();
  return { ...DEFAULT_CONFIG, ...(snap.exists ? snap.data() : {}) };
}

function isUserVipActive(userData: FirebaseFirestore.DocumentData | undefined): boolean {
  if (!userData || userData.plan !== 'vip') return false;
  if (!userData.vipUntil) return false;
  const expiry = userData.vipUntil.toDate ? userData.vipUntil.toDate() : new Date(userData.vipUntil);
  return expiry.getTime() > Date.now();
}

// =====================================================================
// 1. REWARDED AD SESSION + OFFICIAL ADMOB SSV CALLBACK
// =====================================================================

export const startAdSession = onCall({ enforceAppCheck: true }, async (request) => {
  const actor = await assertAuth(request);
  if (!actor.emailVerified) {
    throw new HttpsError('failed-precondition', 'Verify your email address before unlocking drops.');
  }

  const parsed = z.object({ dropId: z.string().min(1).max(128) }).safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Invalid dropId.');
  }
  const { dropId } = parsed.data;

  const cfg = await getAppConfig();
  if (cfg.maintenanceMode) {
    throw new HttpsError('unavailable', 'SteamDrop is currently in maintenance mode.');
  }

  const dropSnap = await db.collection('drops').doc(dropId).get();
  if (!dropSnap.exists || dropSnap.data()?.status !== 'active') {
    throw new HttpsError('not-found', 'Drop is unavailable.');
  }
  if (dropSnap.data()?.access === 'vip') {
    throw new HttpsError('permission-denied', 'VIP drops require an active VIP plan.');
  }

  const userRef = db.collection('users').doc(actor.uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data() ?? {};
  const today = todayKey();
  const unlocksToday = userData.unlocksDate === today ? Number(userData.unlocksToday ?? 0) : 0;

  if (!isUserVipActive(userData) && unlocksToday >= Number(cfg.dailyFreeUnlockLimit)) {
    throw new HttpsError(
      'resource-exhausted',
      `Daily free unlock limit (${cfg.dailyFreeUnlockLimit}) reached. Try again tomorrow or upgrade to VIP.`
    );
  }

  const nonce = crypto.randomBytes(24).toString('hex');
  const txRef = db.collection('adTransactions').doc();
  await txRef.set({
    uid: actor.uid,
    dropId,
    nonce,
    status: 'started',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    verifiedAt: null,
  });

  await bumpDailyStat('adsStarted', 1);

  return {
    txId: txRef.id,
    nonce,
    // Client passes customData to AdMob ServerSideVerificationOptions
    customData: `${txRef.id}:${nonce}`,
  };
});

/**
 * HTTPS endpoint configured in AdMob Console -> Rewarded Ad Unit -> Server-side verification.
 * Validates Google's ECDSA signature and transitions transaction to "verified".
 */
export const admobSsvCallback = onRequest({ cors: false }, async (req, res) => {
  if (req.method !== 'GET') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  try {
    const rawUrl = req.originalUrl || req.url;
    const qIndex = rawUrl.indexOf('?');
    const rawQuery = qIndex >= 0 ? rawUrl.slice(qIndex + 1) : '';

    const verification = await verifyAdMobSsvQuery(rawQuery);
    if (!verification.valid) {
      await bumpDailyStat('adsRejected', 1);
      res.status(403).send(`Invalid SSV signature: ${verification.reason ?? 'unknown'}`);
      return;
    }

    const customData = verification.customData ?? '';
    const [txId, nonce] = customData.split(':');
    if (!txId || !nonce) {
      await bumpDailyStat('adsRejected', 1);
      res.status(400).send('Malformed custom_data');
      return;
    }

    const txRef = db.collection('adTransactions').doc(txId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(txRef);
      if (!snap.exists) {
        throw new Error('Transaction not found');
      }
      const data = snap.data()!;
      if (data.status !== 'started' || data.nonce !== nonce) {
        throw new Error('Transaction nonce mismatch or already processed');
      }
      tx.update(txRef, {
        status: 'verified',
        admobTransactionId: verification.transactionId ?? null,
        verifierKeyId: verification.keyId ?? null,
        verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    await bumpDailyStat('adsVerified', 1);
    res.status(200).send('OK');
  } catch (err) {
    console.error('SSV callback error:', err);
    await bumpDailyStat('adsRejected', 1);
    res.status(400).send('Verification rejected');
  }
});

// =====================================================================
// 2. UNLOCK DROP (Decrypts credentials atomically on server)
// =====================================================================

export const unlockDrop = onCall(
  { enforceAppCheck: true, secrets: [DROPS_ENCRYPTION_KEY] },
  async (request) => {
    const actor = await assertAuth(request);
    if (!actor.emailVerified) {
      throw new HttpsError('failed-precondition', 'Verify your email address before unlocking drops.');
    }

    const parsed = z
      .object({
        dropId: z.string().min(1).max(128),
        txId: z.string().min(1).max(128).optional(),
      })
      .safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid unlock request.');
    }
    const { dropId, txId } = parsed.data;

    const cfg = await getAppConfig();
    if (cfg.maintenanceMode) {
      throw new HttpsError('unavailable', 'SteamDrop is currently in maintenance mode.');
    }

    const dropRef = db.collection('drops').doc(dropId);
    const secretRef = db.collection('dropSecrets').doc(dropId);
    const userRef = db.collection('users').doc(actor.uid);
    const unlockRef = userRef.collection('unlocks').doc(dropId);

    const encryptionKey = DROPS_ENCRYPTION_KEY.value();

    const result = await db.runTransaction(async (tx) => {
      const [dropSnap, secretSnap, userSnap, existingUnlockSnap] = await Promise.all([
        tx.get(dropRef),
        tx.get(secretRef),
        tx.get(userRef),
        tx.get(unlockRef),
      ]);

      if (!dropSnap.exists || dropSnap.data()?.status !== 'active') {
        throw new HttpsError('not-found', 'This drop is unavailable or disabled.');
      }
      if (!secretSnap.exists) {
        throw new HttpsError('failed-precondition', 'Credentials are not configured for this drop.');
      }

      const dropData = dropSnap.data()!;
      const userData = userSnap.data() ?? {};
      const vipActive = isUserVipActive(userData);
      const alreadyUnlocked = existingUnlockSnap.exists;

      let unlockMethod: 'ad' | 'vip' = vipActive ? 'vip' : 'ad';

      if (alreadyUnlocked) {
        unlockMethod = (existingUnlockSnap.data()?.method as 'ad' | 'vip') ?? unlockMethod;
      } else if (dropData.access === 'vip') {
        if (!vipActive) {
          throw new HttpsError('permission-denied', 'VIP membership required for this drop.');
        }
        unlockMethod = 'vip';
      } else if (vipActive) {
        unlockMethod = 'vip';
      } else {
        // Free user MUST provide a server-verified SSV transaction
        if (!txId) {
          throw new HttpsError('failed-precondition', 'Watch the rewarded ad to unlock this drop.');
        }
        const txRef = db.collection('adTransactions').doc(txId);
        const adTxSnap = await tx.get(txRef);
        if (!adTxSnap.exists) {
          throw new HttpsError('failed-precondition', 'Ad verification record not found.');
        }
        const adTx = adTxSnap.data()!;
        if (adTx.uid !== actor.uid || adTx.dropId !== dropId || adTx.status !== 'verified') {
          throw new HttpsError('failed-precondition', 'Ad reward has not been verified by the server yet.');
        }

        const today = todayKey();
        const unlocksToday = userData.unlocksDate === today ? Number(userData.unlocksToday ?? 0) : 0;
        if (unlocksToday >= Number(cfg.dailyFreeUnlockLimit)) {
          throw new HttpsError('resource-exhausted', 'Daily free unlock limit reached.');
        }

        tx.update(txRef, {
          status: 'consumed',
          consumedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        const nextXp = Number(userData.xp ?? 0) + 25;
        tx.set(
          userRef,
          {
            unlocksToday: unlocksToday + 1,
            unlocksDate: today,
            xp: nextXp,
            level: levelFromXp(nextXp),
          },
          { merge: true }
        );
      }

      if (!alreadyUnlocked) {
        tx.set(unlockRef, {
          dropId,
          dropTitle: String(dropData.title ?? ''),
          unlockedAt: admin.firestore.FieldValue.serverTimestamp(),
          method: unlockMethod,
        });
        tx.update(dropRef, {
          unlocksCount: admin.firestore.FieldValue.increment(1),
        });
        if (unlockMethod === 'vip') {
          const nextXp = Number(userData.xp ?? 0) + 25;
          tx.set(
            userRef,
            { xp: nextXp, level: levelFromXp(nextXp) },
            { merge: true }
          );
        }
      }

      const secretData = secretSnap.data()!;
      const username = decryptSecret(String(secretData.encryptedUsername), encryptionKey);
      const password = decryptSecret(String(secretData.encryptedPassword), encryptionKey);

      return {
        dropId,
        accountUsername: username,
        accountPassword: password,
        instructions: String(dropData.instructions ?? ''),
        method: unlockMethod,
        secretVersion: Number(secretData.version ?? 1),
        alreadyUnlocked,
      };
    });

    if (!result.alreadyUnlocked) {
      await bumpDailyStat('unlocksTotal', 1);
    }

    return result;
  }
);

// =====================================================================
// 3. COMMUNITY ACTIONS (LIKE, COMMENT, REPORT)
// =====================================================================

export const likeDrop = onCall({ enforceAppCheck: true }, async (request) => {
  const actor = await assertAuth(request);
  const parsed = z.object({ dropId: z.string().min(1).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid dropId.');

  const { dropId } = parsed.data;
  const dropRef = db.collection('drops').doc(dropId);
  const likeRef = db.collection('likes').doc(dropId).collection('users').doc(actor.uid);
  const userRef = db.collection('users').doc(actor.uid);

  return db.runTransaction(async (tx) => {
    const [dropSnap, likeSnap, userSnap] = await Promise.all([
      tx.get(dropRef),
      tx.get(likeRef),
      tx.get(userRef),
    ]);
    if (!dropSnap.exists) throw new HttpsError('not-found', 'Drop not found.');

    if (likeSnap.exists) {
      tx.delete(likeRef);
      tx.update(dropRef, { likes: admin.firestore.FieldValue.increment(-1) });
      return { liked: false };
    } else {
      tx.set(likeRef, { createdAt: admin.firestore.FieldValue.serverTimestamp() });
      tx.update(dropRef, { likes: admin.firestore.FieldValue.increment(1) });
      const nextXp = Number(userSnap.data()?.xp ?? 0) + 5;
      tx.set(userRef, { xp: nextXp, level: levelFromXp(nextXp) }, { merge: true });
      return { liked: true };
    }
  });
});

export const addComment = onCall({ enforceAppCheck: true }, async (request) => {
  const actor = await assertAuth(request);
  const parsed = z
    .object({
      dropId: z.string().min(1).max(128),
      text: z.string().trim().min(2).max(1000),
      parentId: z.string().min(1).max(128).nullable().optional(),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Comment must be between 2 and 1000 characters.');

  const { dropId, text, parentId } = parsed.data;
  const userRef = db.collection('users').doc(actor.uid);
  const userSnap = await userRef.get();
  const userData = userSnap.data() ?? {};

  const commentRef = db.collection('comments').doc(dropId).collection('items').doc();
  await commentRef.set({
    uid: actor.uid,
    username: String(userData.username ?? actor.email.split('@')[0] ?? 'Member'),
    photoUrl: userData.photoUrl ?? null,
    userLevel: Number(userData.level ?? 1),
    text,
    parentId: parentId ?? null,
    likes: 0,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const nextXp = Number(userData.xp ?? 0) + 10;
  await userRef.set({ xp: nextXp, level: levelFromXp(nextXp) }, { merge: true });

  return { commentId: commentRef.id };
});

export const likeComment = onCall({ enforceAppCheck: true }, async (request) => {
  const actor = await assertAuth(request);
  const parsed = z
    .object({
      dropId: z.string().min(1).max(128),
      commentId: z.string().min(1).max(128),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid parameters.');

  const { dropId, commentId } = parsed.data;
  const commentRef = db.collection('comments').doc(dropId).collection('items').doc(commentId);
  const likeRef = commentRef.collection('likes').doc(actor.uid);

  return db.runTransaction(async (tx) => {
    const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)]);
    if (!commentSnap.exists) throw new HttpsError('not-found', 'Comment not found.');

    if (likeSnap.exists) {
      tx.delete(likeRef);
      tx.update(commentRef, { likes: admin.firestore.FieldValue.increment(-1) });
      return { liked: false };
    }
    tx.set(likeRef, { createdAt: admin.firestore.FieldValue.serverTimestamp() });
    tx.update(commentRef, { likes: admin.firestore.FieldValue.increment(1) });
    return { liked: true };
  });
});

export const reportDrop = onCall({ enforceAppCheck: true }, async (request) => {
  const actor = await assertAuth(request);
  const parsed = z
    .object({
      dropId: z.string().min(1).max(128),
      reason: z.string().trim().min(4).max(300),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Please provide a brief report reason.');

  const { dropId, reason } = parsed.data;
  const cfg = await getAppConfig();
  const reportId = `${dropId}_${actor.uid}`;
  const reportRef = db.collection('reports').doc(reportId);
  const dropRef = db.collection('drops').doc(dropId);

  return db.runTransaction(async (tx) => {
    const [existingReport, dropSnap] = await Promise.all([tx.get(reportRef), tx.get(dropRef)]);
    if (!dropSnap.exists) throw new HttpsError('not-found', 'Drop not found.');
    if (existingReport.exists) {
      throw new HttpsError('already-exists', 'You already reported this drop.');
    }

    const nextReports = Number(dropSnap.data()?.reportsCount ?? 0) + 1;
    const autoDisable = nextReports >= Number(cfg.autoDisableReportThreshold);

    tx.set(reportRef, {
      uid: actor.uid,
      dropId,
      reason,
      resolved: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.update(dropRef, {
      reportsCount: nextReports,
      ...(autoDisable ? { status: 'disabled', autoDisabledAt: admin.firestore.FieldValue.serverTimestamp() } : {}),
    });

    return { reported: true, autoDisabled: autoDisable };
  });
});

// =====================================================================
// 4. GOOGLE PLAY BILLING VERIFICATION (HONEST SCAFFOLD)
// =====================================================================

export const verifyPurchase = onCall({ enforceAppCheck: true }, async (request) => {
  await assertAuth(request);
  // Real Google Play Developer API validation requires uploading a Play Console
  // service-account key and product IDs into Secret Manager. Until configured,
  // honestly report that billing verification is not configured.
  const configured = Boolean(process.env.PLAY_BILLING_PACKAGE_NAME && process.env.PLAY_SERVICE_ACCOUNT_JSON);
  if (!configured) {
    throw new HttpsError(
      'failed-precondition',
      'Google Play Billing verification is not configured yet. Follow SETUP.md to link Play Console.'
    );
  }
  throw new HttpsError('unimplemented', 'Play Developer API receipt verification hook pending credentials.');
});

// =====================================================================
// 5. ADMIN (OWNER) CLOUD FUNCTIONS — ALL DUAL-VERIFIED & AUDIT-LOGGED
// =====================================================================

const gameSchema = z.object({
  name: z.string().trim().min(1).max(120),
  coverUrl: z.string().url().or(z.literal('')).default(''),
});

export const adminSaveDrop = onCall({ enforceAppCheck: true }, async (request) => {
  const adminUid = await assertAdmin(request);
  const parsed = z
    .object({
      dropId: z.string().min(1).max(128).optional(),
      title: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(2000),
      games: z.array(gameSchema).min(1).max(100),
      access: z.enum(['free', 'vip']),
      instructions: z.string().trim().max(1000).default(''),
      pinned: z.boolean().default(false),
      status: z.enum(['active', 'disabled']).default('active'),
    })
    .safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', 'Invalid drop payload.');
  }

  const d = parsed.data;
  const dropRef = d.dropId ? db.collection('drops').doc(d.dropId) : db.collection('drops').doc();
  const isNew = !d.dropId;

  await dropRef.set(
    {
      title: d.title,
      description: d.description,
      games: d.games,
      gamesCount: d.games.length,
      access: d.access,
      instructions: d.instructions,
      pinned: d.pinned,
      status: d.status,
      publisherName: 'SteamDrop Owner',
      publisherLevel: 10,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(isNew
        ? {
            views: 0,
            likes: 0,
            reportsCount: 0,
            unlocksCount: 0,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          }
        : {}),
    },
    { merge: true }
  );

  await writeAuditLog(adminUid, isNew ? 'DROP_CREATE' : 'DROP_UPDATE', dropRef.id, {
    title: d.title,
    access: d.access,
    status: d.status,
    pinned: d.pinned,
  });

  return { dropId: dropRef.id };
});

export const adminSetSecrets = onCall(
  { enforceAppCheck: true, secrets: [DROPS_ENCRYPTION_KEY] },
  async (request) => {
    const adminUid = await assertAdmin(request);
    const parsed = z
      .object({
        dropId: z.string().min(1).max(128),
        accountUsername: z.string().trim().min(1).max(200),
        accountPassword: z.string().min(1).max(300),
      })
      .safeParse(request.data);
    if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid credentials payload.');

    const key = DROPS_ENCRYPTION_KEY.value();
    const secretRef = db.collection('dropSecrets').doc(parsed.data.dropId);
    const current = await secretRef.get();
    const nextVersion = Number(current.data()?.version ?? 0) + 1;

    await secretRef.set({
      encryptedUsername: encryptSecret(parsed.data.accountUsername, key),
      encryptedPassword: encryptSecret(parsed.data.accountPassword, key),
      version: nextVersion,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await writeAuditLog(adminUid, 'SECRET_ROTATE', parsed.data.dropId, { version: nextVersion });
    return { saved: true, version: nextVersion };
  }
);

export const adminRevealSecret = onCall(
  { enforceAppCheck: true, secrets: [DROPS_ENCRYPTION_KEY] },
  async (request) => {
    const adminUid = await assertAdmin(request);
    const parsed = z.object({ dropId: z.string().min(1).max(128) }).safeParse(request.data);
    if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid dropId.');

    const secretSnap = await db.collection('dropSecrets').doc(parsed.data.dropId).get();
    if (!secretSnap.exists) throw new HttpsError('not-found', 'No credentials stored for this drop.');

    const key = DROPS_ENCRYPTION_KEY.value();
    const data = secretSnap.data()!;
    await writeAuditLog(adminUid, 'SECRET_REVEAL', parsed.data.dropId, { version: Number(data.version ?? 1) });

    return {
      accountUsername: decryptSecret(String(data.encryptedUsername), key),
      accountPassword: decryptSecret(String(data.encryptedPassword), key),
      version: Number(data.version ?? 1),
    };
  }
);

export const adminDeleteDrop = onCall({ enforceAppCheck: true }, async (request) => {
  const adminUid = await assertAdmin(request);
  const parsed = z.object({ dropId: z.string().min(1).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid dropId.');

  await Promise.all([
    db.collection('drops').doc(parsed.data.dropId).delete(),
    db.collection('dropSecrets').doc(parsed.data.dropId).delete(),
  ]);
  await writeAuditLog(adminUid, 'DROP_DELETE', parsed.data.dropId, {});
  return { deleted: true };
});

export const adminSetVip = onCall({ enforceAppCheck: true }, async (request) => {
  const adminUid = await assertAdmin(request);
  const parsed = z
    .object({
      uid: z.string().min(1).max(128),
      plan: z.enum(['free', 'vip']),
      days: z.number().int().min(1).max(3650).optional(),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid VIP request.');

  const vipUntil =
    parsed.data.plan === 'vip'
      ? admin.firestore.Timestamp.fromMillis(Date.now() + (parsed.data.days ?? 30) * 86400_000)
      : null;

  await db.collection('users').doc(parsed.data.uid).set(
    { plan: parsed.data.plan, vipUntil },
    { merge: true }
  );
  await writeAuditLog(adminUid, 'USER_SET_VIP', parsed.data.uid, {
    plan: parsed.data.plan,
    days: parsed.data.days ?? null,
  });
  return { updated: true };
});

export const adminBanUser = onCall({ enforceAppCheck: true }, async (request) => {
  const adminUid = await assertAdmin(request);
  const parsed = z
    .object({
      uid: z.string().min(1).max(128),
      disabled: z.boolean(),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid ban payload.');

  await Promise.all([
    db.collection('users').doc(parsed.data.uid).set({ disabled: parsed.data.disabled }, { merge: true }),
    admin.auth().updateUser(parsed.data.uid, { disabled: parsed.data.disabled }),
  ]);
  await writeAuditLog(adminUid, parsed.data.disabled ? 'USER_BAN' : 'USER_UNBAN', parsed.data.uid, {});
  return { updated: true };
});

export const adminUpdateConfig = onCall({ enforceAppCheck: true }, async (request) => {
  const adminUid = await assertAdmin(request);
  const parsed = z
    .object({
      dailyFreeUnlockLimit: z.number().int().min(1).max(100),
      autoDisableReportThreshold: z.number().int().min(1).max(50),
      maintenanceMode: z.boolean(),
      donateUrl: z.string().url().or(z.literal('')),
      vipMonthlyPriceUsd: z.number().min(0.99).max(999),
      vipYearlyPriceUsd: z.number().min(0.99).max(9999),
      bannerSlotsEnabled: z.boolean(),
    })
    .safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', 'Invalid config.');

  await db.collection('config').doc('app').set(
    { ...parsed.data, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );
  await writeAuditLog(adminUid, 'CONFIG_UPDATE', 'app', parsed.data);
  return { updated: true };
});

// =====================================================================
// 6. SCHEDULED DAILY MAINTENANCE
// =====================================================================

export const dailyMaintenance = onSchedule('every day 03:00', async () => {
  const now = admin.firestore.Timestamp.now();
  const expiredVips = await db
    .collection('users')
    .where('plan', '==', 'vip')
    .where('vipUntil', '<=', now)
    .get();

  const batch = db.batch();
  expiredVips.docs.forEach((doc) => {
    batch.update(doc.ref, { plan: 'free', vipUntil: null });
  });
  await batch.commit();
});
