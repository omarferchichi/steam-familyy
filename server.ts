import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {
  getDb,
  saveDb,
  hashPassword,
  verifyPassword,
  encryptCredential,
  decryptCredential,
  signSessionToken,
  verifySessionToken,
  sanitizeUser,
  levelFromXp,
  newId,
  applyPendingPlanGrants,
  hashRedeemCode,
  isOwnerUser,
  generateRedeemCodeString,
  maskRedeemCode,
  generateReferralCode,
  REFERRAL_INVITER_REWARD_PTS,
  REFERRAL_INVITER_REWARD_XP,
  REFERRAL_INVITEE_REWARD_PTS,
  REFERRAL_INVITEE_REWARD_XP,
  OWNER_EMAIL,
  type DatabaseState,
  type StoredUser,
  type StoredDrop,
} from './server/store.ts';
import { verifySteamProfileOnSteam } from './server/steamVerifier.ts';
import { verifyFirebaseIdToken } from './server/firebaseToken.ts';

const COOKIE_NAME = 'sd_session';
const PORT = Number(process.env.PORT || 3000);

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https') ||
    process.env.NODE_ENV === 'production';
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${isHttps ? 'None' : 'Lax'}`,
    isHttps ? 'Secure' : '',
    isHttps ? 'Partitioned' : '',
    `Max-Age=${60 * 60 * 24 * 14}`,
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https') ||
    process.env.NODE_ENV === 'production';
  const attrs = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    `SameSite=${isHttps ? 'None' : 'Lax'}`,
    isHttps ? 'Secure' : '',
    isHttps ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || undefined;
}

function getAuthContext(req: Request): { user: StoredUser; via: 'bearer' | 'cookie' } | null {
  const db = getDb();
  const bearer = extractBearerToken(req);
  if (bearer) {
    const uid = verifySessionToken(bearer);
    if (uid) {
      const user = db.users.find((u) => u.id === uid && !u.disabled);
      if (user) return { user, via: 'bearer' };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[COOKIE_NAME];
  if (cookieToken) {
    const uid = verifySessionToken(cookieToken);
    if (uid) {
      const user = db.users.find((u) => u.id === uid && !u.disabled);
      if (user) return { user, via: 'cookie' };
    }
  }
  return null;
}

function getAuthUser(req: Request): StoredUser | null {
  return getAuthContext(req)?.user ?? null;
}

function isSameOriginMutation(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const ctx = getAuthContext(req);
  if (!ctx) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (ctx.via === 'cookie' && isMutation && !isSameOriginMutation(req)) {
    res.status(403).json({ error: 'Request origin could not be verified.' });
    return;
  }
  (req as Request & { authUser?: StoredUser }).authUser = ctx.user;
  next();
}

function requireOwner(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    const authUser = (req as Request & { authUser?: StoredUser }).authUser;
    if (!isOwnerUser(authUser)) {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    next();
  });
}

function formatDropForPublic(drop: StoredDrop, viewer: StoredUser | null, commentCount: number) {
  const db = getDb();
  const pub =
    db.users.find((u) => u.id === drop.publisherId) ||
    db.users.find((u) => u.username.toLowerCase() === String(drop.publisherName || '').toLowerCase());
  const resolvedPublisherId = pub?.id || drop.publisherId;
  const isPublisher = viewer?.id === resolvedPublisherId;
  const isUnlocked = Boolean(viewer && (drop.unlockedBy.includes(viewer.id) || isPublisher || isOwnerUser(viewer)));
  const pubDrops = db.drops.filter((d) => d.publisherId === resolvedPublisherId && d.status === 'active');
  const pubUploadsCount = pubDrops.length;
  const pubTotalLikes = pubDrops.reduce((sum, d) => sum + (Array.isArray(d.likes) ? d.likes.length : 0), 0);
  return {
    id: drop.id,
    title: drop.title,
    description: drop.description,
    games: drop.games,
    gamesCount: drop.games.length,
    pointsCost: drop.pointsCost,
    unlockRequirement: drop.unlockRequirement,
    access: drop.access,
    status: drop.status,
    pinned: drop.pinned,
    publisherId: resolvedPublisherId,
    publisherName: pub?.username || drop.publisherName,
    publisherDisplayName: pub?.displayName || '',
    publisherAvatarUrl: pub?.avatarUrl || '',
    publisherLevel: pub ? levelFromXp(pub.xp) : drop.publisherLevel,
    publisherRole: pub?.role || drop.publisherRole,
    publisherColor: pub?.nameColor || drop.publisherColor,
    publisherBadge: pub ? pub.badge : drop.publisherBadge,
    publisherJoinedAt: pub?.createdAt || drop.publisherJoinedAt,
    publisherUploadsCount: pubUploadsCount,
    publisherTotalLikes: pubTotalLikes,
    views: drop.views,
    likesCount: drop.likes.length,
    likedByMe: Boolean(viewer && drop.likes.includes(viewer.id)),
    commentsCount: commentCount,
    reportsCount: drop.reports.length,
    salesCount: drop.unlockedBy.filter((uid) => uid !== drop.publisherId).length,
    unlockedByMe: isUnlocked,
    steamVerified: drop.steamVerified,
    steamId64: drop.steamId64,
    steamPersonaName: drop.steamPersonaName,
    steamProfileUrl: drop.steamProfileUrl,
    steamAvatarUrl: drop.steamAvatarUrl,
    steamPrivacy: drop.steamPrivacy,
    vacBanned: drop.vacBanned,
    instructions: drop.instructions,
    credentialsAvailable: Boolean(drop.steamUsername && drop.encryptedPassword),
    createdAt: drop.createdAt,
  };
}

function sanitizeImageUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 700_000) {
    return s;
  }
  if ((s.startsWith('https://') || s.startsWith('http://')) && s.length <= 1000) {
    return s;
  }
  return '';
}

let cachedFirebaseConfig: { projectId?: string; firestoreDatabaseId?: string } | null = null;
function getFirebaseAppletConfig() {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    try {
      const raw = fs.readFileSync(candidate, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
      if (parsed.projectId) {
        cachedFirebaseConfig = parsed;
        return cachedFirebaseConfig;
      }
    } catch {
      // try next path
    }
  }
  cachedFirebaseConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID || 'fifth-aquifer-7k4jk',
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID ||
      'ai-studio-steamdrop-86d6af9b-3553-41eb-8e33-79591201471a',
  };
  return cachedFirebaseConfig;
}

type FsFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: unknown;
};

function fsStr(fields: Record<string, FsFieldValue>, key: string): string {
  return typeof fields[key]?.stringValue === 'string' ? fields[key].stringValue : '';
}

function fsNum(fields: Record<string, FsFieldValue>, key: string): number | null {
  const v = fields[key];
  if (!v) return null;
  if (typeof v.doubleValue === 'number' && Number.isFinite(v.doubleValue)) return v.doubleValue;
  if (typeof v.integerValue === 'string' && v.integerValue !== '') {
    const n = Number(v.integerValue);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function fsTimeMs(fields: Record<string, FsFieldValue>, fallbackIso?: string): number {
  const raw = typeof fields.updatedAt?.timestampValue === 'string' ? fields.updatedAt.timestampValue : fallbackIso;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function fetchFirestoreDoc(
  collection: 'users' | 'publicProfiles',
  docId: string,
  idToken: string
): Promise<{ fields: Record<string, FsFieldValue>; updateTimeMs: number } | null> {
  const cfg = getFirebaseAppletConfig();
  if (!cfg.projectId || !idToken || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${collection}/${encodeURIComponent(docId)}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        console.warn(`Firestore REST ${collection}/${docId} returned HTTP ${res.status} (attempt ${attempt + 1})`);
        if (res.status >= 500 && attempt === 0) continue;
        return null;
      }
      const body = (await res.json()) as { fields?: Record<string, FsFieldValue>; updateTime?: string };
      if (!body.fields) return null;
      return {
        fields: body.fields,
        updateTimeMs: fsTimeMs(body.fields, body.updateTime),
      };
    } catch (err) {
      if (attempt === 0) continue;
      console.warn(`Firestore REST ${collection}/${docId} fetch failed:`, err instanceof Error ? err.message : 'error');
      return null;
    }
  }
  return null;
}

const SERVER_PLAN_RANK: Record<'free' | 'premium' | 'pro', number> = {
  free: 0,
  premium: 1,
  pro: 2,
};

interface VerifiedCloudUser {
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  nameColor?: string;
  badge?: string;
  plan?: 'free' | 'premium' | 'pro';
  planUntil?: string | null;
  xp?: number;
  points?: number;
  updatedAtMs: number;
}

async function fetchVerifiedFirestoreUser(
  uid: string,
  idToken: string
): Promise<VerifiedCloudUser | null> {
  const [userDoc, pubDoc] = await Promise.all([
    fetchFirestoreDoc('users', uid, idToken),
    fetchFirestoreDoc('publicProfiles', uid, idToken),
  ]);
  if (!userDoc && !pubDoc) return null;

  const userFields = userDoc?.fields ?? null;
  const pubFields = pubDoc?.fields ?? null;
  const userTime = userDoc?.updateTimeMs ?? 0;
  const pubTime = pubDoc?.updateTimeMs ?? 0;
  const primary = userFields && (!pubFields || userTime >= pubTime) ? userFields : pubFields;
  const secondary = primary === userFields ? pubFields : userFields;
  const updatedAtMs = Math.max(userTime, pubTime);

  const parsePlan = (f: Record<string, FsFieldValue> | null): 'free' | 'premium' | 'pro' => {
    const raw = f ? fsStr(f, 'plan') : '';
    return raw === 'pro' ? 'pro' : raw === 'premium' ? 'premium' : 'free';
  };
  const plan = primary ? parsePlan(primary) : secondary ? parsePlan(secondary) : 'free';

  const primaryXp = primary ? fsNum(primary, 'xp') : null;
  const secondaryXp = secondary ? fsNum(secondary, 'xp') : null;
  const rawXp = primaryXp !== null ? Math.floor(primaryXp) : secondaryXp !== null ? Math.floor(secondaryXp) : 1;

  const primaryLevel = primary ? fsNum(primary, 'level') : null;
  const secondaryLevel = secondary ? fsNum(secondary, 'level') : null;
  const rawLevel = Math.max(
    1,
    primaryLevel !== null ? Math.floor(primaryLevel) : secondaryLevel !== null ? Math.floor(secondaryLevel) : 1
  );
  const resolvedXp = Math.max(1, rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);

  const primaryPoints = primary ? fsNum(primary, 'points') : null;
  const secondaryPoints = secondary ? fsNum(secondary, 'points') : null;
  const hasPoints = primaryPoints !== null || secondaryPoints !== null;
  const resolvedPoints = Math.max(
    0,
    primaryPoints !== null ? Math.floor(primaryPoints) : secondaryPoints !== null ? Math.floor(secondaryPoints) : 0
  );

  const pickStr = (key: string): string => {
    const pv = primary ? fsStr(primary, key) : '';
    if (pv) return pv;
    return secondary ? fsStr(secondary, key) : '';
  };

  return {
    username: pickStr('username') || undefined,
    displayName: pickStr('displayName'),
    avatarUrl: pickStr('avatarUrl'),
    bio: pickStr('bio'),
    nameColor: pickStr('nameColor'),
    badge: pickStr('badge'),
    plan,
    planUntil: (userFields ? fsStr(userFields, 'planUntil') : '') || null,
    xp: resolvedXp,
    points: hasPoints ? resolvedPoints : undefined,
    updatedAtMs,
  };
}

function applyVerifiedCloudProfile(user: StoredUser, cloudProfile: VerifiedCloudUser, force = false): boolean {
  let changed = false;
  const localTs = typeof user.statsUpdatedAt === 'number' && Number.isFinite(user.statsUpdatedAt) ? user.statsUpdatedAt : 0;
  const cloudIsAuthoritative =
    force ||
    cloudProfile.updatedAtMs >= localTs ||
    (user.xp <= 1 && user.points === 0);

  if (cloudIsAuthoritative) {
    if (typeof cloudProfile.xp === 'number' && cloudProfile.xp > 0 && cloudProfile.xp !== user.xp) {
      user.xp = cloudProfile.xp;
      changed = true;
    }
    if (typeof cloudProfile.points === 'number' && cloudProfile.points >= 0 && cloudProfile.points !== user.points) {
      user.points = cloudProfile.points;
      changed = true;
    }
    if (cloudProfile.plan && cloudProfile.plan !== user.plan) {
      user.plan = cloudProfile.plan;
      user.planUntil = cloudProfile.planUntil ?? (cloudProfile.plan === 'free' ? null : user.planUntil);
      changed = true;
    } else if (cloudProfile.planUntil !== undefined && cloudProfile.planUntil !== user.planUntil) {
      user.planUntil = cloudProfile.planUntil;
      changed = true;
    }
    if (cloudProfile.updatedAtMs > localTs) {
      user.statsUpdatedAt = cloudProfile.updatedAtMs;
      changed = true;
    }
  }
  return changed;
}

function extractFirebaseHeaderToken(req: Request): string {
  const raw = req.headers['x-firebase-token'];
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return '';
}

async function syncUserFromFirestoreIfPossible(user: StoredUser, req: Request): Promise<boolean> {
  const fbToken = extractFirebaseHeaderToken(req);
  if (!fbToken) return false;
  try {
    const verified = await verifyFirebaseIdToken(fbToken);
    if (!verified || verified.uid !== user.id) return false;
    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, fbToken);
    if (!cloudProfile) return false;
    return applyVerifiedCloudProfile(user, cloudProfile, false);
  } catch {
    return false;
  }
}

export function buildApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '3mb' }));

  const getPublicOrigin = (req: Request) => {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
    return `${proto}://${host}`;
  };

  app.get('/robots.txt', (req, res) => {
    const origin = getPublicOrigin(req);
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = getPublicOrigin(req);
    const today = new Date().toISOString().split('T')[0];
    const urls = [
      { loc: `${origin}/`, priority: '1.0', changefreq: 'daily' },
      { loc: `${origin}/?page=browse`, priority: '0.9', changefreq: 'hourly' },
      { loc: `${origin}/?page=store`, priority: '0.8', changefreq: 'daily' },
      { loc: `${origin}/?page=wheel`, priority: '0.8', changefreq: 'daily' },
      { loc: `${origin}/?page=giveaways`, priority: '0.8', changefreq: 'daily' },
      { loc: `${origin}/?page=leaderboard`, priority: '0.7', changefreq: 'daily' },
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map(
        (u) =>
          `  <url>\n    <loc>${u.loc.replace(/&/g, '&amp;')}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      )
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  // Health & public config
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    const db = getDb();
    const realMembers = db.users.filter((u) => !u.isSeededLeader).length;
    res.json({
      ...db.config,
      totalMembers: realMembers,
    });
  });

  // ---------------- AUTH ----------------
  app.get('/api/auth/me', (req, res) => {
    const user = getAuthUser(req);
    if (!user) {
      res.json({ user: null });
      return;
    }
    const db = getDb();
    let changed = applyPendingPlanGrants(db, user);
    if (isOwnerUser(user) && user.role !== 'admin') {
      user.role = 'admin';
      changed = true;
    }
    if (changed) {
      saveDb(db);
    }
    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    const unreadNotifs = db.notifications.filter((n) => n.uid === user.id && !n.read).length;
    const unreadMsgs = db.messages.filter((m) => m.toUid === user.id && !m.read).length;
    res.json({
      user: sanitizeUser(user),
      token,
      unreadNotifs,
      unreadMsgs,
    });
  });

  app.post('/api/auth/firebase-sync', async (req, res) => {
    const idToken = extractBearerToken(req) || String(req.body?.idToken || '').trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
      return;
    }

    const db = getDb();
    let user = db.users.find(
      (u) => !u.isSeededLeader && (u.id === verified.uid || u.email.toLowerCase() === verified.email)
    );

    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, idToken);
    const requestedUsername = String(cloudProfile?.username || req.body?.username || '').trim();
    const requestedDisplayName = String(cloudProfile?.displayName || req.body?.displayName || '').trim().slice(0, 32);
    const requestedAvatarUrl = String(cloudProfile?.avatarUrl || req.body?.avatarUrl || '').trim();
    const requestedBio = String(cloudProfile?.bio || req.body?.bio || '').trim().slice(0, 240);
    const requestedNameColor = String(cloudProfile?.nameColor || req.body?.nameColor || '').trim();
    const requestedBadge = String(cloudProfile?.badge || req.body?.badge || '').trim();

    let changed = false;

    if (!user) {
      const emailPrefix = verified.email.split('@')[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 18) || 'user';
      let username = /^[A-Za-z0-9._-]{3,24}$/.test(requestedUsername) ? requestedUsername : emailPrefix;
      if (username.length < 3) username = `${username}_sd`;
      if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        username = `${username.slice(0, 19)}_${crypto.randomBytes(2).toString('hex')}`;
      }
      const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
      user = {
        id: verified.uid,
        email: verified.email,
        username,
        displayName: requestedDisplayName,
        avatarUrl: requestedAvatarUrl.startsWith('data:image/') || requestedAvatarUrl.startsWith('https://') || requestedAvatarUrl.startsWith('http://')
          ? requestedAvatarUrl.slice(0, 700000)
          : '',
        passwordHash: hash,
        salt,
        xp: cloudProfile?.xp ?? 1,
        points: cloudProfile?.points ?? 0,
        plan: cloudProfile?.plan ?? 'free',
        planUntil: cloudProfile?.planUntil ?? null,
        role: isOwnerUser({ email: verified.email }) ? 'admin' : 'user',
        nameColor: requestedNameColor || '#E2E8F0',
        badge: requestedBadge || '',
        bio: requestedBio,
        createdAt: new Date().toISOString(),
        disabled: false,
        unlocksToday: 0,
        unlocksDate: new Date().toISOString().slice(0, 10),
      };
      db.users.push(user);
      db.notifications.unshift({
        id: newId('n'),
        uid: user.id,
        title: 'Welcome to Steam Family!',
        body: 'Verify and share a real Steam account via + to earn +50 XP.',
        createdAt: new Date().toISOString(),
        read: false,
      });
      changed = true;
    } else if (user.disabled) {
      res.status(403).json({ error: 'This account has been disabled.' });
      return;
    } else {
      if (user.email.endsWith('@public.steamdrop.local') && verified.email) {
        user.email = verified.email;
        changed = true;
      }
      // Reconcile authoritative stats/plan from Google-verified Firestore record (handles increases & decreases)
      if (cloudProfile && applyVerifiedCloudProfile(user, cloudProfile, false)) {
        changed = true;
      }
      // Restore cosmetic profile fields from persistent Firestore mirror if missing locally (e.g. after server restart)
      if (!user.displayName && requestedDisplayName) {
        user.displayName = requestedDisplayName;
        changed = true;
      }
      if (!user.avatarUrl && requestedAvatarUrl) {
        const isSafe =
          requestedAvatarUrl.startsWith('data:image/jpeg;base64,') ||
          requestedAvatarUrl.startsWith('data:image/png;base64,') ||
          requestedAvatarUrl.startsWith('data:image/webp;base64,') ||
          requestedAvatarUrl.startsWith('data:image/gif;base64,') ||
          requestedAvatarUrl.startsWith('https://') ||
          requestedAvatarUrl.startsWith('http://');
        if (isSafe && requestedAvatarUrl.length <= 700000) {
          user.avatarUrl = requestedAvatarUrl;
          changed = true;
        }
      }
      if (!user.bio && requestedBio) {
        user.bio = requestedBio;
        changed = true;
      }
      if (user.plan !== 'free' && user.nameColor === '#E2E8F0' && requestedNameColor && requestedNameColor.length <= 32) {
        user.nameColor = requestedNameColor;
        changed = true;
      }
      if (user.plan !== 'free' && !user.badge && requestedBadge && requestedBadge.length <= 24) {
        user.badge = requestedBadge;
        changed = true;
      }
    }

    if (isOwnerUser(user) && user.role !== 'admin') {
      user.role = 'admin';
      changed = true;
    }
    if (!user.referralCode) {
      user.referralCode = generateReferralCode(user.id);
      changed = true;
    }
    let referralReward: {
      inviterUid: string;
      inviterName: string;
      referralCode: string;
      ptsEarned: number;
      xpEarned: number;
    } | null = null;
    const rawRefCode = typeof req.body?.referralCode === 'string' ? req.body.referralCode.trim() : '';
    const isFreshAccount = Date.now() - new Date(user.createdAt).getTime() <= 7 * 86400_000;
    if (rawRefCode && !user.referredBy && isFreshAccount) {
      const refRes = applyReferralIfEligible(db, user, rawRefCode);
      if (refRes.applied) {
        referralReward = {
          inviterUid: refRes.inviterUid,
          inviterName: refRes.inviterName,
          referralCode: refRes.referralCode,
          ptsEarned: REFERRAL_INVITEE_REWARD_PTS,
          xpEarned: REFERRAL_INVITEE_REWARD_XP,
        };
        changed = true;
      }
    }
    if (applyPendingPlanGrants(db, user)) {
      changed = true;
    }
    if (changed) {
      saveDb(db);
    }

    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    const unreadNotifs = db.notifications.filter((n) => n.uid === user!.id && !n.read).length;
    const unreadMsgs = db.messages.filter((m) => m.toUid === user!.id && !m.read).length;
    res.json({
      user: sanitizeUser(user),
      token,
      unreadNotifs,
      unreadMsgs,
      ...(referralReward ? { referralReward } : {}),
    });
  });

  app.post('/api/auth/sync-stats', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const idToken = extractFirebaseHeaderToken(req) || String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase token required.' });
      return;
    }
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || verified.uid !== authUser.id) {
      res.status(401).json({ error: 'Invalid Firebase authentication token.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === verified.uid);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const cloudProfile = await fetchVerifiedFirestoreUser(verified.uid, idToken);
    if (cloudProfile && applyVerifiedCloudProfile(user, cloudProfile, false)) {
      const nextLevel = levelFromXp(user.xp);
      db.drops.forEach((d) => {
        if (d.publisherId === user.id) d.publisherLevel = nextLevel;
      });
      saveDb(db);
    }
    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/auth/register', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
      res.status(400).json({ error: 'Username must be 3-24 characters (letters, numbers, _, ., -).' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      res.status(409).json({ error: 'This username is already taken.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const user: StoredUser = {
      id: newId('u'),
      email,
      username,
      passwordHash: hash,
      salt,
      xp: 1,
      points: 0,
      plan: 'free',
      planUntil: null,
      role: isOwnerUser({ email }) ? 'admin' : 'user',
      nameColor: '#E2E8F0',
      badge: '',
      bio: '',
      createdAt: new Date().toISOString(),
      disabled: false,
      unlocksToday: 0,
      unlocksDate: new Date().toISOString().slice(0, 10),
    };
    db.users.push(user);
    db.notifications.unshift({
      id: newId('n'),
      uid: user.id,
      title: 'Welcome to Steam Family!',
      body: 'Verify and share a real Steam account via + to earn +50 XP.',
      createdAt: new Date().toISOString(),
      read: false,
    });
    applyPendingPlanGrants(db, user);
    saveDb(db);

    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    res.status(201).json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/login', (req, res) => {
    const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/username and password are required.' });
      return;
    }

    const db = getDb();
    const user = db.users.find(
      (u) =>
        !u.isSeededLeader &&
        (u.email.toLowerCase() === identifier || u.username.toLowerCase() === identifier)
    );

    if (!user || user.disabled || !verifyPassword(password, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'Invalid credentials. Please check your email/username and password.' });
      return;
    }

    let loginChanged = applyPendingPlanGrants(db, user);
    if (isOwnerUser(user) && user.role !== 'admin') {
      user.role = 'admin';
      loginChanged = true;
    }
    if (loginChanged) {
      saveDb(db);
    }

    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.patch('/api/profile', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (typeof req.body?.username === 'string') {
      const nextUsername = req.body.username.trim();
      if (!/^[A-Za-z0-9._-]{3,24}$/.test(nextUsername)) {
        res.status(400).json({ error: 'Username must be 3-24 valid characters.' });
        return;
      }
      if (
        nextUsername.toLowerCase() !== user.username.toLowerCase() &&
        db.users.some((u) => u.username.toLowerCase() === nextUsername.toLowerCase())
      ) {
        res.status(409).json({ error: 'Username is already taken.' });
        return;
      }
      user.username = nextUsername;
    }
    if (typeof req.body?.displayName === 'string') {
      user.displayName = req.body.displayName.trim().slice(0, 32);
    }
    if (typeof req.body?.avatarUrl === 'string') {
      const rawUrl = req.body.avatarUrl.trim();
      if (!rawUrl) {
        user.avatarUrl = '';
      } else if (rawUrl.startsWith('data:')) {
        const match = rawUrl.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!match) {
          res.status(400).json({ error: 'Only JPG, PNG, WebP, or GIF images are allowed.' });
          return;
        }
        const mime = match[1];
        const buf = Buffer.from(match[2], 'base64');
        const maxBytes = 512 * 1024;
        if (buf.length === 0 || buf.length > maxBytes) {
          res.status(400).json({ error: 'Image is too large. Please choose a smaller image (max 512 KB).' });
          return;
        }
        const isValidMagic =
          (mime === 'jpeg' && buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
          (mime === 'png' &&
            buf.length >= 8 &&
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47 &&
            buf[4] === 0x0d &&
            buf[5] === 0x0a &&
            buf[6] === 0x1a &&
            buf[7] === 0x0a) ||
          (mime === 'gif' &&
            buf.length >= 6 &&
            buf.subarray(0, 4).toString('ascii') === 'GIF8' &&
            (buf[4] === 0x37 || buf[4] === 0x39) &&
            buf[5] === 0x61) ||
          (mime === 'webp' &&
            buf.length >= 12 &&
            buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
            buf.subarray(8, 12).toString('ascii') === 'WEBP');
        if (!isValidMagic) {
          res.status(400).json({ error: 'Invalid image file data.' });
          return;
        }
        user.avatarUrl = `data:image/${mime};base64,${match[2]}`;
      } else {
        try {
          const parsedUrl = new URL(rawUrl);
          if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
            res.status(400).json({ error: 'Profile picture URL must start with https:// or http://.' });
            return;
          }
          user.avatarUrl = parsedUrl.toString().slice(0, 400);
        } catch {
          res.status(400).json({ error: 'Please choose an image from your device or enter a valid https:// URL.' });
          return;
        }
      }
    }
    if (typeof req.body?.bio === 'string') {
      user.bio = req.body.bio.trim().slice(0, 240);
    }
    const allowedColors = [
      '#E2E8F0',
      '#14C8A5',
      '#993333',
      '#9C5221',
      '#947A1B',
      '#2E7D4F',
      '#3B6CB7',
      '#6E4BB0',
      '#963B70',
      '#1C7C96',
      '#9CA3AF',
      '#64748B',
      '#22C55E',
      '#38BDF8',
      '#F5B942',
      '#A78BFA',
      '#4ADE80',
      '#FB7185',
      'grad-rainbow',
      'grad-sunset',
      'grad-teal',
      'grad-violet',
      'grad-gold',
    ];
    if (user.plan !== 'free' && typeof req.body?.nameColor === 'string' && allowedColors.includes(req.body.nameColor)) {
      user.nameColor = req.body.nameColor;
    }
    const allowedBadges = ['', 'gold', 'star', 'vip', 'crown', 'fire', 'shield', 'diamond', 'bolt', 'medal'];
    if (user.plan !== 'free' && typeof req.body?.badge === 'string' && allowedBadges.includes(req.body.badge)) {
      user.badge = req.body.badge;
    }
    for (const d of db.drops) {
      if (d.publisherId === user.id) {
        d.publisherName = user.username;
        d.publisherColor = user.nameColor;
        d.publisherBadge = user.badge;
        d.publisherLevel = levelFromXp(user.xp);
      }
    }
    for (const c of db.comments) {
      if (c.uid === user.id) {
        c.username = user.username;
        c.nameColor = user.nameColor;
        c.badge = user.badge;
        c.level = levelFromXp(user.xp);
      }
    }
    saveDb(db);
    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/profile/password', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!currentPassword || newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'Current password is required and new password must be at least 6 characters.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user || !verifyPassword(currentPassword, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.salt = salt;
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- REAL STEAM VERIFICATION ----------------
  app.post('/api/steam/check', requireAuth, async (req, res) => {
    const steamIdentifier = String(req.body?.steamIdentifier || req.body?.username || '').trim();
    const result = await verifySteamProfileOnSteam(steamIdentifier);
    if (!result.ok) {
      res.status(result.code === 'NETWORK_ERROR' ? 502 : 400).json({
        exists: false,
        code: result.code,
        kind: result.kind,
        error: result.error,
      });
      return;
    }
    res.json({
      exists: true,
      profile: result.profile,
    });
  });

  // ---------------- DROPS / ACCOUNTS ----------------
  app.get('/api/drops', (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const filter = String(req.query.filter || 'all');

    const drops = db.drops
      .filter((d) => d.status === 'active')
      .filter((d) => {
        if (filter === 'free') return d.access !== 'vip' && (d.pointsCost ?? 0) === 0;
        if (filter === 'points') return d.access !== 'vip' && (d.pointsCost ?? 0) > 0;
        if (filter === 'vip') return d.access === 'vip';
        return true;
      })
      .filter((d) => {
        if (!q) return true;
        const pub = db.users.find((u) => u.id === d.publisherId);
        return (
          (d.title || '').toLowerCase().includes(q) ||
          (d.description || '').toLowerCase().includes(q) ||
          (Array.isArray(d.games) && d.games.some((g) => (g || '').toLowerCase().includes(q))) ||
          (d.steamPersonaName || '').toLowerCase().includes(q) ||
          (pub?.username || '').toLowerCase().includes(q) ||
          (pub?.displayName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt))
      .map((d) => {
        const cc = db.comments.filter((c) => c.dropId === d.id).length;
        return formatDropForPublic(d, viewer, cc);
      });

    res.json({ drops });
  });

  app.get('/api/drops/:id', (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === 'active');
    if (!drop) {
      res.status(404).json({ error: 'Account listing not found.' });
      return;
    }
    drop.views += 1;
    saveDb(db);

    const comments = db.comments
      .filter((c) => c.dropId === drop.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => {
        const author =
          db.users.find((u) => u.id === c.uid) ||
          db.users.find((u) => u.username.toLowerCase() === String(c.username || '').toLowerCase());
        return {
          id: c.id,
          dropId: c.dropId,
          uid: author?.id || c.uid,
          username: author?.username || c.username,
          displayName: author?.displayName || '',
          avatarUrl: author?.avatarUrl || '',
          level: author ? levelFromXp(author.xp) : c.level,
          role: author?.role || c.role,
          nameColor: author?.nameColor || c.nameColor,
          badge: author ? author.badge : c.badge,
          text: c.text,
          parentId: c.parentId,
          likesCount: c.likes.length,
          likedByMe: Boolean(viewer && c.likes.includes(viewer.id)),
          createdAt: c.createdAt,
        };
      });

    res.json({
      drop: formatDropForPublic(drop, viewer, comments.length),
      comments,
    });
  });

  // Any logged-in user can submit an account ONLY if it genuinely exists on Steam
  app.post('/api/drops', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const steamUsername = String(req.body?.steamUsername || '').trim();
    const steamLookup = String(req.body?.steamLookup || steamUsername).trim();
    const steamPassword = String(req.body?.steamPassword || '');
    const instructions = String(req.body?.instructions || 'Go Offline Mode after downloading. Do not change password.').trim().slice(0, 600);
    const agreedTerms = req.body?.agreedTerms === true;
    const pointsCostRaw = Number(req.body?.pointsCost ?? 0);
    const pointsCost = Number.isFinite(pointsCostRaw) ? Math.min(500, Math.max(0, Math.floor(pointsCostRaw))) : 0;
    const unlockRequirementRaw = String(req.body?.unlockRequirement || 'login');
    const unlockRequirement: StoredDrop['unlockRequirement'] =
      unlockRequirementRaw === 'like' || unlockRequirementRaw === 'comment' || unlockRequirementRaw === 'vip'
        ? unlockRequirementRaw
        : 'login';

    const gamesRaw = Array.isArray(req.body?.games)
      ? req.body.games
      : String(req.body?.games || '').split(',');
    const games = gamesRaw
      .map((g: unknown) => String(g).trim().slice(0, 80))
      .filter((g: string) => g.length > 0)
      .slice(0, 40);

    if (!agreedTerms) {
      res.status(400).json({ error: 'You must agree to the Terms and Rules before publishing.' });
      return;
    }
    if (title.length < 3 || title.length > 100) {
      res.status(400).json({ error: 'Listing title must be 3-100 characters.' });
      return;
    }
    if (description.length < 5 || description.length > 2000) {
      res.status(400).json({ error: 'Description must be 5-2000 characters.' });
      return;
    }
    if (games.length === 0) {
      res.status(400).json({ error: 'Please list at least one game included in the account.' });
      return;
    }
    if (!steamUsername || steamPassword.length < 4) {
      res.status(400).json({ error: 'Steam username and password (min 4 characters) are required.' });
      return;
    }
    const validLoginOrUrl =
      /^[A-Za-z0-9._@+-]{2,120}$/.test(steamUsername) ||
      /steamcommunity\.com\/(id|profiles)\//i.test(steamUsername) ||
      /^\d{17}$/.test(steamUsername);
    if (!validLoginOrUrl) {
      res.status(400).json({
        error: 'Steam username must be 2-120 valid characters with no spaces.',
      });
      return;
    }

    // Attempt real live Steam Community lookup server-side (never fakes verification!)
    const check = await verifySteamProfileOnSteam(steamLookup);
    // Reject explicitly invalid/nonexistent SteamID64 or /profiles/ URLs.
    // For bare private Steam login names (e.g. "surprisingdog1480") that have no public /id/ URL,
    // allow publishing honestly as steamVerified: false so users can post with user + password only.
    if ((!check.ok || !check.profile) && check.kind === 'profiles') {
      res.status(400).json({
        error: check.error || 'This Steam profile URL or SteamID64 does not exist on Steam.',
      });
      return;
    }
    const isVerified = Boolean(check.ok && check.profile);
    const verifiedProfile = isVerified ? check.profile! : null;

    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);

    const newDrop: StoredDrop = {
      id: newId('drop'),
      title,
      description,
      games,
      pointsCost,
      unlockRequirement,
      access: unlockRequirement === 'vip' ? 'vip' : 'free',
      status: 'active',
      pinned: false,
      publisherId: user.id,
      publisherName: user.username,
      publisherLevel: levelFromXp(user.xp),
      publisherRole: user.role,
      publisherColor: user.nameColor,
      publisherBadge: user.badge,
      publisherJoinedAt: user.createdAt,
      views: 1,
      likes: [],
      reports: [],
      unlockedBy: [user.id],
      steamVerified: isVerified,
      steamId64: verifiedProfile?.steamId64 || '',
      steamPersonaName: verifiedProfile?.personaName || steamUsername,
      steamProfileUrl: verifiedProfile?.profileUrl || '',
      steamAvatarUrl: verifiedProfile?.avatarUrl || '',
      steamPrivacy: verifiedProfile?.privacyState || 'login-only',
      vacBanned: verifiedProfile?.vacBanned || false,
      steamUsername,
      encryptedPassword: encryptCredential(steamPassword),
      instructions,
      createdAt: new Date().toISOString(),
    };

    db.drops.unshift(newDrop);
    // Automatic +50 XP reward for publishing an account!
    user.xp += 50;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId('n'),
      uid: user.id,
      title: '+50 XP Earned!',
      body: isVerified
        ? `Your verified Steam account "${newDrop.title}" is now live.`
        : `Your Steam account "${newDrop.title}" is now live (login-only, unverified publicly).`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    saveDb(db);

    res.status(201).json({
      drop: formatDropForPublic(newDrop, user, 0),
      user: sanitizeUser(user),
    });
  });

  app.post('/api/drops/:id/unlock', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === 'active');
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: 'Account listing not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);

    if (!drop.steamUsername || !drop.encryptedPassword) {
      res.status(409).json({
        error:
          'Steam credentials for this older listing were stored on a previous server container before cloud credential storage was enabled. Ask the publisher or admin to re-upload the account credentials.',
      });
      return;
    }

    let decryptedPassword = '';
    try {
      decryptedPassword = decryptCredential(drop.encryptedPassword);
    } catch {
      res.status(409).json({
        error:
          'Saved credentials for this older listing could not be decrypted after a server reset. Ask the publisher or admin to re-submit it.',
      });
      return;
    }
    if (!decryptedPassword) {
      res.status(409).json({
        error:
          'Steam credentials for this listing are missing after a server reset. Ask the publisher or admin to re-submit it.',
      });
      return;
    }

    const alreadyUnlocked = drop.unlockedBy.includes(user.id) || drop.publisherId === user.id || isOwnerUser(user);
    if (!alreadyUnlocked) {
      if (drop.unlockRequirement === 'vip' && user.plan === 'free') {
        res.status(403).json({ error: 'VIP / Pro membership required. Upgrade via Telegram @omarr_rr1.' });
        return;
      }
      if (drop.unlockRequirement === 'like' && !drop.likes.includes(user.id) && user.plan !== 'pro') {
        res.status(403).json({ error: 'Like this account post first to unlock credentials.' });
        return;
      }
      if (
        drop.unlockRequirement === 'comment' &&
        !db.comments.some((c) => c.dropId === drop.id && c.uid === user.id) &&
        user.plan !== 'pro'
      ) {
        res.status(403).json({ error: 'Post a comment in Discussion first to unlock credentials.' });
        return;
      }
      const publisher = db.users.find((u) => u.id === drop.publisherId);
      if (drop.pointsCost > 0) {
        if (user.points < drop.pointsCost) {
          res.status(403).json({ error: `Not enough points (${drop.pointsCost} pts required).` });
          return;
        }
        user.points -= drop.pointsCost;
        if (publisher && publisher.id !== user.id) {
          publisher.points += drop.pointsCost;
        }
      }
      // Every sale/unlock boosts the publisher's XP & Level!
      if (publisher && publisher.id !== user.id) {
        const prevLevel = levelFromXp(publisher.xp);
        publisher.xp += 20;
        const nextLevel = levelFromXp(publisher.xp);
        // Keep drop's cached publisher level fresh
        db.drops.forEach((d) => {
          if (d.publisherId === publisher.id) d.publisherLevel = nextLevel;
        });
        db.notifications.unshift({
          id: newId('n'),
          uid: publisher.id,
          title:
            nextLevel > prevLevel
              ? `Level Up! Lv.${nextLevel}`
              : drop.pointsCost > 0
              ? `+${drop.pointsCost} pts & +20 XP earned`
              : '+20 XP from unlock',
          body: `${user.username} unlocked "${drop.title}".${nextLevel > prevLevel ? ` You reached Level ${nextLevel}!` : ''}`,
          createdAt: new Date().toISOString(),
          read: false,
        });
      }
      drop.unlockedBy.push(user.id);
      user.xp += 15;
      user.statsUpdatedAt = Date.now();
      saveDb(db);
    }

    res.json({
      accountUsername: drop.steamUsername,
      accountPassword: decryptedPassword,
      instructions: drop.instructions,
      user: sanitizeUser(user),
    });
  });

  app.post('/api/drops/:id/like', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === 'active');
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    const idx = drop.likes.indexOf(user.id);
    let liked = false;
    if (idx >= 0) {
      drop.likes.splice(idx, 1);
    } else {
      drop.likes.push(user.id);
      user.xp += 5;
      user.statsUpdatedAt = Date.now();
      liked = true;
    }
    saveDb(db);
    res.json({ liked, likesCount: drop.likes.length, user: sanitizeUser(user) });
  });

  app.post('/api/drops/:id/comments', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const text = String(req.body?.text || '').trim();
    const parentId = req.body?.parentId ? String(req.body.parentId) : null;
    if (text.length < 2 || text.length > 1000) {
      res.status(400).json({ error: 'Comment must be 2-1000 characters.' });
      return;
    }
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id && d.status === 'active');
    const user = db.users.find((u) => u.id === authUser.id);
    if (!drop || !user) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    const comment = {
      id: newId('c'),
      dropId: drop.id,
      uid: user.id,
      username: user.username,
      level: levelFromXp(user.xp),
      role: user.role,
      nameColor: user.nameColor,
      badge: user.badge,
      text,
      parentId,
      likes: [],
      createdAt: new Date().toISOString(),
    };
    db.comments.push(comment);
    user.xp += 10;
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.status(201).json({
      comment: { ...comment, likesCount: 0, likedByMe: false },
      user: sanitizeUser(user),
    });
  });

  app.post('/api/drops/:id/report', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 4 || reason.length > 300) {
      res.status(400).json({ error: 'Please provide a brief report reason.' });
      return;
    }
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id);
    if (!drop) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    if (drop.reports.some((r) => r.uid === authUser.id)) {
      res.status(409).json({ error: 'You already reported this listing.' });
      return;
    }
    drop.reports.push({
      uid: authUser.id,
      username: authUser.username,
      reason,
      createdAt: new Date().toISOString(),
    });
    if (drop.reports.length >= db.config.autoDisableReportThreshold) {
      drop.status = 'disabled';
    }
    saveDb(db);
    res.json({ ok: true, reportsCount: drop.reports.length, autoDisabled: drop.status === 'disabled' });
  });

  // ---------------- LEADERBOARD (REAL USERS ONLY) ----------------
  app.get('/api/leaderboard', (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const realUsers = db.users.filter((u) => !u.isSeededLeader && !u.disabled);
    const sorted = [...realUsers].sort((a, b) => b.xp - a.xp || a.createdAt.localeCompare(b.createdAt));
    const top10 = sorted.slice(0, 10).map((u, idx) => ({
      rank: idx + 1,
      id: u.id,
      username: u.username,
      displayName: u.displayName || '',
      avatarUrl: u.avatarUrl || '',
      xp: u.xp,
      level: levelFromXp(u.xp),
      role: u.role,
      nameColor: u.nameColor,
      badge: u.badge,
      plan: u.plan,
    }));

    let myPosition = null;
    if (viewer) {
      const idx = sorted.findIndex((u) => u.id === viewer.id);
      if (idx >= 0) {
        myPosition = {
          rank: idx + 1,
          id: viewer.id,
          username: viewer.username,
          displayName: viewer.displayName || '',
          avatarUrl: viewer.avatarUrl || '',
          xp: viewer.xp,
          level: levelFromXp(viewer.xp),
        };
      }
    }
    res.json({ top10, myPosition, totalRanked: sorted.length });
  });

  // Public profile lookup (for clicking users from leaderboard or drops)
  app.get('/api/users/:id/profile', (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const rawKey = decodeURIComponent(String(req.params.id || '')).trim();
    const target = db.users.find(
      (u) =>
        !u.isSeededLeader &&
        !u.disabled &&
        (u.id === rawKey || u.username.toLowerCase() === rawKey.toLowerCase())
    );
    if (!target) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    const userDrops = db.drops
      .filter((d) => d.publisherId === target.id && d.status === 'active')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const uploadsCount = userDrops.length;
    const totalLikes = userDrops.reduce((sum, d) => sum + d.likes.length, 0);
    const totalSales = userDrops.reduce(
      (sum, d) => sum + d.unlockedBy.filter((uid) => uid !== d.publisherId).length,
      0
    );
    const uploads = userDrops.map((d) => {
      const cc = db.comments.filter((c) => c.dropId === d.id).length;
      return formatDropForPublic(d, viewer, cc);
    });
    res.json({
      profile: {
        id: target.id,
        username: target.username,
        displayName: target.displayName || '',
        avatarUrl: target.avatarUrl || '',
        xp: target.xp,
        level: levelFromXp(target.xp),
        points: target.points,
        plan: target.plan,
        role: target.role,
        nameColor: target.nameColor,
        badge: target.badge,
        bio: target.bio || '',
        createdAt: target.createdAt,
      },
      uploadsCount,
      totalLikes,
      totalSales,
      uploads,
    });
  });

  // ---------------- GIVEAWAYS ----------------
  app.get('/api/giveaways', (req, res) => {
    const viewer = getAuthUser(req);
    const db = getDb();
    const list = db.giveaways.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      prize: g.prize,
      status: g.status,
      entriesCount: g.entries.length,
      maxEntries: g.maxEntries,
      enteredByMe: Boolean(viewer && g.entries.includes(viewer.id)),
      endsAt: g.endsAt,
      taskLabel: g.taskLabel,
      taskUrl: g.taskUrl,
      requiresCode: g.requiresCode,
      winner: g.winner,
      imageUrl: g.imageUrl || '',
    }));
    res.json({ giveaways: list });
  });

  app.post('/api/giveaways/:id/enter', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const gw = db.giveaways.find((g) => g.id === req.params.id);
    if (!gw || gw.status !== 'active') {
      res.status(400).json({ error: 'This giveaway has ended.' });
      return;
    }
    if (gw.entries.includes(authUser.id)) {
      res.status(409).json({ error: 'You already entered this giveaway.' });
      return;
    }
    gw.entries.push(authUser.id);
    saveDb(db);
    res.json({ ok: true, entriesCount: gw.entries.length });
  });

  // ---------------- STORE & REDEEM ----------------
  app.get('/api/store', (_req, res) => {
    const db = getDb();
    res.json({ products: db.products });
  });

  app.post('/api/store/:id/buy', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    const user = db.users.find((u) => u.id === authUser.id);
    if (!product || !user) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (!product.inStock || product.stockCount <= 0) {
      res.status(400).json({ error: 'This item is currently out of stock.' });
      return;
    }
    if (user.points < product.pricePoints) {
      res.status(400).json({ error: `Not enough points (${product.pricePoints} pts required).` });
      return;
    }
    user.points -= product.pricePoints;
    user.statsUpdatedAt = Date.now();
    product.stockCount -= 1;
    if (product.stockCount === 0) product.inStock = false;
    db.notifications.unshift({
      id: newId('n'),
      uid: user.id,
      title: 'Store Order Placed',
      body: `You redeemed "${product.title}" for ${product.pricePoints} pts. Contact @omarr_rr1 on Telegram to claim if needed.`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    saveDb(db);
    res.json({ ok: true, user: sanitizeUser(user), product });
  });

  const redeemAttempts = new Map<string, number[]>();

  app.post('/api/redeem', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const now = Date.now();
    const recent = (redeemAttempts.get(authUser.id) || []).filter((t) => now - t < 10 * 60_000);
    if (recent.length >= 15) {
      res.status(429).json({ error: 'Too many code attempts. Please wait a few minutes and try again.' });
      return;
    }
    recent.push(now);
    redeemAttempts.set(authUser.id, recent);

    const rawCode = String(req.body?.code || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!rawCode || rawCode.length > 64) {
      res.status(400).json({ error: 'Please enter a valid redeem code.' });
      return;
    }
    const candidateHashBuf = Buffer.from(hashRedeemCode(rawCode), 'hex');
    const db = getDb();
    const entry = db.redeemCodes.find((c) => {
      if (c.codeHash) {
        const storedBuf = Buffer.from(c.codeHash, 'hex');
        if (storedBuf.length === candidateHashBuf.length && crypto.timingSafeEqual(storedBuf, candidateHashBuf)) {
          return true;
        }
      }
      if (c.code && c.code.toUpperCase() === rawCode) {
        return true;
      }
      return false;
    });
    const user = db.users.find((u) => u.id === authUser.id);
    if (!entry || !user) {
      res.status(404).json({ error: 'Invalid or expired redeem code.' });
      return;
    }
    if (entry.usedBy.includes(user.id)) {
      res.status(409).json({ error: 'This code has already been used.', codeStatus: 'used' });
      return;
    }
    if (entry.usedBy.length >= entry.maxUses) {
      res.status(409).json({ error: 'This code has already been used.', codeStatus: 'used' });
      return;
    }
    entry.usedBy.push(user.id);
    entry.usedAt = new Date().toISOString();
    entry.usedByName = user.username;
    let message = '';
    if (entry.rewardPlan === 'points') {
      await syncUserFromFirestoreIfPossible(user, req);
      user.points += entry.pointsBonus;
      user.statsUpdatedAt = Date.now();
      message = `Redeemed +${entry.pointsBonus} pts!`;
    } else {
      await syncUserFromFirestoreIfPossible(user, req);
      user.plan = entry.rewardPlan;
      user.planUntil = new Date(Date.now() + entry.durationDays * 86400_000).toISOString();
      user.points += entry.pointsBonus;
      user.statsUpdatedAt = Date.now();
      message =
        entry.pointsBonus > 0
          ? `Activated ${entry.rewardPlan.toUpperCase()} plan (${entry.durationDays} days) + ${entry.pointsBonus} pts!`
          : `Activated ${entry.rewardPlan.toUpperCase()} plan (${entry.durationDays} days)!`;
      db.notifications.unshift({
        id: newId('n'),
        uid: user.id,
        title: `${entry.rewardPlan.toUpperCase()} Plan Activated!`,
        body:
          entry.pointsBonus > 0
            ? `Your ${entry.rewardPlan.toUpperCase()} subscription is active for ${entry.durationDays} days with +${entry.pointsBonus} bonus points.`
            : `Your ${entry.rewardPlan.toUpperCase()} subscription is active for ${entry.durationDays} days.`,
        createdAt: new Date().toISOString(),
        read: false,
      });
    }
    saveDb(db);
    res.json({
      ok: true,
      message,
      rewardPlan: entry.rewardPlan,
      pointsBonus: entry.pointsBonus,
      durationDays: entry.durationDays,
      user: sanitizeUser(user),
    });
  });

  // ---------------- OWNER CODE GENERATOR ----------------
  app.get('/api/admin/codes', requireOwner, (_req, res) => {
    const db = getDb();
    const list = [...db.redeemCodes]
      .reverse()
      .map((c, idx) => {
        const id = c.id || (c.codeHash ? c.codeHash.slice(0, 12) : c.code || `code-${idx}`);
        const usedCount = c.usedBy.length;
        const used = usedCount >= c.maxUses;
        return {
          id,
          preview: c.preview || c.code || '••••',
          label: c.label || '',
          rewardPlan: c.rewardPlan,
          pointsBonus: c.pointsBonus,
          durationDays: c.durationDays,
          maxUses: c.maxUses,
          usedCount,
          used,
          usedAt: c.usedAt || null,
          usedByName: c.usedByName || null,
          createdAt: c.createdAt || null,
          canDelete: !c.code && !used,
        };
      });
    res.json({ codes: list });
  });

  app.post('/api/admin/codes', requireOwner, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const planRaw = String(req.body?.rewardPlan || 'pro').toLowerCase();
    const rewardPlan: 'pro' | 'premium' | 'points' | null =
      planRaw === 'pro' ? 'pro' : planRaw === 'premium' ? 'premium' : planRaw === 'points' ? 'points' : null;
    if (!rewardPlan) {
      res.status(400).json({ error: 'Invalid reward plan.' });
      return;
    }

    const count = Math.floor(Number(req.body?.count));
    if (!Number.isFinite(count) || count < 1 || count > 100) {
      res.status(400).json({ error: 'Quantity must be between 1 and 100 codes per batch.' });
      return;
    }

    const durationDays =
      rewardPlan === 'points' ? 0 : Math.floor(Number(req.body?.durationDays ?? 30));
    if (rewardPlan !== 'points' && (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650)) {
      res.status(400).json({ error: 'Duration must be between 1 and 3650 days.' });
      return;
    }

    const pointsBonus = Math.floor(
      Number(req.body?.pointsBonus ?? (rewardPlan === 'pro' ? 1000 : rewardPlan === 'points' ? 100 : 0))
    );
    if (!Number.isFinite(pointsBonus) || pointsBonus < 0 || pointsBonus > 100000) {
      res.status(400).json({ error: 'Bonus points must be between 0 and 100,000.' });
      return;
    }

    const label = String(req.body?.label || '').trim().slice(0, 60);
    const db = getDb();
    const now = new Date().toISOString();
    const existingHashes = new Set(db.redeemCodes.map((c) => c.codeHash).filter(Boolean));
    const generated: {
      id: string;
      code: string;
      preview: string;
      rewardPlan: 'pro' | 'premium' | 'points';
      pointsBonus: number;
      durationDays: number;
      label: string;
    }[] = [];

    for (let i = 0; i < count; i++) {
      let plainCode = generateRedeemCodeString(rewardPlan);
      let codeHash = hashRedeemCode(plainCode);
      while (existingHashes.has(codeHash)) {
        plainCode = generateRedeemCodeString(rewardPlan);
        codeHash = hashRedeemCode(plainCode);
      }
      existingHashes.add(codeHash);

      const id = newId('rc');
      const preview = maskRedeemCode(plainCode);
      db.redeemCodes.push({
        id,
        codeHash,
        preview,
        label,
        createdAt: now,
        createdBy: authUser.email,
        rewardPlan,
        pointsBonus,
        durationDays,
        maxUses: 1,
        usedBy: [],
      });
      generated.push({
        id,
        code: plainCode,
        preview,
        rewardPlan,
        pointsBonus,
        durationDays,
        label,
      });
    }

    saveDb(db);
    res.status(201).json({ generated });
  });

  app.delete('/api/admin/codes/:id', requireOwner, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const db = getDb();
    const idx = db.redeemCodes.findIndex(
      (c) => (c.id && c.id === targetId) || (c.codeHash && c.codeHash.slice(0, 12) === targetId)
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Code not found.' });
      return;
    }
    const entry = db.redeemCodes[idx];
    if (entry.code) {
      res.status(400).json({ error: 'Default public code cannot be deleted here.' });
      return;
    }
    if (entry.usedBy.length > 0) {
      res.status(400).json({ error: 'Used codes cannot be deleted.' });
      return;
    }
    db.redeemCodes.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- OWNER & CO-OWNER FULL SITE MANAGEMENT (omar56417943@gmail.com, mouhebmouheb121@gmail.com) ----------------
  app.get('/api/admin/overview', requireOwner, (_req, res) => {
    const db = getDb();
    const drops = [...db.drops]
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt))
      .map((d) => formatDropForPublic(d, null, db.comments.filter((c) => c.dropId === d.id).length));
    const users = db.users
      .filter((u) => !u.isSeededLeader)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((u) => sanitizeUser(u));
    const giveaways = db.giveaways.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      prize: g.prize,
      status: g.status,
      entriesCount: g.entries.length,
      maxEntries: g.maxEntries,
      endsAt: g.endsAt,
      taskLabel: g.taskLabel,
      taskUrl: g.taskUrl,
      winner: g.winner,
      imageUrl: g.imageUrl || '',
    }));
    res.json({
      config: db.config,
      drops,
      products: db.products,
      giveaways,
      users,
      stats: {
        usersCount: users.length,
        dropsCount: drops.length,
        activeDropsCount: drops.filter((d) => d.status === 'active').length,
        productsCount: db.products.length,
        giveawaysCount: db.giveaways.length,
        commentsCount: db.comments.length,
        codesCount: db.redeemCodes.length,
      },
    });
  });

  app.patch('/api/admin/config', requireOwner, (req, res) => {
    const db = getDb();
    if (typeof req.body?.telegramHandle === 'string') {
      const h = req.body.telegramHandle.trim().slice(0, 64);
      if (h) db.config.telegramHandle = h;
    }
    if (typeof req.body?.telegramUrl === 'string') {
      const raw = req.body.telegramUrl.trim().slice(0, 200);
      if (raw && (raw.startsWith('https://') || raw.startsWith('http://'))) {
        db.config.telegramUrl = raw;
      }
    }
    if (req.body?.dailyFreeUnlockLimit !== undefined) {
      const n = Math.floor(Number(req.body.dailyFreeUnlockLimit));
      if (Number.isFinite(n) && n >= 1 && n <= 1000) db.config.dailyFreeUnlockLimit = n;
    }
    if (req.body?.autoDisableReportThreshold !== undefined) {
      const n = Math.floor(Number(req.body.autoDisableReportThreshold));
      if (Number.isFinite(n) && n >= 1 && n <= 100) db.config.autoDisableReportThreshold = n;
    }
    if (typeof req.body?.announcement === 'string') {
      db.config.announcement = req.body.announcement.trim().slice(0, 300);
    }
    if (req.body?.announcementImageUrl !== undefined) {
      db.config.announcementImageUrl = sanitizeImageUrl(req.body.announcementImageUrl);
    }
    if (typeof req.body?.maintenanceMode === 'boolean') {
      db.config.maintenanceMode = req.body.maintenanceMode;
    }
    saveDb(db);
    res.json({ config: db.config });
  });

  app.patch('/api/admin/drops/:id', requireOwner, (req, res) => {
    const db = getDb();
    const drop = db.drops.find((d) => d.id === req.params.id);
    if (!drop) {
      res.status(404).json({ error: 'Drop not found.' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
      drop.title = req.body.title.trim().slice(0, 100);
    }
    if (typeof req.body?.description === 'string' && req.body.description.trim().length >= 5) {
      drop.description = req.body.description.trim().slice(0, 2000);
    }
    if (typeof req.body?.instructions === 'string') {
      drop.instructions = req.body.instructions.trim().slice(0, 600);
    }
    if (req.body?.pointsCost !== undefined) {
      const n = Math.floor(Number(req.body.pointsCost));
      if (Number.isFinite(n) && n >= 0 && n <= 5000) drop.pointsCost = n;
    }
    if (req.body?.status === 'active' || req.body?.status === 'disabled') {
      drop.status = req.body.status;
    }
    if (typeof req.body?.pinned === 'boolean') {
      drop.pinned = req.body.pinned;
    }
    if (req.body?.access === 'free' || req.body?.access === 'vip') {
      drop.access = req.body.access;
    }
    saveDb(db);
    res.json({
      drop: formatDropForPublic(drop, null, db.comments.filter((c) => c.dropId === drop.id).length),
    });
  });

  app.delete('/api/drops/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const idx = db.drops.findIndex((d) => d.id === req.params.id);
    if (idx !== -1) {
      const drop = db.drops[idx];
      if (drop.publisherId !== authUser.id && !isOwnerUser(authUser)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      const [removed] = db.drops.splice(idx, 1);
      db.comments = db.comments.filter((c) => c.dropId !== removed.id);
      saveDb(db);
    }
    res.json({ ok: true, id: req.params.id });
  });

  app.delete('/api/admin/drops', requireOwner, (_req, res) => {
    const db = getDb();
    const deletedDrops = db.drops.length;
    const deletedComments = db.comments.length;
    db.drops = [];
    db.comments = [];
    saveDb(db);
    res.json({ ok: true, deletedDrops, deletedComments });
  });

  app.delete('/api/admin/drops/:id', requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.drops.findIndex((d) => d.id === req.params.id);
    if (idx !== -1) {
      const [removed] = db.drops.splice(idx, 1);
      db.comments = db.comments.filter((c) => c.dropId !== removed.id);
      saveDb(db);
    }
    res.json({ ok: true, id: req.params.id });
  });

  app.delete('/api/admin/comments/:id', requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.comments.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }
    const [removed] = db.comments.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true, id: removed.id });
  });

  app.post('/api/admin/products', requireOwner, (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 100);
    if (title.length < 2) {
      res.status(400).json({ error: 'Product title must be at least 2 characters.' });
      return;
    }
    const pricePoints = Math.max(0, Math.min(1_000_000, Math.floor(Number(req.body?.pricePoints ?? 50))));
    const stockCount = Math.max(0, Math.min(1_000_000, Math.floor(Number(req.body?.stockCount ?? 10))));
    const product = {
      id: newId('prod'),
      title,
      category: String(req.body?.category || 'Item').trim().slice(0, 60) || 'Item',
      pricePoints,
      inStock: stockCount > 0,
      stockCount,
      rating: 5,
      gradient: String(req.body?.gradient || 'from-teal-500/40 via-slate-800 to-indigo-900').slice(0, 120),
      tag: String(req.body?.tag || title.slice(0, 6).toUpperCase()).trim().slice(0, 16) || 'ITEM',
      description: String(req.body?.description || '').trim().slice(0, 500),
      imageUrl: sanitizeImageUrl(req.body?.imageUrl),
    };
    const db = getDb();
    db.products.unshift(product);
    saveDb(db);
    res.status(201).json({ product });
  });

  app.patch('/api/admin/products/:id', requireOwner, (req, res) => {
    const db = getDb();
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 2) {
      product.title = req.body.title.trim().slice(0, 100);
    }
    if (typeof req.body?.description === 'string') {
      product.description = req.body.description.trim().slice(0, 500);
    }
    if (typeof req.body?.tag === 'string' && req.body.tag.trim()) {
      product.tag = req.body.tag.trim().slice(0, 16).toUpperCase();
    }
    if (req.body?.imageUrl !== undefined) {
      product.imageUrl = sanitizeImageUrl(req.body.imageUrl);
    }
    if (req.body?.pricePoints !== undefined) {
      const n = Math.floor(Number(req.body.pricePoints));
      if (Number.isFinite(n) && n >= 0 && n <= 1_000_000) product.pricePoints = n;
    }
    if (req.body?.stockCount !== undefined) {
      const n = Math.floor(Number(req.body.stockCount));
      if (Number.isFinite(n) && n >= 0 && n <= 1_000_000) {
        product.stockCount = n;
        product.inStock = n > 0;
      }
    }
    if (typeof req.body?.inStock === 'boolean') {
      product.inStock = req.body.inStock;
    }
    saveDb(db);
    res.json({ product });
  });

  app.delete('/api/admin/products/:id', requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    db.products.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/giveaways', requireOwner, (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const prize = String(req.body?.prize || '').trim().slice(0, 80);
    if (title.length < 3 || !prize) {
      res.status(400).json({ error: 'Giveaway title and prize are required.' });
      return;
    }
    const maxEntries = Math.max(1, Math.min(1_000_000, Math.floor(Number(req.body?.maxEntries ?? 500))));
    const gw = {
      id: newId('gw'),
      title,
      description: String(req.body?.description || '').trim().slice(0, 800),
      prize,
      status: 'active' as const,
      maxEntries,
      entries: [] as string[],
      endsAt: String(req.body?.endsAt || 'Dec 31, 2027').trim().slice(0, 60),
      taskLabel: String(req.body?.taskLabel || 'Join Telegram @omarr_rr1').trim().slice(0, 180),
      taskUrl: String(req.body?.taskUrl || 'https://t.me/omarr_rr1').trim().slice(0, 300),
      secretCodeHash: null,
      requiresCode: false,
      winner: null as string | null,
      imageUrl: sanitizeImageUrl(req.body?.imageUrl),
    };
    const db = getDb();
    db.giveaways.unshift(gw);
    saveDb(db);
    res.status(201).json({ giveaway: { ...gw, entriesCount: 0 } });
  });

  app.patch('/api/admin/giveaways/:id', requireOwner, (req, res) => {
    const db = getDb();
    const gw = db.giveaways.find((g) => g.id === req.params.id);
    if (!gw) {
      res.status(404).json({ error: 'Giveaway not found.' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
      gw.title = req.body.title.trim().slice(0, 120);
    }
    if (typeof req.body?.prize === 'string' && req.body.prize.trim()) {
      gw.prize = req.body.prize.trim().slice(0, 80);
    }
    if (typeof req.body?.description === 'string') {
      gw.description = req.body.description.trim().slice(0, 800);
    }
    if (req.body?.imageUrl !== undefined) {
      gw.imageUrl = sanitizeImageUrl(req.body.imageUrl);
    }
    if (req.body?.status === 'active' || req.body?.status === 'ended') {
      gw.status = req.body.status;
    }
    if (req.body?.winner !== undefined) {
      gw.winner = typeof req.body.winner === 'string' && req.body.winner.trim()
        ? req.body.winner.trim().slice(0, 60)
        : null;
    }
    saveDb(db);
    res.json({ giveaway: { ...gw, entriesCount: gw.entries.length } });
  });

  app.delete('/api/admin/giveaways/:id', requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.giveaways.findIndex((g) => g.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Giveaway not found.' });
      return;
    }
    db.giveaways.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  app.patch('/api/admin/users/:id', requireOwner, (req, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id && !u.isSeededLeader);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const isTargetOwner = target.email.toLowerCase() === OWNER_EMAIL;
    if (req.body?.plan === 'free' || req.body?.plan === 'premium' || req.body?.plan === 'pro') {
      target.plan = req.body.plan;
      target.planUntil =
        req.body.plan === 'free'
          ? null
          : new Date(Date.now() + 30 * 86400_000).toISOString();
    }
    if (req.body?.points !== undefined) {
      const n = Math.floor(Number(req.body.points));
      if (Number.isFinite(n) && n >= 0 && n <= 100_000_000) target.points = n;
    }
    const hasXp = req.body?.xp !== undefined && Number.isFinite(Number(req.body.xp));
    const hasLevel = req.body?.level !== undefined && Number.isFinite(Number(req.body.level));
    if (hasXp) {
      const n = Math.floor(Number(req.body.xp));
      if (n >= 0 && n <= 100_000_000) target.xp = Math.max(1, n);
    }
    if (hasLevel) {
      const lvl = Math.floor(Number(req.body.level));
      if (lvl >= 1 && lvl <= 100_000) {
        const minXpForLevel = lvl > 1 ? (lvl - 1) * 100 : 1;
        if (!hasXp || levelFromXp(target.xp) !== lvl) {
          target.xp = minXpForLevel;
        }
      }
    }
    if (typeof req.body?.disabled === 'boolean' && !isTargetOwner) {
      target.disabled = req.body.disabled;
    }
    target.statsUpdatedAt = Date.now();
    const nextLevel = levelFromXp(target.xp);
    for (const d of db.drops) {
      if (d.publisherId === target.id) {
        d.publisherLevel = nextLevel;
      }
    }
    for (const c of db.comments) {
      if (c.uid === target.id) {
        c.level = nextLevel;
      }
    }
    saveDb(db);
    res.json({ user: sanitizeUser(target) });
  });

  app.delete('/api/admin/users/:id', requireOwner, (req, res) => {
    const db = getDb();
    const idx = db.users.findIndex((u) => u.id === req.params.id && !u.isSeededLeader);
    if (idx === -1) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (db.users[idx].email.toLowerCase() === OWNER_EMAIL) {
      res.status(400).json({ error: 'The owner account cannot be deleted.' });
      return;
    }
    const [removed] = db.users.splice(idx, 1);
    db.drops = db.drops.filter((d) => d.publisherId !== removed.id);
    db.comments = db.comments.filter((c) => c.uid !== removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/sync-from-cloud', requireOwner, (req, res) => {
    const db = getDb();
    let changed = false;

    if (req.body?.config && typeof req.body.config === 'object') {
      const c = req.body.config as Record<string, unknown>;
      if (typeof c.announcement === 'string') {
        db.config.announcement = c.announcement.slice(0, 300);
        changed = true;
      }
      if (typeof c.announcementImageUrl === 'string') {
        db.config.announcementImageUrl = sanitizeImageUrl(c.announcementImageUrl);
        changed = true;
      }
      if (typeof c.telegramHandle === 'string' && c.telegramHandle.trim()) {
        db.config.telegramHandle = c.telegramHandle.trim().slice(0, 64);
        changed = true;
      }
      if (typeof c.telegramUrl === 'string' && c.telegramUrl.startsWith('http')) {
        db.config.telegramUrl = c.telegramUrl.slice(0, 200);
        changed = true;
      }
      if (typeof c.maintenanceMode === 'boolean') {
        db.config.maintenanceMode = c.maintenanceMode;
        changed = true;
      }
      if (c.dailyFreeUnlockLimit !== undefined) {
        const n = Math.floor(Number(c.dailyFreeUnlockLimit));
        if (Number.isFinite(n) && n >= 1 && n <= 1000) {
          db.config.dailyFreeUnlockLimit = n;
          changed = true;
        }
      }
      if (c.autoDisableReportThreshold !== undefined) {
        const n = Math.floor(Number(c.autoDisableReportThreshold));
        if (Number.isFinite(n) && n >= 1 && n <= 100) {
          db.config.autoDisableReportThreshold = n;
          changed = true;
        }
      }
    }

    if (Array.isArray(req.body?.products) && req.body.products.length > 0) {
      for (const p of req.body.products) {
        if (!p || typeof p.id !== 'string' || typeof p.title !== 'string') continue;
        const existingProd = db.products.find((x) => x.id === p.id);
        const normalized = {
          id: p.id,
          title: String(p.title).slice(0, 100),
          category: String(p.category || 'Item').slice(0, 60),
          pricePoints: Math.max(0, Math.floor(Number(p.pricePoints) || 0)),
          inStock: Boolean(p.inStock),
          stockCount: Math.max(0, Math.floor(Number(p.stockCount) || 0)),
          rating: Number(p.rating) || 5,
          gradient: String(p.gradient || 'from-teal-500/40 via-slate-800 to-indigo-900').slice(0, 120),
          tag: String(p.tag || 'ITEM').slice(0, 16),
          description: String(p.description || '').slice(0, 500),
          imageUrl: sanitizeImageUrl(p.imageUrl),
        };
        if (!existingProd) {
          db.products.push(normalized);
          changed = true;
        } else {
          Object.assign(existingProd, normalized);
          changed = true;
        }
      }
    }

    if (Array.isArray(req.body?.giveaways) && req.body.giveaways.length > 0) {
      for (const g of req.body.giveaways) {
        if (!g || typeof g.id !== 'string' || typeof g.title !== 'string') continue;
        const existingGw = db.giveaways.find((x) => x.id === g.id);
        const normalizedGw = {
          title: String(g.title).slice(0, 120),
          description: String(g.description || '').slice(0, 800),
          prize: String(g.prize || '').slice(0, 80),
          status: g.status === 'ended' ? ('ended' as const) : ('active' as const),
          maxEntries: Math.max(1, Math.floor(Number(g.maxEntries) || 500)),
          endsAt: String(g.endsAt || '').slice(0, 60),
          taskLabel: String(g.taskLabel || '').slice(0, 180),
          taskUrl: String(g.taskUrl || 'https://t.me/omarr_rr1').slice(0, 300),
          winner: typeof g.winner === 'string' && g.winner.trim() ? g.winner.slice(0, 60) : null,
          imageUrl: sanitizeImageUrl(g.imageUrl),
        };
        if (!existingGw) {
          db.giveaways.push({
            id: g.id,
            ...normalizedGw,
            entries: [],
            secretCodeHash: null,
            requiresCode: false,
          });
          changed = true;
        } else {
          Object.assign(existingGw, normalizedGw);
          changed = true;
        }
      }
    }

    if (Array.isArray(req.body?.publicProfiles) && req.body.publicProfiles.length > 0) {
      for (const p of req.body.publicProfiles) {
        if (!p || typeof p.uid !== 'string' || typeof p.username !== 'string') continue;
        const pLevel = Math.max(1, Math.floor(Number(p.level) || 1));
        const pXp = Math.max(1, Math.floor(Number(p.xp) || 1), pLevel > 1 ? (pLevel - 1) * 100 : 1);
        const pPoints = Math.max(0, Math.floor(Number(p.points) || 0));
        const pPlan: 'free' | 'premium' | 'pro' =
          p.plan === 'pro' ? 'pro' : p.plan === 'premium' ? 'premium' : 'free';
        const existingUser = db.users.find((u) => u.id === p.uid);
        if (!existingUser) {
          const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
          db.users.push({
            id: p.uid.slice(0, 128),
            email: `${p.uid.slice(0, 64)}@public.steamdrop.local`,
            username: String(p.username).slice(0, 24) || 'Member',
            displayName: typeof p.displayName === 'string' ? p.displayName.slice(0, 32) : '',
            avatarUrl: sanitizeImageUrl(p.avatarUrl),
            passwordHash: hash,
            salt,
            xp: pXp,
            points: pPoints,
            plan: pPlan,
            planUntil: null,
            role: p.role === 'admin' ? 'admin' : p.role === 'mod' ? 'mod' : 'user',
            nameColor: typeof p.nameColor === 'string' ? p.nameColor.slice(0, 32) : '#E2E8F0',
            badge: typeof p.badge === 'string' ? p.badge.slice(0, 24) : '',
            bio: typeof p.bio === 'string' ? p.bio.slice(0, 240) : '',
            createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
            disabled: false,
            unlocksToday: 0,
            unlocksDate: new Date().toISOString().slice(0, 10),
          });
          changed = true;
        } else {
          if (pXp !== existingUser.xp && pXp > 1) {
            existingUser.xp = pXp;
            changed = true;
          }
          if (pPoints !== existingUser.points) {
            existingUser.points = pPoints;
            changed = true;
          }
          if (pPlan !== existingUser.plan) {
            existingUser.plan = pPlan;
            changed = true;
          }
          if (typeof p.displayName === 'string' && p.displayName && !existingUser.displayName) {
            existingUser.displayName = p.displayName.slice(0, 32);
            changed = true;
          }
          if (typeof p.avatarUrl === 'string' && p.avatarUrl && !existingUser.avatarUrl) {
            existingUser.avatarUrl = sanitizeImageUrl(p.avatarUrl);
            changed = true;
          }
          if (typeof p.bio === 'string' && p.bio && !existingUser.bio) {
            existingUser.bio = p.bio.slice(0, 240);
            changed = true;
          }
          if (typeof p.nameColor === 'string' && p.nameColor && p.nameColor !== '#E2E8F0' && existingUser.nameColor === '#E2E8F0') {
            existingUser.nameColor = p.nameColor.slice(0, 32);
            changed = true;
          }
          if (typeof p.badge === 'string' && p.badge && !existingUser.badge) {
            existingUser.badge = p.badge.slice(0, 24);
            changed = true;
          }
        }
      }
    }

    const secretMap = new Map<string, { steamUsername: string; steamPassword: string; instructions: string }>();
    if (Array.isArray(req.body?.secrets)) {
      for (const s of req.body.secrets) {
        if (!s || typeof s.dropId !== 'string') continue;
        const u = typeof s.steamUsername === 'string' ? s.steamUsername.trim().slice(0, 200) : '';
        const p = typeof s.steamPassword === 'string' ? s.steamPassword.slice(0, 500) : '';
        const inst = typeof s.instructions === 'string' ? s.instructions.trim().slice(0, 600) : '';
        if (u && p) {
          secretMap.set(s.dropId, { steamUsername: u, steamPassword: p, instructions: inst });
        }
      }
    }

    if (Array.isArray(req.body?.drops) && req.body.drops.length > 0) {
      for (const d of req.body.drops) {
        if (!d || typeof d.id !== 'string' || typeof d.title !== 'string') continue;
        const sec = secretMap.get(d.id);
        const existingDrop = db.drops.find((x) => x.id === d.id);
        const games = Array.isArray(d.games)
          ? d.games.map((g: unknown) => String(g).slice(0, 80)).filter(Boolean).slice(0, 40)
          : [];
        const unlockReq =
          d.unlockRequirement === 'like' ||
          d.unlockRequirement === 'comment' ||
          d.unlockRequirement === 'vip'
            ? d.unlockRequirement
            : 'login';
        if (existingDrop) {
          existingDrop.title = String(d.title).slice(0, 100);
          existingDrop.description = String(d.description || existingDrop.description).slice(0, 2000);
          if (games.length > 0) existingDrop.games = games;
          existingDrop.pointsCost = Math.max(0, Math.min(5000, Math.floor(Number(d.pointsCost) || 0)));
          existingDrop.unlockRequirement = unlockReq;
          existingDrop.access = d.access === 'vip' ? 'vip' : 'free';
          existingDrop.status = d.status === 'disabled' ? 'disabled' : 'active';
          existingDrop.pinned = Boolean(d.pinned);
          if (typeof d.instructions === 'string') {
            existingDrop.instructions = d.instructions.slice(0, 600);
          }
          changed = true;
          continue;
        }
        // Never restore legacy broken cloud drops that have no Steam credentials
        if (!sec && req.body?.allowWithoutSecrets !== true) continue;
        db.drops.push({
          id: d.id.slice(0, 128),
          title: String(d.title).slice(0, 100),
          description: String(d.description || 'Steam account listing').slice(0, 2000),
          games,
          pointsCost: Math.max(0, Math.min(5000, Math.floor(Number(d.pointsCost) || 0))),
          unlockRequirement: unlockReq,
          access: d.access === 'vip' ? 'vip' : 'free',
          status: d.status === 'disabled' ? 'disabled' : 'active',
          pinned: Boolean(d.pinned),
          publisherId: String(d.publisherId || '').slice(0, 128),
          publisherName: String(d.publisherName || 'Member').slice(0, 32),
          publisherLevel: Math.max(1, Math.floor(Number(d.publisherLevel) || 1)),
          publisherRole: d.publisherRole === 'admin' ? 'admin' : d.publisherRole === 'mod' ? 'mod' : 'user',
          publisherColor: String(d.publisherColor || '#E2E8F0').slice(0, 32),
          publisherBadge: String(d.publisherBadge || '').slice(0, 24),
          publisherJoinedAt: typeof d.publisherJoinedAt === 'string' ? d.publisherJoinedAt : new Date().toISOString(),
          views: 0,
          likes: [],
          reports: [],
          unlockedBy: [],
          steamVerified: Boolean(d.steamVerified),
          steamId64: String(d.steamId64 || '').slice(0, 64),
          steamPersonaName: String(d.steamPersonaName || '').slice(0, 64),
          steamProfileUrl: String(d.steamProfileUrl || '').slice(0, 300),
          steamAvatarUrl: sanitizeImageUrl(d.steamAvatarUrl),
          steamPrivacy: d.steamVerified ? 'public' : 'login-only',
          vacBanned: false,
          steamUsername: sec?.steamUsername || '',
          encryptedPassword: sec?.steamPassword ? encryptCredential(sec.steamPassword) : '',
          instructions: sec?.instructions || String(d.instructions || '').slice(0, 600),
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString(),
        });
        changed = true;
      }
    }

    for (const [dropId, sec] of secretMap.entries()) {
      const drop = db.drops.find((x) => x.id === dropId);
      if (!drop) continue;
      if (!drop.steamUsername || !drop.encryptedPassword) {
        drop.steamUsername = sec.steamUsername;
        drop.encryptedPassword = encryptCredential(sec.steamPassword);
        if (sec.instructions) {
          drop.instructions = sec.instructions;
        }
        changed = true;
      }
    }

    if (changed) saveDb(db);
    res.json({ ok: true, restored: changed });
  });

  app.get('/api/admin/export-backup', requireOwner, (_req, res) => {
    const db = getDb();
    const drops = db.drops.map((d) => {
      let plainPass = '';
      try {
        plainPass = d.encryptedPassword ? decryptCredential(d.encryptedPassword) : '';
      } catch {
        plainPass = '';
      }
      return {
        id: d.id,
        title: d.title,
        description: d.description,
        games: d.games,
        gamesCount: d.games.length,
        pointsCost: d.pointsCost,
        unlockRequirement: d.unlockRequirement,
        access: d.access,
        status: d.status,
        pinned: d.pinned,
        publisherId: d.publisherId,
        publisherName: d.publisherName,
        publisherLevel: d.publisherLevel,
        publisherRole: d.publisherRole,
        publisherColor: d.publisherColor,
        publisherBadge: d.publisherBadge,
        publisherJoinedAt: d.publisherJoinedAt,
        views: d.views,
        steamVerified: d.steamVerified,
        steamId64: d.steamId64,
        steamPersonaName: d.steamPersonaName,
        steamProfileUrl: d.steamProfileUrl,
        steamAvatarUrl: d.steamAvatarUrl,
        steamPrivacy: d.steamPrivacy,
        vacBanned: d.vacBanned,
        steamUsername: d.steamUsername,
        steamPassword: plainPass,
        instructions: d.instructions,
        createdAt: d.createdAt,
      };
    });
    const users = db.users
      .filter((u) => !u.isSeededLeader)
      .map((u) => ({
        ...sanitizeUser(u),
        disabled: u.disabled,
      }));
    res.json({
      exportedAt: new Date().toISOString(),
      config: db.config,
      users,
      drops,
      comments: db.comments,
      products: db.products,
      giveaways: db.giveaways,
    });
  });

  app.post('/api/admin/import-backup', requireOwner, (req, res) => {
    const db = getDb();
    const payload = (req.body || {}) as {
      config?: Record<string, unknown>;
      users?: Array<Record<string, unknown>>;
      drops?: Array<Record<string, unknown>>;
      comments?: Array<Record<string, unknown>>;
      products?: Array<Record<string, unknown>>;
      giveaways?: Array<Record<string, unknown>>;
    };

    let importedUsers = 0;
    let importedDrops = 0;
    let importedCredentials = 0;
    let importedComments = 0;

    if (payload.config && typeof payload.config === 'object') {
      const c = payload.config;
      if (typeof c.announcement === 'string') db.config.announcement = c.announcement.slice(0, 300);
      if (typeof c.announcementImageUrl === 'string') {
        db.config.announcementImageUrl = sanitizeImageUrl(c.announcementImageUrl);
      }
      if (typeof c.telegramHandle === 'string' && c.telegramHandle.trim()) {
        db.config.telegramHandle = c.telegramHandle.trim().slice(0, 64);
      }
      if (typeof c.telegramUrl === 'string' && c.telegramUrl.startsWith('http')) {
        db.config.telegramUrl = c.telegramUrl.slice(0, 200);
      }
      if (typeof c.maintenanceMode === 'boolean') db.config.maintenanceMode = c.maintenanceMode;
    }

    if (Array.isArray(payload.users)) {
      for (const raw of payload.users) {
        if (!raw || typeof raw.id !== 'string' || typeof raw.username !== 'string') continue;
        const id = raw.id.trim().slice(0, 128);
        const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : `${id}@public.steamdrop.local`;
        const existing = db.users.find((u) => u.id === id || (!email.endsWith('@public.steamdrop.local') && u.email.toLowerCase() === email));
        if (!existing) {
          const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
          db.users.push({
            id,
            email,
            username: raw.username.trim().slice(0, 24) || 'Member',
            displayName: typeof raw.displayName === 'string' ? raw.displayName.trim().slice(0, 32) : '',
            avatarUrl: sanitizeImageUrl(raw.avatarUrl),
            passwordHash: hash,
            salt,
            xp: Math.max(1, Math.floor(Number(raw.xp) || 1)),
            points: Math.max(0, Math.floor(Number(raw.points) || 0)),
            plan: raw.plan === 'pro' ? 'pro' : raw.plan === 'premium' ? 'premium' : 'free',
            planUntil: typeof raw.planUntil === 'string' ? raw.planUntil : null,
            role: isOwnerUser({ email }) ? 'admin' : raw.role === 'mod' ? 'mod' : 'user',
            nameColor: typeof raw.nameColor === 'string' ? raw.nameColor.slice(0, 32) : '#E2E8F0',
            badge: typeof raw.badge === 'string' ? raw.badge.slice(0, 24) : '',
            bio: typeof raw.bio === 'string' ? raw.bio.slice(0, 240) : '',
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
            disabled: Boolean(raw.disabled),
            unlocksToday: 0,
            unlocksDate: new Date().toISOString().slice(0, 10),
          });
          importedUsers += 1;
        } else {
          if (typeof raw.xp === 'number' && raw.xp > existing.xp) existing.xp = Math.floor(raw.xp);
          if (typeof raw.points === 'number' && raw.points > existing.points) existing.points = Math.floor(raw.points);
          if (raw.plan === 'pro' || raw.plan === 'premium') existing.plan = raw.plan;
          if (!existing.displayName && typeof raw.displayName === 'string') existing.displayName = raw.displayName.slice(0, 32);
          if (!existing.avatarUrl && typeof raw.avatarUrl === 'string') existing.avatarUrl = sanitizeImageUrl(raw.avatarUrl);
        }
      }
    }

    if (Array.isArray(payload.drops)) {
      for (const raw of payload.drops) {
        if (!raw || typeof raw.title !== 'string') continue;
        const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 128) : newId('drop');
        const steamUsername = typeof raw.steamUsername === 'string'
          ? raw.steamUsername.trim().slice(0, 200)
          : typeof raw.accountUsername === 'string'
          ? raw.accountUsername.trim().slice(0, 200)
          : '';
        const steamPassword = typeof raw.steamPassword === 'string'
          ? raw.steamPassword.slice(0, 500)
          : typeof raw.accountPassword === 'string'
          ? raw.accountPassword.slice(0, 500)
          : '';

        const existing = db.drops.find((d) => d.id === id);
        if (existing) {
          if (steamUsername && steamPassword) {
            existing.steamUsername = steamUsername;
            existing.encryptedPassword = encryptCredential(steamPassword);
            importedCredentials += 1;
          }
          if (typeof raw.instructions === 'string' && raw.instructions.trim()) {
            existing.instructions = raw.instructions.trim().slice(0, 600);
          }
          continue;
        }

        const games = Array.isArray(raw.games)
          ? raw.games.map((g) => String(g).trim().slice(0, 80)).filter(Boolean).slice(0, 40)
          : ['Steam Game'];
        const unlockReq =
          raw.unlockRequirement === 'like' ||
          raw.unlockRequirement === 'comment' ||
          raw.unlockRequirement === 'vip'
            ? raw.unlockRequirement
            : 'login';
        db.drops.push({
          id,
          title: raw.title.trim().slice(0, 100) || 'Steam Drop',
          description: String(raw.description || 'Steam account listing').trim().slice(0, 2000),
          games: games.length ? games : ['Steam Game'],
          pointsCost: Math.max(0, Math.min(5000, Math.floor(Number(raw.pointsCost) || 0))),
          unlockRequirement: unlockReq,
          access: raw.access === 'vip' ? 'vip' : 'free',
          status: raw.status === 'disabled' ? 'disabled' : 'active',
          pinned: Boolean(raw.pinned),
          publisherId: String(raw.publisherId || '').slice(0, 128),
          publisherName: String(raw.publisherName || 'Member').slice(0, 32),
          publisherLevel: Math.max(1, Math.floor(Number(raw.publisherLevel) || 1)),
          publisherRole: raw.publisherRole === 'admin' ? 'admin' : raw.publisherRole === 'mod' ? 'mod' : 'user',
          publisherColor: String(raw.publisherColor || '#E2E8F0').slice(0, 32),
          publisherBadge: String(raw.publisherBadge || '').slice(0, 24),
          publisherJoinedAt: typeof raw.publisherJoinedAt === 'string' ? raw.publisherJoinedAt : new Date().toISOString(),
          views: Math.max(0, Math.floor(Number(raw.views) || 0)),
          likes: [],
          reports: [],
          unlockedBy: [],
          steamVerified: Boolean(raw.steamVerified),
          steamId64: String(raw.steamId64 || '').slice(0, 64),
          steamPersonaName: String(raw.steamPersonaName || '').slice(0, 64),
          steamProfileUrl: String(raw.steamProfileUrl || '').slice(0, 300),
          steamAvatarUrl: sanitizeImageUrl(raw.steamAvatarUrl),
          steamPrivacy: raw.steamVerified ? 'public' : 'login-only',
          vacBanned: Boolean(raw.vacBanned),
          steamUsername,
          encryptedPassword: steamPassword ? encryptCredential(steamPassword) : '',
          instructions: String(raw.instructions || 'Switch to Offline Mode after downloading.').slice(0, 600),
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        });
        importedDrops += 1;
        if (steamUsername && steamPassword) importedCredentials += 1;
      }
    }

    if (Array.isArray(payload.comments)) {
      for (const c of payload.comments) {
        if (!c || typeof c.dropId !== 'string' || typeof c.text !== 'string') continue;
        const id = typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 128) : newId('c');
        if (!db.comments.some((x) => x.id === id)) {
          db.comments.push({
            id,
            dropId: c.dropId.slice(0, 128),
            uid: String(c.uid || '').slice(0, 128),
            username: String(c.username || 'Member').slice(0, 32),
            level: Math.max(1, Math.floor(Number(c.level) || 1)),
            role: c.role === 'admin' ? 'admin' : c.role === 'mod' ? 'mod' : 'user',
            nameColor: String(c.nameColor || '#E2E8F0').slice(0, 32),
            badge: String(c.badge || '').slice(0, 24),
            text: c.text.slice(0, 1000),
            parentId: null,
            likes: [],
            createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
          });
          importedComments += 1;
        }
      }
    }

    if (Array.isArray(payload.products)) {
      for (const p of payload.products) {
        if (!p || typeof p.id !== 'string' || typeof p.title !== 'string') continue;
        if (!db.products.some((x) => x.id === p.id)) {
          db.products.push({
            id: p.id,
            title: String(p.title).slice(0, 100),
            category: String(p.category || 'Item').slice(0, 60),
            pricePoints: Math.max(0, Math.floor(Number(p.pricePoints) || 0)),
            inStock: Boolean(p.inStock),
            stockCount: Math.max(0, Math.floor(Number(p.stockCount) || 0)),
            rating: Number(p.rating) || 5,
            gradient: String(p.gradient || 'from-teal-500/40 via-slate-800 to-indigo-900').slice(0, 120),
            tag: String(p.tag || 'ITEM').slice(0, 16),
            description: String(p.description || '').slice(0, 500),
            imageUrl: sanitizeImageUrl(p.imageUrl),
          });
        }
      }
    }

    if (Array.isArray(payload.giveaways)) {
      for (const g of payload.giveaways) {
        if (!g || typeof g.id !== 'string' || typeof g.title !== 'string') continue;
        if (!db.giveaways.some((x) => x.id === g.id)) {
          db.giveaways.push({
            id: g.id,
            title: String(g.title).slice(0, 120),
            description: String(g.description || '').slice(0, 800),
            prize: String(g.prize || '').slice(0, 80),
            status: g.status === 'ended' ? 'ended' : 'active',
            maxEntries: Math.max(1, Math.floor(Number(g.maxEntries) || 500)),
            entries: [],
            endsAt: String(g.endsAt || '').slice(0, 60),
            taskLabel: String(g.taskLabel || '').slice(0, 180),
            taskUrl: String(g.taskUrl || 'https://t.me/omarr_rr1').slice(0, 300),
            secretCodeHash: null,
            requiresCode: false,
            winner: typeof g.winner === 'string' ? g.winner.slice(0, 60) : null,
            imageUrl: sanitizeImageUrl(g.imageUrl),
          });
        }
      }
    }

    saveDb(db);
    res.json({
      ok: true,
      importedUsers,
      importedDrops,
      importedCredentials,
      importedComments,
    });
  });

  // Premium upgrade via points (Pro & Telegram payment directs to t.me/omarr_rr1)
  app.post('/api/premium/buy-with-points', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (user.points < 499) {
      res.status(400).json({ error: 'You need 499 pts to buy Premium, or pay directly via Telegram @omarr_rr1.' });
      return;
    }
    user.points -= 499;
    user.plan = 'premium';
    user.planUntil = new Date(Date.now() + 30 * 86400_000).toISOString();
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.json({ ok: true, user: sanitizeUser(user) });
  });

  // ---------------- MESSAGES & NOTIFICATIONS ----------------
  app.get('/api/messages', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const list = db.messages
      .filter((m) => m.fromUid === authUser.id || m.toUid === authUser.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    db.messages.forEach((m) => {
      if (m.toUid === authUser.id) m.read = true;
    });
    saveDb(db);
    res.json({ messages: list });
  });

  app.post('/api/messages', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const toUsername = String(req.body?.toUsername || 'Omar').trim();
    const text = String(req.body?.text || '').trim();
    if (text.length < 1 || text.length > 800) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.username.toLowerCase() === toUsername.toLowerCase());
    if (!target) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }
    const msg = {
      id: newId('m'),
      fromUid: authUser.id,
      fromName: authUser.username,
      toUid: target.id,
      text,
      createdAt: new Date().toISOString(),
      read: false,
    };
    db.messages.push(msg);
    saveDb(db);
    res.status(201).json({ message: msg });
  });

  app.get('/api/notifications', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const list = db.notifications.filter((n) => n.uid === authUser.id).slice(0, 30);
    db.notifications.forEach((n) => {
      if (n.uid === authUser.id) n.read = true;
    });
    saveDb(db);
    res.json({ notifications: list });
  });

  // ---------------- PROFILE STATS & UPLOAD HISTORY ----------------
  app.get('/api/profile/stats', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const myDrops = db.drops
      .filter((d) => d.publisherId === authUser.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const uploadsCount = myDrops.length;
    const totalLikes = myDrops.reduce((sum, d) => sum + d.likes.length, 0);
    const totalSales = myDrops.reduce(
      (sum, d) => sum + d.unlockedBy.filter((uid) => uid !== d.publisherId).length,
      0
    );

    const uploads = myDrops.map((d) => {
      const cc = db.comments.filter((c) => c.dropId === d.id).length;
      return formatDropForPublic(d, authUser, cc);
    });

    res.json({ uploadsCount, totalLikes, totalSales, uploads });
  });

  // ---------------- GOOGLE REWARDED AD SESSIONS ----------------
  const WHEEL_DAILY_LIMIT = 5;
  const AD_MIN_ELAPSED_MS = 7_500;

  function syncDailyCounters(u: StoredUser) {
    const today = new Date().toISOString().slice(0, 10);
    if (u.spinsDate !== today) {
      u.spinsDate = today;
      u.spinsToday = 0;
    }
    if (u.storeAdsDate !== today) {
      u.storeAdsDate = today;
      u.storeAdsToday = 0;
    }
  }

  app.get('/api/wheel/status', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    syncDailyCounters(user);
    saveDb(db);
    res.json({
      spinsUsedToday: user.spinsToday ?? 0,
      spinsLimit: WHEEL_DAILY_LIMIT,
      spinsRemaining: Math.max(0, WHEEL_DAILY_LIMIT - (user.spinsToday ?? 0)),
      storeAdsToday: user.storeAdsToday ?? 0,
      storeAdsLimit: null,
      storeAdsRemaining: null,
    });
  });

  app.post('/api/ads/session', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const purpose: 'wheel' | 'store' | null =
      req.body?.purpose === 'wheel' ? 'wheel' : req.body?.purpose === 'store' ? 'store' : null;
    if (!purpose) {
      res.status(400).json({ error: 'Invalid ad session purpose.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    syncDailyCounters(user);

    if (purpose === 'wheel' && (user.spinsToday ?? 0) >= WHEEL_DAILY_LIMIT) {
      res.status(429).json({ error: `Daily limit reached (${WHEEL_DAILY_LIMIT}/${WHEEL_DAILY_LIMIT} spins today). Come back tomorrow!` });
      return;
    }

    const session = {
      id: newId('ad'),
      uid: user.id,
      purpose,
      startedAt: Date.now(),
      consumed: false,
    };
    db.adSessions.push(session);
    // Keep last 500 sessions only
    if (db.adSessions.length > 500) {
      db.adSessions = db.adSessions.slice(-500);
    }
    saveDb(db);

    res.json({ sessionId: session.id, purpose });
  });

  // Lucky Wheel spin — requires completed Google rewarded ad session
  // Exact probabilities: 1 = 80%, 2 = 12%, 3 = 5%, 4 = 3%
  app.post('/api/wheel/spin', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const sessionId = String(req.body?.sessionId || '');
    const adGranted = req.body?.adGranted === true;
    if (!adGranted) {
      res.status(400).json({ error: 'Please finish watching the rewarded ad before spinning.' });
      return;
    }

    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    syncDailyCounters(user);

    if ((user.spinsToday ?? 0) >= WHEEL_DAILY_LIMIT) {
      res.status(429).json({ error: `Daily limit reached (${WHEEL_DAILY_LIMIT}/${WHEEL_DAILY_LIMIT} spins).` });
      return;
    }

    const session = db.adSessions.find(
      (s) => s.id === sessionId && s.uid === user.id && s.purpose === 'wheel' && !s.consumed
    );
    if (!session) {
      res.status(400).json({ error: 'Invalid or already used rewarded ad session.' });
      return;
    }

    const elapsedWheelMs = Date.now() - session.startedAt;
    if (elapsedWheelMs < AD_MIN_ELAPSED_MS) {
      res.status(400).json({ error: `Please finish watching the ad (${Math.ceil((AD_MIN_ELAPSED_MS - elapsedWheelMs) / 1000)}s left).` });
      return;
    }

    session.consumed = true;
    user.spinsToday = (user.spinsToday ?? 0) + 1;

    // CSPRNG roll: 0..99
    const roll = crypto.randomInt(100);
    let prize: 1 | 2 | 3 | 4 = 1;
    if (roll < 80) prize = 1;       // 80%
    else if (roll < 92) prize = 2;  // 12%
    else if (roll < 97) prize = 3;  // 5%
    else prize = 4;                 // 3%

    user.points += prize;
    user.xp += 5;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId('n'),
      uid: user.id,
      title: `Lucky Wheel: +${prize} pt${prize > 1 ? 's' : ''}!`,
      body: `Spin ${user.spinsToday}/${WHEEL_DAILY_LIMIT} today awarded ${prize} point${prize > 1 ? 's' : ''} and +5 XP.`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    saveDb(db);

    res.json({
      prize,
      spinsUsedToday: user.spinsToday,
      spinsLimit: WHEEL_DAILY_LIMIT,
      spinsRemaining: Math.max(0, WHEEL_DAILY_LIMIT - user.spinsToday),
      user: sanitizeUser(user),
    });
  });

  // Store rewarded ad claim (+1 pt, +5 XP, unlimited)
  app.post('/api/store/claim-ad-reward', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const sessionId = String(req.body?.sessionId || '');
    const adGranted = req.body?.adGranted === true;
    if (!adGranted) {
      res.status(400).json({ error: 'Ad reward was not completed yet.' });
      return;
    }

    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    syncDailyCounters(user);

    const session = db.adSessions.find(
      (s) => s.id === sessionId && s.uid === user.id && s.purpose === 'store' && !s.consumed
    );
    if (!session) {
      res.status(400).json({ error: 'Invalid or already claimed rewarded ad session.' });
      return;
    }

    const elapsedStoreMs = Date.now() - session.startedAt;
    if (elapsedStoreMs < AD_MIN_ELAPSED_MS) {
      res.status(400).json({ error: `Please finish watching the ad (${Math.ceil((AD_MIN_ELAPSED_MS - elapsedStoreMs) / 1000)}s left).` });
      return;
    }

    session.consumed = true;
    user.storeAdsToday = (user.storeAdsToday ?? 0) + 1;
    // Unlimited rewarded ad claim (+1 pt, +5 XP)
    const rewardPts = 1;
    user.points += rewardPts;
    user.xp += 5;
    user.statsUpdatedAt = Date.now();
    db.notifications.unshift({
      id: newId('n'),
      uid: user.id,
      title: `+${rewardPts} pt Earned!`,
      body: `Rewarded ad completed (#${user.storeAdsToday} today).`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    saveDb(db);

    res.json({
      rewardPts,
      storeAdsToday: user.storeAdsToday,
      storeAdsLimit: null,
      storeAdsRemaining: null,
      user: sanitizeUser(user),
    });
  });

  // ---------------- REFERRAL SYSTEM ----------------
  function applyReferralIfEligible(
    db: DatabaseState,
    invitee: StoredUser,
    rawCode: string
  ):
    | { applied: true; inviterUid: string; inviterName: string; referralCode: string }
    | { applied: false; reason: 'empty' | 'already_referred' | 'invalid_code' | 'self_referral' | 'circular' } {
    const normalized = String(rawCode || '').trim().toUpperCase().slice(0, 32);
    if (!normalized || normalized.length < 3) {
      return { applied: false, reason: 'empty' };
    }
    if (invitee.referredBy || db.referrals.some((r) => r.inviteeUid === invitee.id)) {
      return { applied: false, reason: 'already_referred' };
    }
    const inviter = db.users.find(
      (u) =>
        !u.isSeededLeader &&
        !u.disabled &&
        ((u.referralCode || generateReferralCode(u.id)).toUpperCase() === normalized ||
          u.username.toUpperCase() === normalized)
    );
    if (!inviter) {
      return { applied: false, reason: 'invalid_code' };
    }
    if (inviter.id === invitee.id || inviter.email.toLowerCase() === invitee.email.toLowerCase()) {
      return { applied: false, reason: 'self_referral' };
    }
    if (inviter.referredBy === invitee.id) {
      return { applied: false, reason: 'circular' };
    }

    const inviterCode = inviter.referralCode || generateReferralCode(inviter.id);
    inviter.referralCode = inviterCode;
    inviter.points += REFERRAL_INVITER_REWARD_PTS;
    inviter.xp += REFERRAL_INVITER_REWARD_XP;
    inviter.referralsCount = (inviter.referralsCount ?? 0) + 1;
    inviter.referralPointsEarned = (inviter.referralPointsEarned ?? 0) + REFERRAL_INVITER_REWARD_PTS;

    invitee.referredBy = inviter.id;
    invitee.points += REFERRAL_INVITEE_REWARD_PTS;
    invitee.xp += REFERRAL_INVITEE_REWARD_XP;

    const inviterName = inviter.displayName || inviter.username;
    const inviteeName = invitee.displayName || invitee.username;
    const now = new Date().toISOString();

    db.referrals.unshift({
      id: newId('ref'),
      inviterUid: inviter.id,
      inviterName,
      inviteeUid: invitee.id,
      inviteeName,
      inviterRewardPts: REFERRAL_INVITER_REWARD_PTS,
      inviteeRewardPts: REFERRAL_INVITEE_REWARD_PTS,
      createdAt: now,
    });
    db.notifications.unshift({
      id: newId('n'),
      uid: inviter.id,
      title: `Referral Bonus: +${REFERRAL_INVITER_REWARD_PTS} pts!`,
      body: `${inviteeName} joined using your invite link. You earned +${REFERRAL_INVITER_REWARD_PTS} pts and +${REFERRAL_INVITER_REWARD_XP} XP!`,
      createdAt: now,
      read: false,
    });
    db.notifications.unshift({
      id: newId('n'),
      uid: invitee.id,
      title: `Welcome Bonus: +${REFERRAL_INVITEE_REWARD_PTS} pts!`,
      body: `You joined with ${inviterName}'s invite code and earned +${REFERRAL_INVITEE_REWARD_PTS} pts and +${REFERRAL_INVITEE_REWARD_XP} XP!`,
      createdAt: now,
      read: false,
    });

    return {
      applied: true,
      inviterUid: inviter.id,
      inviterName,
      referralCode: inviterCode,
    };
  }

  app.get('/api/referrals/status', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (!user.referralCode) {
      user.referralCode = generateReferralCode(user.id);
      saveDb(db);
    }
    const referralCode = user.referralCode;
    const origin = getPublicOrigin(req);
    const shareUrl = `${origin}/?ref=${encodeURIComponent(referralCode)}`;
    const recentReferrals = db.referrals
      .filter((r) => r.inviterUid === user.id)
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        inviteeName: r.inviteeName,
        rewardPts: r.inviterRewardPts,
        createdAt: r.createdAt,
      }));
    const totalReferrals = Math.max(user.referralsCount ?? 0, db.referrals.filter((r) => r.inviterUid === user.id).length);
    const totalEarnedPts = Math.max(
      user.referralPointsEarned ?? 0,
      db.referrals
        .filter((r) => r.inviterUid === user.id)
        .reduce((sum, r) => sum + r.inviterRewardPts, 0)
    );
    const inviterDoc = user.referredBy ? db.users.find((u) => u.id === user.referredBy) : null;
    const accountAgeMs = Date.now() - new Date(user.createdAt).getTime();
    const canClaimCode = !user.referredBy && accountAgeMs <= 7 * 86400_000;

    res.json({
      referralCode,
      shareUrl,
      referralsCount: totalReferrals,
      referralPointsEarned: totalEarnedPts,
      inviterRewardPts: REFERRAL_INVITER_REWARD_PTS,
      inviterRewardXp: REFERRAL_INVITER_REWARD_XP,
      inviteeRewardPts: REFERRAL_INVITEE_REWARD_PTS,
      inviteeRewardXp: REFERRAL_INVITEE_REWARD_XP,
      referredByName: inviterDoc ? inviterDoc.displayName || inviterDoc.username : null,
      canClaimCode,
      recentReferrals,
      user: sanitizeUser(user),
    });
  });

  app.post('/api/referrals/claim', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: StoredUser }).authUser;
    const rawCode = String(req.body?.code || '').trim();
    if (!rawCode || rawCode.length < 3) {
      res.status(400).json({ error: 'Please enter a valid referral code.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === authUser.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await syncUserFromFirestoreIfPossible(user, req);
    if (user.referredBy) {
      res.status(409).json({ error: 'You have already claimed a referral reward.' });
      return;
    }
    const accountAgeMs = Date.now() - new Date(user.createdAt).getTime();
    if (accountAgeMs > 7 * 86400_000) {
      res.status(403).json({ error: 'Referral codes can only be claimed within 7 days of joining.' });
      return;
    }
    const result = applyReferralIfEligible(db, user, rawCode);
    if (!result.applied) {
      const msgMap: Record<string, { status: number; msg: string }> = {
        empty: { status: 400, msg: 'Please enter a valid referral code.' },
        already_referred: { status: 409, msg: 'You have already claimed a referral reward.' },
        invalid_code: { status: 404, msg: 'Referral code not found.' },
        self_referral: { status: 400, msg: 'You cannot use your own referral code.' },
        circular: { status: 400, msg: 'Cannot mutually refer the user who invited you.' },
      };
      const info = msgMap[result.reason] || { status: 400, msg: 'Could not apply referral code.' };
      res.status(info.status).json({ error: info.msg });
      return;
    }
    user.statsUpdatedAt = Date.now();
    saveDb(db);
    res.json({
      ok: true,
      inviterUid: result.inviterUid,
      inviterName: result.inviterName,
      referralCode: result.referralCode,
      ptsEarned: REFERRAL_INVITEE_REWARD_PTS,
      xpEarned: REFERRAL_INVITEE_REWARD_XP,
      user: sanitizeUser(user),
    });
  });

  return app;
}

async function startServer() {
  const app = buildApp();

  // ---------------- VITE / STATIC ----------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Steam Family server running on http://0.0.0.0:${PORT}`);
  });
}

const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isDirectServerRun =
  !process.env.VERCEL &&
  !process.env.AWS_LAMBDA_FUNCTION_NAME &&
  /(?:^|[\\/])server\.(?:ts|js|mjs)$/.test(entryFile);

if (isDirectServerRun) {
  startServer().catch((err) => {
    console.error('Failed to start Steam Family server:', err);
    process.exit(1);
  });
}
