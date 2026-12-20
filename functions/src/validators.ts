import * as admin from 'firebase-admin';
import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';

const BLOCKED_WORDS = ['scam', 'phishing', 'hackedpassword', 'freevbucks'];

export function containsProfanity(text: string): boolean {
  const lower = text.toLowerCase();
  return BLOCKED_WORDS.some((word) => lower.includes(word));
}

export function requireAuth(request: CallableRequest): { uid: string; emailVerified: boolean; email: string } {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in is required.');
  }
  return {
    uid: request.auth.uid,
    emailVerified: Boolean(request.auth.token.email_verified),
    email: String(request.auth.token.email || ''),
  };
}

/**
 * Dual admin gate: custom claim admin=true AND document in /admins/{uid}.
 */
export async function requireAdmin(request: CallableRequest): Promise<string> {
  const { uid } = requireAuth(request);
  if (request.auth?.token.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin custom claim required.');
  }
  const adminDoc = await admin.firestore().collection('admins').doc(uid).get();
  if (!adminDoc.exists) {
    throw new HttpsError('permission-denied', 'Admin allowlist entry missing.');
  }
  return uid;
}

export async function writeAuditLog(
  adminUid: string,
  adminEmail: string,
  action: string,
  target: string,
  meta?: Record<string, unknown>
): Promise<void> {
  await admin.firestore().collection('auditLogs').add({
    adminUid,
    adminEmail,
    action,
    target,
    meta: meta || {},
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function checkRateLimit(
  uid: string,
  bucket: string,
  maxPerMinute: number
): Promise<void> {
  const ref = admin.firestore().collection('rateLimits').doc(`${uid}_${bucket}`);
  const now = Date.now();
  await admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() || { windowStart: now, count: 0 };
    if (now - data.windowStart > 60_000) {
      tx.set(ref, { windowStart: now, count: 1 });
      return;
    }
    if (data.count >= maxPerMinute) {
      throw new HttpsError('resource-exhausted', 'Rate limit exceeded. Please wait a moment.');
    }
    tx.set(ref, { windowStart: data.windowStart, count: data.count + 1 });
  });
}
