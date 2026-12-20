import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  setPersistence,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  getDocFromServer,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { DropItem, Lang } from '../types/steamdrop';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

function createAppAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const existing = getAuth(app);
    void setPersistence(existing, browserLocalPersistence).catch(() =>
      setPersistence(existing, inMemoryPersistence).catch(() => {})
    );
    return existing;
  }
}

export const auth = createAppAuth();

export async function runAuthWithRecovery<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (
      code === 'auth/internal-error' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.includes('DB_TIMEOUT') ||
      msg.toLowerCase().includes('indexeddb')
    ) {
      await setPersistence(auth, browserSessionPersistence).catch(() =>
        setPersistence(auth, inMemoryPersistence).catch(() => {})
      );
      try {
        return await fn();
      } catch (retryErr) {
        const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr || '');
        const retryCode =
          typeof retryErr === 'object' && retryErr !== null && 'code' in retryErr
            ? String((retryErr as { code: unknown }).code)
            : '';
        if (
          retryCode === 'auth/internal-error' ||
          retryMsg.includes('DB_TIMEOUT') ||
          retryMsg.toLowerCase().includes('indexeddb')
        ) {
          await setPersistence(auth, inMemoryPersistence).catch(() => {});
          return await fn();
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface FirestoreUserProfile {
  uid: string;
  email: string;
  username: string;
  usernameLower: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  nameColor?: string;
  badge?: string;
  plan: 'free' | 'premium' | 'pro';
  planUntil?: string | null;
  role: 'user' | 'mod' | 'admin';
  xp: number;
  level: number;
  points: number;
  unlocksToday: number;
  uploadsCount?: number;
  totalLikes?: number;
  disabled: boolean;
}

export const USERNAME_REGEX = /^[A-Za-z0-9._-]{3,24}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().slice(0, 24);
}

export function isValidUsernameFormat(raw: string): boolean {
  return USERNAME_REGEX.test(raw.trim());
}

export async function resolveEmailForIdentifier(identifier: string): Promise<string | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  const usernameLower = trimmed.toLowerCase();
  if (!/^[a-z0-9._-]{3,24}$/.test(usernameLower)) {
    return null;
  }
  const path = `usernames/${usernameLower}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', usernameLower));
    if (!snap.exists()) return null;
    const data = snap.data() as { email?: unknown };
    return typeof data.email === 'string' && data.email.includes('@')
      ? data.email.toLowerCase()
      : null;
  } catch (error) {
    const raw = error instanceof Error ? error.message.toLowerCase() : '';
    if (raw.includes('offline') || raw.includes('unavailable')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function isUsernameTakenInFirestore(username: string): Promise<boolean> {
  const usernameLower = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,24}$/.test(usernameLower)) return false;
  const path = `usernames/${usernameLower}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', usernameLower));
    return snap.exists();
  } catch (error) {
    const raw = error instanceof Error ? error.message.toLowerCase() : '';
    if (raw.includes('offline') || raw.includes('unavailable')) {
      return false;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createFirebaseUserRecords(
  fbUser: FirebaseUser,
  rawUsername: string,
  extra?: {
    displayName?: string;
    avatarUrl?: string;
    bio?: string;
  }
): Promise<void> {
  const username = normalizeUsername(rawUsername);
  const usernameLower = username.toLowerCase();
  const email = (fbUser.email || '').trim().toLowerCase();
  if (!fbUser.uid || !email || !USERNAME_REGEX.test(username)) {
    throw new Error('Invalid account data for profile creation.');
  }

  const displayName = (extra?.displayName || '').trim().slice(0, 32);
  const avatarUrl = (extra?.avatarUrl || '').trim().slice(0, 700000);
  const bio = (extra?.bio || '').trim().slice(0, 240);

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', fbUser.uid), {
    uid: fbUser.uid,
    email,
    username,
    usernameLower,
    displayName,
    avatarUrl,
    bio,
    nameColor: '#E2E8F0',
    badge: '',
    plan: 'free',
    planUntil: null,
    role: 'user',
    xp: 1,
    level: 1,
    points: 0,
    unlocksToday: 0,
    disabled: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'publicProfiles', fbUser.uid), {
    uid: fbUser.uid,
    username,
    displayName,
    avatarUrl,
    bio,
    nameColor: '#E2E8F0',
    badge: '',
    xp: 1,
    level: 1,
    plan: 'free',
    role: 'user',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'usernames', usernameLower), {
    uid: fbUser.uid,
    email,
    username,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${fbUser.uid}`);
  }
}

export async function loadFirestoreUserProfile(uid: string): Promise<FirestoreUserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as FirestoreUserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncProfileFieldsToFirestore(
  uid: string,
  updates: {
    username?: string;
    previousUsername?: string;
    displayName?: string;
    avatarUrl?: string;
    bio?: string;
    nameColor?: string;
    badge?: string;
  }
): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) {
    return false;
  }
  const userPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  const publicPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };

  const batch = writeBatch(db);

  if (typeof updates.username === 'string' && USERNAME_REGEX.test(updates.username.trim())) {
    const clean = updates.username.trim();
    const nextLower = clean.toLowerCase();
    userPatch.username = clean;
    userPatch.usernameLower = nextLower;
    publicPatch.username = clean;

    const prevLower = updates.previousUsername?.trim().toLowerCase();
    if (prevLower && prevLower !== nextLower && fbUser.email) {
      batch.delete(doc(db, 'usernames', prevLower));
      batch.set(doc(db, 'usernames', nextLower), {
        uid,
        email: fbUser.email.trim().toLowerCase(),
        username: clean,
        createdAt: serverTimestamp(),
      });
    }
  }
  if (typeof updates.displayName === 'string') {
    const clean = updates.displayName.trim().slice(0, 32);
    userPatch.displayName = clean;
    publicPatch.displayName = clean;
  }
  if (typeof updates.avatarUrl === 'string') {
    const clean = updates.avatarUrl.trim().slice(0, 700000);
    userPatch.avatarUrl = clean;
    publicPatch.avatarUrl = clean;
  }
  if (typeof updates.bio === 'string') {
    const clean = updates.bio.trim().slice(0, 240);
    userPatch.bio = clean;
    publicPatch.bio = clean;
  }
  if (typeof updates.nameColor === 'string') {
    const clean = updates.nameColor.trim().slice(0, 32);
    userPatch.nameColor = clean;
    publicPatch.nameColor = clean;
  }
  if (typeof updates.badge === 'string') {
    const clean = updates.badge.trim().slice(0, 24);
    userPatch.badge = clean;
    publicPatch.badge = clean;
  }

  batch.update(doc(db, 'users', uid), userPatch);
  batch.update(doc(db, 'publicProfiles', uid), publicPatch);
  try {
    await batch.commit();
    return true;
  } catch (err) {
    console.warn('Firestore profile mirror warning:', err);
    return false;
  }
}

export async function ensureUserDocsExistInFirestore(
  fbUser: FirebaseUser,
  preferredUsername?: string
): Promise<boolean> {
  if (!fbUser?.uid || !fbUser.email) return false;
  try {
    const existing = await getDoc(doc(db, 'users', fbUser.uid)).catch(() => null);
    if (existing?.exists()) return true;
    const rawPref = (preferredUsername || fbUser.displayName || fbUser.email.split('@')[0] || 'player')
      .replace(/[^A-Za-z0-9._-]/g, '')
      .slice(0, 18);
    let candidate = rawPref.length >= 3 ? rawPref : `player_${fbUser.uid.slice(0, 4)}`;
    const taken = await isUsernameTakenInFirestore(candidate).catch(() => false);
    if (taken) {
      const suffix = fbUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toLowerCase() || 'sd01';
      candidate = `${candidate.slice(0, 19)}_${suffix}`;
    }
    await createFirebaseUserRecords(fbUser, candidate, {
      displayName: (fbUser.displayName || '').trim().slice(0, 32),
      avatarUrl: (fbUser.photoURL || '').trim().slice(0, 700000),
    });
    return true;
  } catch (err) {
    console.warn('ensureUserDocsExistInFirestore warning:', err);
    return false;
  }
}

export async function ensureGoogleUserRecords(fbUser: FirebaseUser): Promise<void> {
  const existing = await loadFirestoreUserProfile(fbUser.uid);
  if (existing) return;

  const emailPrefix = (fbUser.email || 'user')
    .split('@')[0]
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 18);
  const rawBase = (fbUser.displayName || '')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 18);
  let candidate = rawBase.length >= 3 ? rawBase : emailPrefix.length >= 3 ? emailPrefix : 'player';

  const taken = await isUsernameTakenInFirestore(candidate).catch(() => false);
  if (taken) {
    const suffix = fbUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toLowerCase() || 'sd01';
    candidate = `${candidate.slice(0, 19)}_${suffix}`;
  }

  await createFirebaseUserRecords(fbUser, candidate, {
    displayName: (fbUser.displayName || '').trim().slice(0, 32),
    avatarUrl: (fbUser.photoURL || '').trim().slice(0, 700000),
  });
}

export function mapFirebaseAuthError(error: unknown, lang: Lang): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  const ar = lang === 'ar';

  let rawMessage = error instanceof Error ? error.message : String(error || '');
  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        rawMessage = parsed.error;
      }
    } catch {
      // Keep original message if not valid JSON
    }
  }
  const lower = rawMessage.toLowerCase();

  switch (code) {
    case 'auth/email-already-in-use':
      return ar
        ? 'هذا البريد الإلكتروني مسجل مسبقاً. جرّب تسجيل الدخول.'
        : 'An account with this email already exists. Try signing in.';
    case 'auth/invalid-email':
      return ar ? 'البريد الإلكتروني غير صالح.' : 'Please enter a valid email address.';
    case 'auth/weak-password':
      return ar
        ? 'كلمة المرور ضعيفة جداً (يجب أن تكون 6 أحرف على الأقل).'
        : 'Password must be at least 6 characters.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return ar
        ? 'بيانات الدخول غير صحيحة. تأكد من البريد أو اسم المستخدم وكلمة المرور.'
        : 'Invalid credentials. Please check your email/username and password.';
    case 'auth/too-many-requests':
      return ar
        ? 'محاولات كثيرة جداً. انتظر قليلاً ثم حاول مرة أخرى.'
        : 'Too many attempts. Please wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return ar
        ? 'تسجيل الدخول بالبريد الإلكتروني غير مفعّل بعد في Firebase Console (Authentication → Sign-in method → Email/Password).'
        : 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      const hostNote = host ? ` (${host})` : '';
      return ar
        ? `النطاق${hostNote} غير مضاف في Authorized domains داخل Firebase Console (المشروع: ${firebaseConfig.projectId}). أضفه بدون https:// ثم حدّث الصفحة، أو استخدم تسجيل الدخول بالبريد الإلكتروني وكلمة المرور.`
        : `Domain${hostNote} is not in Firebase Authorized domains (project: ${firebaseConfig.projectId}). Add it without https:// and reload, or sign in with Email & Password.`;
    }
    case 'auth/popup-closed-by-user':
      return ar ? 'تم إغلاق نافذة تسجيل الدخول بـ Google قبل الإكمال.' : 'Google sign-in popup was closed before completing.';
    case 'auth/cancelled-popup-request':
      return ar
        ? 'تم إلغاء نافذة تسجيل الدخول السابقة. حاول مجدداً.'
        : 'Previous sign-in popup was cancelled. Please try again.';
    case 'auth/popup-blocked':
      return ar
        ? 'المتصفح منع نافذة Google المنبثقة. اسمح بالنوافذ المنبثقة أو استخدم البريد الإلكتروني.'
        : 'Popup was blocked by your browser. Allow popups or use email sign-in.';
    case 'auth/operation-not-supported-in-this-environment':
      return ar
        ? 'المتصفح أو الإطار الحالي يمنع هذه الطريقة. جرّب تسجيل الدخول بالبريد الإلكتروني وكلمة المرور.'
        : 'This browser environment blocks popup storage. Please sign in using Email & Password.';
    case 'auth/network-request-failed':
      return ar
        ? 'تعذر الاتصال بالشبكة. تأكد من الإنترنت وحاول مجدداً.'
        : 'Network error. Please check your connection and try again.';
    case 'auth/internal-error':
      return ar
        ? 'حدث تعثّر مؤقت في تخزين المتصفح. حدّث الصفحة أو أعد المحاولة الآن.'
        : 'Temporary browser storage timeout occurred. Please retry or refresh the page.';
    default:
      if (lower.includes('db_timeout') || lower.includes('indexeddb')) {
        return ar
          ? 'انتهت مهلة تخزين المتصفح. أعد المحاولة الآن أو حدّث الصفحة.'
          : 'Browser storage timed out. Please try again or refresh the page.';
      }
      if (lower.includes('offline') || lower.includes('unavailable')) {
        return ar
          ? 'تعذر الوصول إلى الخدمة مؤقتاً. تحقّق من الاتصال بالإنترنت وحاول مرة أخرى.'
          : 'Service is temporarily unreachable. Check your connection and try again.';
      }
      if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
        return ar
          ? 'لا توجد صلاحية لإتمام العملية. تأكد من تأكيد بريدك الإلكتروني.'
          : 'Permission denied. Please make sure your email is verified and try again.';
      }
      return rawMessage || (ar ? 'فشل تسجيل الدخول.' : 'Authentication failed.');
  }
}

export const OWNER_EMAIL = 'omar56417943@gmail.com';
export const CO_OWNER_EMAIL = 'mouhebmouheb121@gmail.com';
export const ADMIN_EMAILS = [OWNER_EMAIL, CO_OWNER_EMAIL];

export function isOwnerEmail(email?: string | null): boolean {
  if (typeof email !== 'string') return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export interface CloudAppConfig {
  dailyFreeUnlockLimit: number;
  autoDisableReportThreshold: number;
  telegramHandle: string;
  telegramUrl?: string;
  announcement?: string;
  announcementImageUrl?: string;
  maintenanceMode?: boolean;
}

export interface CloudStoreProduct {
  id: string;
  title: string;
  category?: string;
  pricePoints: number;
  inStock: boolean;
  stockCount: number;
  rating?: number;
  gradient?: string;
  tag?: string;
  description?: string;
  imageUrl?: string;
}

export interface CloudGiveaway {
  id: string;
  title: string;
  description?: string;
  prize: string;
  status: 'active' | 'ended';
  maxEntries: number;
  endsAt?: string;
  taskLabel?: string;
  taskUrl?: string;
  winner?: string | null;
  imageUrl?: string;
}

const VALID_DOC_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export async function saveConfigToFirestore(cfg: CloudAppConfig): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  const payload: Record<string, unknown> = {
    dailyFreeUnlockLimit: Math.max(1, Math.min(1000, Math.floor(Number(cfg.dailyFreeUnlockLimit) || 5))),
    autoDisableReportThreshold: Math.max(1, Math.min(100, Math.floor(Number(cfg.autoDisableReportThreshold) || 3))),
    telegramHandle: String(cfg.telegramHandle || '@omarr_rr1').trim().slice(0, 64) || '@omarr_rr1',
    telegramUrl: String(cfg.telegramUrl || 'https://t.me/omarr_rr1').trim().slice(0, 200),
    announcement: String(cfg.announcement || '').trim().slice(0, 300),
    announcementImageUrl: String(cfg.announcementImageUrl || '').trim().slice(0, 700000),
    maintenanceMode: Boolean(cfg.maintenanceMode),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'config', 'app'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/app');
  }
}

export async function loadConfigFromFirestore(): Promise<CloudAppConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'app'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      dailyFreeUnlockLimit: Number(d.dailyFreeUnlockLimit) || 5,
      autoDisableReportThreshold: Number(d.autoDisableReportThreshold) || 3,
      telegramHandle: typeof d.telegramHandle === 'string' ? d.telegramHandle : '@omarr_rr1',
      telegramUrl: typeof d.telegramUrl === 'string' ? d.telegramUrl : 'https://t.me/omarr_rr1',
      announcement: typeof d.announcement === 'string' ? d.announcement : '',
      announcementImageUrl: typeof d.announcementImageUrl === 'string' ? d.announcementImageUrl : '',
      maintenanceMode: Boolean(d.maintenanceMode),
    };
  } catch {
    return null;
  }
}

function buildFirestoreDropPayload(
  drop: DropItem,
  publisherId: string,
  createdAtVal: unknown
): Record<string, unknown> {
  const games = Array.isArray(drop.games)
    ? drop.games.map((g) => String(g).trim().slice(0, 80)).filter(Boolean).slice(0, 40)
    : [];

  let title = String(drop.title || 'Steam Drop').trim().slice(0, 100);
  if (title.length < 3) title = 'Steam Drop';
  let description = String(drop.description || 'Steam account listing').trim().slice(0, 2000);
  if (description.length < 5) description = 'Steam account listing';

  return {
    title,
    description,
    games,
    gamesCount: Math.max(0, Math.min(100, games.length || Number(drop.gamesCount) || 0)),
    pointsCost: Math.max(0, Math.min(5000, Math.floor(Number(drop.pointsCost) || 0))),
    unlockRequirement:
      drop.unlockRequirement === 'like' ||
      drop.unlockRequirement === 'comment' ||
      drop.unlockRequirement === 'vip'
        ? drop.unlockRequirement
        : 'login',
    access: drop.access === 'vip' ? 'vip' : 'free',
    status: drop.status === 'disabled' ? 'disabled' : 'active',
    pinned: Boolean(drop.pinned),
    publisherId,
    publisherName: String(drop.publisherName || '').trim().slice(0, 32),
    instructions: String(drop.instructions || '').trim().slice(0, 600),
    steamVerified: Boolean(drop.steamVerified),
    steamPersonaName: String(drop.steamPersonaName || '').trim().slice(0, 64),
    steamProfileUrl: String(drop.steamProfileUrl || '').trim().slice(0, 300),
    steamAvatarUrl: String(drop.steamAvatarUrl || '').trim().slice(0, 500),
    createdAt: createdAtVal,
    updatedAt: serverTimestamp(),
  };
}

// Mirrors ONLY public safe metadata of a drop to Firestore (never Steam passwords).
export async function saveDropToFirestore(drop: DropItem, isUpdate = false): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;
  if (!VALID_DOC_ID.test(drop.id)) return;
  const isAdminUser = isOwnerEmail(fbUser.email);
  if (isUpdate && !isAdminUser) return;

  const fallbackPub = VALID_DOC_ID.test(drop.publisherId) ? drop.publisherId : fbUser.uid;
  const ref = doc(db, 'drops', drop.id);

  try {
    const existingSnap = await getDoc(ref).catch(() => null);
    const createdAtVal = existingSnap?.exists()
      ? existingSnap.data()?.createdAt || serverTimestamp()
      : serverTimestamp();
    const resolvedPub =
      isUpdate && existingSnap?.exists()
        ? existingSnap.data()?.publisherId || fallbackPub
        : isAdminUser && VALID_DOC_ID.test(drop.publisherId)
        ? drop.publisherId
        : fbUser.uid;

    await setDoc(ref, buildFirestoreDropPayload(drop, resolvedPub, createdAtVal));
  } catch (error) {
    console.warn('Firestore drop mirror warning:', error);
  }
}

export async function deleteDropFromFirestore(dropId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(dropId)) return;
  await Promise.allSettled([
    deleteDoc(doc(db, 'drops', dropId)),
    deleteDoc(doc(db, 'dropSecrets', dropId)),
  ]);
}

export async function saveProductToFirestore(product: CloudStoreProduct): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(product.id)) return;
  const payload: Record<string, unknown> = {
    title: String(product.title || '').trim().slice(0, 100),
    category: String(product.category || 'Item').trim().slice(0, 60),
    pricePoints: Math.max(0, Math.min(1_000_000, Math.floor(Number(product.pricePoints) || 0))),
    inStock: Boolean(product.inStock),
    stockCount: Math.max(0, Math.min(1_000_000, Math.floor(Number(product.stockCount) || 0))),
    rating: Math.max(0, Math.min(5, Number(product.rating) || 5)),
    gradient: String(product.gradient || 'from-teal-500/40 via-slate-800 to-indigo-900').slice(0, 120),
    tag: String(product.tag || 'ITEM').trim().slice(0, 16),
    description: String(product.description || '').trim().slice(0, 500),
    imageUrl: String(product.imageUrl || '').trim().slice(0, 700000),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'products', product.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(productId)) return;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function saveGiveawayToFirestore(gw: CloudGiveaway): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(gw.id)) return;
  const payload: Record<string, unknown> = {
    title: String(gw.title || '').trim().slice(0, 120),
    description: String(gw.description || '').trim().slice(0, 800),
    prize: String(gw.prize || '').trim().slice(0, 80),
    status: gw.status === 'ended' ? 'ended' : 'active',
    maxEntries: Math.max(1, Math.min(1_000_000, Math.floor(Number(gw.maxEntries) || 500))),
    endsAt: String(gw.endsAt || '').trim().slice(0, 60),
    taskLabel: String(gw.taskLabel || '').trim().slice(0, 180),
    taskUrl: String(gw.taskUrl || 'https://t.me/omarr_rr1').trim().slice(0, 300),
    winner: typeof gw.winner === 'string' && gw.winner.trim() ? gw.winner.trim().slice(0, 60) : null,
    imageUrl: String(gw.imageUrl || '').trim().slice(0, 700000),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'giveaways', gw.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `giveaways/${gw.id}`);
  }
}

export async function deleteGiveawayFromFirestore(gwId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(gwId)) return;
  try {
    await deleteDoc(doc(db, 'giveaways', gwId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `giveaways/${gwId}`);
  }
}

export interface CloudPublicProfile {
  uid: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  nameColor?: string;
  badge?: string;
  xp: number;
  level: number;
  points?: number;
  uploadsCount?: number;
  totalLikes?: number;
  plan: 'free' | 'premium' | 'pro';
  role: 'user' | 'mod' | 'admin';
  createdAt?: string;
}

const PLAN_RANK: Record<'free' | 'premium' | 'pro', number> = {
  free: 0,
  premium: 1,
  pro: 2,
};

function mapDocToPublicProfile(uid: string, data: Record<string, unknown>): CloudPublicProfile {
  const rawXp = Math.max(1, Math.floor(Number(data.xp) || 1));
  const rawLevel = Math.max(1, Math.floor(Number(data.level) || 1));
  const levelFromRawXp = Math.max(1, Math.floor(rawXp / 100) + 1);
  const level = Math.max(rawLevel, levelFromRawXp);
  const xp = Math.max(rawXp, level > 1 ? (level - 1) * 100 : 1);
  return {
    uid: typeof data.uid === 'string' ? data.uid : uid,
    username: typeof data.username === 'string' ? data.username : 'Member',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
    bio: typeof data.bio === 'string' ? data.bio : '',
    nameColor: typeof data.nameColor === 'string' ? data.nameColor : '#E2E8F0',
    badge: typeof data.badge === 'string' ? data.badge : '',
    xp,
    level,
    points: typeof data.points === 'number' && Number.isFinite(data.points) ? Math.max(0, Math.floor(data.points)) : 0,
    uploadsCount:
      typeof data.uploadsCount === 'number' && Number.isFinite(data.uploadsCount)
        ? Math.max(0, Math.floor(data.uploadsCount))
        : undefined,
    totalLikes:
      typeof data.totalLikes === 'number' && Number.isFinite(data.totalLikes)
        ? Math.max(0, Math.floor(data.totalLikes))
        : undefined,
    plan: data.plan === 'pro' ? 'pro' : data.plan === 'premium' ? 'premium' : 'free',
    role: data.role === 'admin' ? 'admin' : data.role === 'mod' ? 'mod' : 'user',
    createdAt: toIsoString(data.createdAt),
  };
}

export async function loadPublicProfileById(uid: string): Promise<CloudPublicProfile | null> {
  if (!auth.currentUser || !VALID_DOC_ID.test(uid)) return null;
  try {
    const snap = await getDoc(doc(db, 'publicProfiles', uid));
    if (!snap.exists()) return null;
    return mapDocToPublicProfile(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    console.error(`Failed to load publicProfiles/${uid}:`, error);
    return null;
  }
}

export async function syncUserStatsToFirestore(
  uid: string,
  stats: {
    xp?: number;
    level?: number;
    points?: number;
    uploadsCount?: number;
    totalLikes?: number;
    plan?: 'free' | 'premium' | 'pro';
    planUntil?: string | null;
    disabled?: boolean;
  },
  options?: {
    onlyIfHigher?: boolean;
  }
): Promise<{ userUpdated: boolean; publicUpdated: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser || !VALID_DOC_ID.test(uid)) return { userUpdated: false, publicUpdated: false };
  const isSelf = fbUser.uid === uid;
  const isAdmin = isOwnerEmail(fbUser.email);
  if (!isSelf && !isAdmin) return { userUpdated: false, publicUpdated: false };

  const onlyIfHigher = Boolean(options?.onlyIfHigher);
  const userRef = doc(db, 'users', uid);
  const pubRef = doc(db, 'publicProfiles', uid);

  let existingUser: Record<string, unknown> | null = null;
  let existingPub: Record<string, unknown> | null = null;

  if (onlyIfHigher) {
    const [uSnap, pSnap] = await Promise.all([
      getDoc(userRef).catch(() => null),
      getDoc(pubRef).catch(() => null),
    ]);
    if (uSnap?.exists()) existingUser = uSnap.data() as Record<string, unknown>;
    if (pSnap?.exists()) existingPub = pSnap.data() as Record<string, unknown>;
  }

  const patchUser: Record<string, unknown> = {};
  const patchPublic: Record<string, unknown> = {};
  let hasUserField = false;
  let hasPublicField = false;

  const maybeSetNum = (
    key: 'xp' | 'level' | 'points' | 'uploadsCount' | 'totalLikes',
    rawVal: number | undefined,
    minVal: number,
    maxVal: number
  ) => {
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal < minVal) return;
    const safe = Math.min(maxVal, Math.floor(rawVal));
    if (!onlyIfHigher || safe > (Number(existingUser?.[key]) || 0)) {
      patchUser[key] = safe;
      hasUserField = true;
    }
    if (!onlyIfHigher || safe > (Number(existingPub?.[key]) || 0)) {
      patchPublic[key] = safe;
      hasPublicField = true;
    }
  };

  maybeSetNum('xp', stats.xp, 0, 100_000_000);
  maybeSetNum('level', stats.level, 1, 100_000);
  maybeSetNum('points', stats.points, 0, 100_000_000);
  maybeSetNum('uploadsCount', stats.uploadsCount, 0, 1_000_000);
  maybeSetNum('totalLikes', stats.totalLikes, 0, 1_000_000);

  // Only admins are permitted by firestore.rules to mutate plan/planUntil/disabled.
  if (isAdmin) {
    if (stats.plan === 'free' || stats.plan === 'premium' || stats.plan === 'pro') {
      const existingPlanRaw = existingUser?.plan;
      const existingPlan: 'free' | 'premium' | 'pro' =
        existingPlanRaw === 'pro' ? 'pro' : existingPlanRaw === 'premium' ? 'premium' : 'free';
      if (!onlyIfHigher || PLAN_RANK[stats.plan] > PLAN_RANK[existingPlan]) {
        patchUser.plan = stats.plan;
        hasUserField = true;
      }
      const existingPubPlanRaw = existingPub?.plan;
      const existingPubPlan: 'free' | 'premium' | 'pro' =
        existingPubPlanRaw === 'pro' ? 'pro' : existingPubPlanRaw === 'premium' ? 'premium' : 'free';
      if (!onlyIfHigher || PLAN_RANK[stats.plan] > PLAN_RANK[existingPubPlan]) {
        patchPublic.plan = stats.plan;
        hasPublicField = true;
      }
    }
    if (!onlyIfHigher && stats.planUntil !== undefined) {
      patchUser.planUntil = typeof stats.planUntil === 'string' ? stats.planUntil.slice(0, 64) : null;
      hasUserField = true;
    }
    if (!onlyIfHigher && typeof stats.disabled === 'boolean') {
      patchUser.disabled = stats.disabled;
      hasUserField = true;
    }
  }

  let userUpdated = false;
  let publicUpdated = false;

  if (hasUserField) {
    patchUser.updatedAt = serverTimestamp();
    try {
      await updateDoc(userRef, patchUser);
      userUpdated = true;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (code === 'not-found' && isSelf && fbUser.emailVerified) {
        const created = await ensureUserDocsExistInFirestore(fbUser).catch(() => false);
        if (created) {
          try {
            await updateDoc(userRef, patchUser);
            userUpdated = true;
          } catch (retryErr) {
            console.error(`Firestore update retry failed for users/${uid}:`, retryErr);
          }
        }
      } else {
        console.error(`Firestore update failed for users/${uid}:`, error);
      }
    }
  }

  if (hasPublicField) {
    patchPublic.updatedAt = serverTimestamp();
    try {
      await updateDoc(pubRef, patchPublic);
      publicUpdated = true;
    } catch (error) {
      console.error(`Firestore update failed for publicProfiles/${uid}:`, error);
    }
  }

  return { userUpdated, publicUpdated };
}

function toIsoString(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      // fall through
    }
  }
  return new Date().toISOString();
}

function mapDocToDropItem(
  id: string,
  d: Record<string, unknown>,
  profiles: Record<string, CloudPublicProfile>
): DropItem {
  const publisherId = typeof d.publisherId === 'string' ? d.publisherId : '';
  const pub = profiles[publisherId];
  const games = Array.isArray(d.games) ? d.games.map((g) => String(g)) : [];
  const createdAt = toIsoString(d.createdAt);
  const access = d.access === 'vip' ? 'vip' : 'free';
  return {
    id,
    title: typeof d.title === 'string' ? d.title : 'Steam Drop',
    description: typeof d.description === 'string' ? d.description : '',
    games,
    gamesCount: Number(d.gamesCount) || games.length,
    pointsCost: Number(d.pointsCost) || 0,
    unlockRequirement:
      d.unlockRequirement === 'like' ||
      d.unlockRequirement === 'comment' ||
      d.unlockRequirement === 'vip'
        ? d.unlockRequirement
        : 'login',
    access,
    status: d.status === 'disabled' ? 'disabled' : 'active',
    pinned: Boolean(d.pinned),
    publisherId,
    publisherName: pub?.username || (typeof d.publisherName === 'string' && d.publisherName) || 'Member',
    publisherDisplayName: pub?.displayName || '',
    publisherAvatarUrl: pub?.avatarUrl || '',
    publisherLevel: pub?.level || 1,
    publisherRole: pub?.role || 'user',
    publisherColor: pub?.nameColor || '#E2E8F0',
    publisherBadge: pub?.badge || '',
    publisherJoinedAt: pub?.createdAt || createdAt,
    publisherUploadsCount: pub?.uploadsCount,
    publisherTotalLikes: pub?.totalLikes,
    views: 0,
    likesCount: 0,
    likedByMe: false,
    commentsCount: 0,
    salesCount: 0,
    reportsCount: 0,
    unlockedByMe: false,
    steamVerified: Boolean(d.steamVerified),
    steamId64: typeof d.steamId64 === 'string' ? d.steamId64 : '',
    steamPersonaName: typeof d.steamPersonaName === 'string' ? d.steamPersonaName : '',
    steamProfileUrl: typeof d.steamProfileUrl === 'string' ? d.steamProfileUrl : '',
    steamAvatarUrl: typeof d.steamAvatarUrl === 'string' ? d.steamAvatarUrl : '',
    steamPrivacy: Boolean(d.steamVerified) ? 'public' : 'login-only',
    vacBanned: false,
    instructions: typeof d.instructions === 'string' ? d.instructions : '',
    credentialsAvailable: true,
    createdAt,
  };
}

export async function saveDropSecretToFirestore(
  dropId: string,
  publisherId: string,
  secret: { steamUsername: string; steamPassword: string; instructions?: string }
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;
  if (!VALID_DOC_ID.test(dropId)) return;
  const isAdminUser = isOwnerEmail(fbUser.email);
  const safePublisherId = isAdminUser && VALID_DOC_ID.test(publisherId) ? publisherId : fbUser.uid;
  const steamUsername = String(secret.steamUsername || '').trim().slice(0, 200);
  const steamPassword = String(secret.steamPassword || '').slice(0, 500);
  if (!steamUsername || !steamPassword) return;
  const instructions = String(secret.instructions || '').trim().slice(0, 600);

  const ref = doc(db, 'dropSecrets', dropId);
  try {
    const existingSnap = await getDoc(ref).catch(() => null);
    if (existingSnap?.exists()) {
      await updateDoc(ref, {
        steamUsername,
        steamPassword,
        instructions,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        dropId,
        publisherId: safePublisherId,
        steamUsername,
        steamPassword,
        instructions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn('Firestore dropSecret write warning:', error);
    throw error;
  }
}

export async function saveDropWithSecretToFirestore(
  drop: DropItem,
  secret?: { steamUsername: string; steamPassword: string; instructions?: string },
  isUpdate = false
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Verified Firebase sign-in is required to persist listings to cloud.');
  }
  if (!VALID_DOC_ID.test(drop.id)) {
    throw new Error('Invalid listing ID.');
  }
  const isAdminUser = isOwnerEmail(fbUser.email);
  const safePublisherId = isAdminUser && VALID_DOC_ID.test(drop.publisherId) ? drop.publisherId : fbUser.uid;
  const steamUsername = String(secret?.steamUsername || '').trim().slice(0, 200);
  const steamPassword = String(secret?.steamPassword || '').slice(0, 500);
  const instructions = String(secret?.instructions ?? drop.instructions ?? '').trim().slice(0, 600);

  if (!isUpdate && steamUsername && steamPassword) {
    const batch = writeBatch(db);
    const now = serverTimestamp();
    batch.set(doc(db, 'drops', drop.id), buildFirestoreDropPayload(drop, safePublisherId, now));
    batch.set(doc(db, 'dropSecrets', drop.id), {
      dropId: drop.id,
      publisherId: safePublisherId,
      steamUsername,
      steamPassword,
      instructions,
      createdAt: now,
      updatedAt: now,
    });
    await batch.commit();
    return;
  }

  await saveDropToFirestore(drop, isUpdate);
  if (steamUsername && steamPassword) {
    await saveDropSecretToFirestore(drop.id, safePublisherId, {
      steamUsername,
      steamPassword,
      instructions,
    });
  }
}

export async function recordUnlockReceiptInFirestore(drop: DropItem): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_DOC_ID.test(drop.id)) return;
  try {
    const unlockRef = doc(db, 'users', fbUser.uid, 'unlocks', drop.id);
    const existing = await getDoc(unlockRef).catch(() => null);
    if (existing?.exists()) return;
    await setDoc(unlockRef, {
      uid: fbUser.uid,
      dropId: drop.id,
      pointsPaid: Math.max(0, Math.floor(Number(drop.pointsCost) || 0)),
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-fatal mirror
  }
}

export async function unlockDropInFirestore(
  drop: DropItem
): Promise<{
  accountUsername: string;
  accountPassword: string;
  instructions: string;
  pointsDeducted: number;
} | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_DOC_ID.test(drop.id)) return null;

  const uid = fbUser.uid;
  const isAdminUser = isOwnerEmail(fbUser.email);
  const isPublisher = drop.publisherId === uid;
  const pointsCost = Math.max(0, Math.floor(Number(drop.pointsCost) || 0));
  let pointsDeducted = 0;

  const unlockRef = doc(db, 'users', uid, 'unlocks', drop.id);
  const existingUnlock = await getDoc(unlockRef).catch(() => null);

  if (!existingUnlock?.exists() && !isAdminUser && !isPublisher) {
    const batch = writeBatch(db);
    if (pointsCost > 0) {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        throw new Error('User cloud profile not found.');
      }
      const currentCloudPoints = Number(userSnap.data()?.points) || 0;
      if (currentCloudPoints < pointsCost) {
        throw new Error(`Not enough points (${pointsCost} pts required).`);
      }
      batch.update(userRef, {
        points: currentCloudPoints - pointsCost,
        updatedAt: serverTimestamp(),
      });
      pointsDeducted = pointsCost;
    }
    batch.set(unlockRef, {
      uid,
      dropId: drop.id,
      pointsPaid: pointsCost,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  }

  const secretSnap = await getDoc(doc(db, 'dropSecrets', drop.id));
  if (!secretSnap.exists()) return null;
  const d = secretSnap.data() as Record<string, unknown>;
  const accountUsername = typeof d.steamUsername === 'string' ? d.steamUsername : '';
  const accountPassword = typeof d.steamPassword === 'string' ? d.steamPassword : '';
  if (!accountUsername || !accountPassword) return null;

  return {
    accountUsername,
    accountPassword,
    instructions: typeof d.instructions === 'string' ? d.instructions : drop.instructions || '',
    pointsDeducted,
  };
}

export async function toggleLikeInFirestore(dropId: string, liked: boolean): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_DOC_ID.test(dropId)) return;
  try {
    const ref = doc(db, 'likes', dropId, 'users', fbUser.uid);
    if (liked) {
      await setDoc(ref, { uid: fbUser.uid, createdAt: serverTimestamp() });
    } else {
      await deleteDoc(ref);
    }
  } catch {
    // non-fatal mirror
  }
}

export async function loadLikesFromFirestore(dropId: string): Promise<{ count: number; likedByMe: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser || !VALID_DOC_ID.test(dropId)) return { count: 0, likedByMe: false };
  try {
    const snap = await getDocs(query(collection(db, 'likes', dropId, 'users'), limit(500)));
    return {
      count: snap.size,
      likedByMe: snap.docs.some((d) => d.id === fbUser.uid),
    };
  } catch {
    return { count: 0, likedByMe: false };
  }
}

export async function saveCommentToFirestore(
  dropId: string,
  commentId: string,
  text: string,
  username: string,
  uidOverride?: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_DOC_ID.test(dropId) || !VALID_DOC_ID.test(commentId)) return;
  const uid = uidOverride && VALID_DOC_ID.test(uidOverride) && isOwnerEmail(fbUser.email) ? uidOverride : fbUser.uid;
  try {
    await setDoc(doc(db, 'comments', dropId, 'items', commentId), {
      uid,
      dropId,
      username: String(username || 'Member').trim().slice(0, 32) || 'Member',
      text: String(text || '').trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-fatal mirror
  }
}

export async function loadCommentsFromFirestore(dropId: string) {
  if (!auth.currentUser || !VALID_DOC_ID.test(dropId)) return [];
  try {
    const [profiles, snap] = await Promise.all([
      loadPublicProfilesFromFirestore(),
      getDocs(query(collection(db, 'comments', dropId, 'items'), limit(150))),
    ]);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const uid = typeof data.uid === 'string' ? data.uid : '';
        const author = profiles[uid];
        return {
          id: d.id,
          dropId,
          uid,
          username: author?.username || (typeof data.username === 'string' ? data.username : 'Member'),
          displayName: author?.displayName || '',
          avatarUrl: author?.avatarUrl || '',
          level: author?.level || 1,
          role: author?.role || ('user' as const),
          nameColor: author?.nameColor || '#E2E8F0',
          badge: author?.badge || '',
          text: typeof data.text === 'string' ? data.text : '',
          parentId: null,
          likesCount: 0,
          likedByMe: false,
          createdAt: toIsoString(data.createdAt),
        };
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export interface FullBackupDrop extends Partial<DropItem> {
  id: string;
  title: string;
  description?: string;
  games?: string[];
  steamUsername?: string;
  steamPassword?: string;
  instructions?: string;
  publisherId?: string;
  publisherName?: string;
}

export interface FullBackupUser {
  id: string;
  email: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  bio?: string;
  nameColor?: string;
  badge?: string;
  plan?: 'free' | 'premium' | 'pro';
  planUntil?: string | null;
  role?: 'user' | 'mod' | 'admin';
  xp?: number;
  level?: number;
  points?: number;
  unlocksToday?: number;
  disabled?: boolean;
}

export interface FullBackupComment {
  id: string;
  dropId: string;
  uid: string;
  username: string;
  text: string;
}

export interface FullBackupPayload {
  exportedAt?: string;
  config?: CloudAppConfig;
  products?: CloudStoreProduct[];
  giveaways?: CloudGiveaway[];
  users?: FullBackupUser[];
  drops?: FullBackupDrop[];
  comments?: FullBackupComment[];
}

export async function restoreFullBackupToFirestore(backup: FullBackupPayload): Promise<{
  dropsSaved: number;
  secretsSaved: number;
  commentsSaved: number;
  usersSaved: number;
}> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) {
    throw new Error('Owner authentication required.');
  }

  let dropsSaved = 0;
  let secretsSaved = 0;
  let commentsSaved = 0;
  let usersSaved = 0;

  if (backup.config) {
    await saveConfigToFirestore(backup.config).catch(() => {});
  }
  if (Array.isArray(backup.products)) {
    await Promise.allSettled(backup.products.map((p) => saveProductToFirestore(p)));
  }
  if (Array.isArray(backup.giveaways)) {
    await Promise.allSettled(backup.giveaways.map((g) => saveGiveawayToFirestore(g)));
  }

  if (Array.isArray(backup.users)) {
    for (const u of backup.users) {
      if (!u || !VALID_DOC_ID.test(u.id)) continue;
      const username = normalizeUsername(u.username || 'player');
      const usernameLower = username.toLowerCase();
      if (!USERNAME_REGEX.test(username) || !u.email || u.email.endsWith('@public.steamdrop.local')) continue;
      try {
        const userRef = doc(db, 'users', u.id);
        const pubRef = doc(db, 'publicProfiles', u.id);
        const [existingUser, existingPub] = await Promise.all([
          getDoc(userRef).catch(() => null),
          getDoc(pubRef).catch(() => null),
        ]);
        const eu = existingUser?.exists() ? (existingUser.data() as Record<string, unknown>) : null;
        const ep = existingPub?.exists() ? (existingPub.data() as Record<string, unknown>) : null;
        const createdAtVal = eu?.createdAt || ep?.createdAt || serverTimestamp();

        const incomingXp = Math.max(1, Math.floor(Number(u.xp) || 1));
        const incomingLevel = Math.max(1, Math.floor(Number(u.level) || Math.floor(incomingXp / 100) + 1));
        const level = Math.max(
          incomingLevel,
          Math.floor(Number(eu?.level) || 1),
          Math.floor(Number(ep?.level) || 1)
        );
        const xp = Math.max(
          incomingXp,
          Math.floor(Number(eu?.xp) || 1),
          Math.floor(Number(ep?.xp) || 1),
          level > 1 ? (level - 1) * 100 : 1
        );
        const points = Math.max(
          0,
          Math.floor(Number(u.points) || 0),
          Math.floor(Number(eu?.points) || 0),
          Math.floor(Number(ep?.points) || 0)
        );
        const uploadsCount = Math.max(
          0,
          Math.floor(Number(eu?.uploadsCount) || 0),
          Math.floor(Number(ep?.uploadsCount) || 0)
        );
        const totalLikes = Math.max(
          0,
          Math.floor(Number(eu?.totalLikes) || 0),
          Math.floor(Number(ep?.totalLikes) || 0)
        );

        const incomingPlan: 'free' | 'premium' | 'pro' =
          u.plan === 'pro' ? 'pro' : u.plan === 'premium' ? 'premium' : 'free';
        const existingPlanRaw = eu?.plan || ep?.plan;
        const existingPlan: 'free' | 'premium' | 'pro' =
          existingPlanRaw === 'pro' ? 'pro' : existingPlanRaw === 'premium' ? 'premium' : 'free';
        const plan = PLAN_RANK[incomingPlan] >= PLAN_RANK[existingPlan] ? incomingPlan : existingPlan;
        const planUntil =
          typeof u.planUntil === 'string' && u.planUntil
            ? u.planUntil.slice(0, 64)
            : typeof eu?.planUntil === 'string' && eu.planUntil
            ? eu.planUntil.slice(0, 64)
            : null;
        const role = u.role === 'admin' || eu?.role === 'admin' ? 'admin' : u.role === 'mod' || eu?.role === 'mod' ? 'mod' : 'user';
        const displayName = String(u.displayName || eu?.displayName || '').trim().slice(0, 32);
        const avatarUrl = String(u.avatarUrl || eu?.avatarUrl || '').trim().slice(0, 700000);
        const bio = String(u.bio || eu?.bio || '').trim().slice(0, 240);
        const nameColor = String(
          u.nameColor && u.nameColor !== '#E2E8F0' ? u.nameColor : eu?.nameColor || u.nameColor || '#E2E8F0'
        ).trim().slice(0, 32);
        const badge = String(u.badge || eu?.badge || '').trim().slice(0, 24);

        await setDoc(userRef, {
          uid: u.id,
          email: u.email.trim().toLowerCase().slice(0, 254),
          username,
          usernameLower,
          displayName,
          avatarUrl,
          bio,
          nameColor,
          badge,
          plan,
          planUntil,
          role,
          xp,
          level,
          points,
          uploadsCount,
          totalLikes,
          unlocksToday: Math.max(0, Math.floor(Number(u.unlocksToday) || Number(eu?.unlocksToday) || 0)),
          disabled: Boolean(u.disabled),
          createdAt: createdAtVal,
          updatedAt: serverTimestamp(),
        });
        await setDoc(pubRef, {
          uid: u.id,
          username,
          displayName,
          avatarUrl,
          bio,
          nameColor,
          badge,
          xp,
          level,
          points,
          uploadsCount,
          totalLikes,
          plan,
          role,
          createdAt: createdAtVal,
          updatedAt: serverTimestamp(),
        });
        usersSaved += 1;
      } catch (err) {
        console.error(`Failed to sync backup user ${u.id} to Firestore:`, err);
      }
    }
  }

  if (Array.isArray(backup.drops)) {
    for (const d of backup.drops) {
      if (!d || !VALID_DOC_ID.test(d.id)) continue;
      const publisherId = d.publisherId && VALID_DOC_ID.test(d.publisherId) ? d.publisherId : fbUser.uid;
      await saveDropToFirestore(
        {
          id: d.id,
          title: d.title || 'Steam Drop',
          description: d.description || 'Steam account listing',
          games: Array.isArray(d.games) ? d.games : ['Steam Game'],
          gamesCount: Array.isArray(d.games) ? d.games.length : Number(d.gamesCount) || 1,
          pointsCost: Number(d.pointsCost) || 0,
          unlockRequirement:
            d.unlockRequirement === 'like' ||
            d.unlockRequirement === 'comment' ||
            d.unlockRequirement === 'vip'
              ? d.unlockRequirement
              : 'login',
          access: d.access === 'vip' ? 'vip' : 'free',
          status: d.status === 'disabled' ? 'disabled' : 'active',
          pinned: Boolean(d.pinned),
          publisherId,
          publisherName: d.publisherName || 'Member',
          publisherLevel: Number(d.publisherLevel) || 1,
          publisherRole: d.publisherRole || 'user',
          publisherColor: d.publisherColor || '#E2E8F0',
          publisherBadge: d.publisherBadge || '',
          publisherJoinedAt: d.publisherJoinedAt || new Date().toISOString(),
          views: Number(d.views) || 0,
          likesCount: Number(d.likesCount) || 0,
          likedByMe: false,
          commentsCount: Number(d.commentsCount) || 0,
          reportsCount: 0,
          unlockedByMe: false,
          steamVerified: Boolean(d.steamVerified),
          steamId64: d.steamId64 || '',
          steamPersonaName: d.steamPersonaName || '',
          steamProfileUrl: d.steamProfileUrl || '',
          steamAvatarUrl: d.steamAvatarUrl || '',
          steamPrivacy: d.steamPrivacy || 'login-only',
          vacBanned: Boolean(d.vacBanned),
          instructions: d.instructions || '',
          createdAt: d.createdAt || new Date().toISOString(),
        },
        true
      );
      dropsSaved += 1;

      if (d.steamUsername && d.steamPassword) {
        await saveDropSecretToFirestore(d.id, publisherId, {
          steamUsername: d.steamUsername,
          steamPassword: d.steamPassword,
          instructions: d.instructions || '',
        });
        secretsSaved += 1;
      }
    }
  }

  if (Array.isArray(backup.comments)) {
    for (const c of backup.comments) {
      if (!c || !VALID_DOC_ID.test(c.dropId) || !VALID_DOC_ID.test(c.id)) continue;
      await saveCommentToFirestore(c.dropId, c.id, c.text, c.username, c.uid);
      commentsSaved += 1;
    }
  }

  return { dropsSaved, secretsSaved, commentsSaved, usersSaved };
}

export async function loadPublicProfilesFromFirestore(): Promise<Record<string, CloudPublicProfile>> {
  const out: Record<string, CloudPublicProfile> = {};
  if (!auth.currentUser) return out;
  try {
    const snap = await getDocs(query(collection(db, 'publicProfiles'), limit(200)));
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const uid = typeof data.uid === 'string' ? data.uid : d.id;
      out[uid] = mapDocToPublicProfile(uid, data);
    }
  } catch {
    // Safe fallback when offline or unauthenticated
  }
  return out;
}

export async function loadDropsFromFirestore(includeDisabled = false): Promise<DropItem[]> {
  if (!auth.currentUser) return [];
  try {
    const profiles = await loadPublicProfilesFromFirestore();
    const dropsQuery = includeDisabled && isOwnerEmail(auth.currentUser.email)
      ? query(collection(db, 'drops'), limit(200))
      : query(collection(db, 'drops'), where('status', '==', 'active'), limit(150));
    const snap = await getDocs(dropsQuery);
    return snap.docs
      .map((d) => mapDocToDropItem(d.id, d.data() as Record<string, unknown>, profiles))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function loadDropByIdFromFirestore(dropId: string): Promise<DropItem | null> {
  if (!auth.currentUser || !VALID_DOC_ID.test(dropId)) return null;
  try {
    const snap = await getDoc(doc(db, 'drops', dropId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const profiles: Record<string, CloudPublicProfile> = {};
    const publisherId = typeof data.publisherId === 'string' ? data.publisherId : '';
    if (publisherId && VALID_DOC_ID.test(publisherId)) {
      const pubSnap = await getDoc(doc(db, 'publicProfiles', publisherId)).catch(() => null);
      if (pubSnap?.exists()) {
        const p = pubSnap.data() as Record<string, unknown>;
        profiles[publisherId] = mapDocToPublicProfile(publisherId, p);
      }
    }
    return mapDocToDropItem(snap.id, data, profiles);
  } catch {
    return null;
  }
}

export async function loadAllCloudCatalog(): Promise<{
  config: CloudAppConfig | null;
  products: CloudStoreProduct[];
  giveaways: CloudGiveaway[];
  drops: DropItem[];
  publicProfiles: CloudPublicProfile[];
}> {
  const config = await loadConfigFromFirestore();
  let products: CloudStoreProduct[] = [];
  let giveaways: CloudGiveaway[] = [];
  let drops: DropItem[] = [];
  let publicProfiles: CloudPublicProfile[] = [];

  if (auth.currentUser) {
    try {
      const pSnap = await getDocs(query(collection(db, 'products'), limit(100)));
      products = pSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CloudStoreProduct, 'id'>),
      }));
    } catch {
      // Safe fallback when offline or unauthenticated
    }

    try {
      const gSnap = await getDocs(query(collection(db, 'giveaways'), limit(100)));
      giveaways = gSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CloudGiveaway, 'id'>),
      }));
    } catch {
      // Safe fallback when offline or unauthenticated
    }

    try {
      const profilesMap = await loadPublicProfilesFromFirestore();
      publicProfiles = Object.values(profilesMap);
      const isAdminUser = isOwnerEmail(auth.currentUser.email);
      const dSnap = await getDocs(
        isAdminUser
          ? query(collection(db, 'drops'), limit(200))
          : query(collection(db, 'drops'), where('status', '==', 'active'), limit(150))
      );
      drops = dSnap.docs.map((d) =>
        mapDocToDropItem(d.id, d.data() as Record<string, unknown>, profilesMap)
      );
    } catch {
      // Safe fallback when offline or unauthenticated
    }
  }

  return { config, products, giveaways, drops, publicProfiles };
}

export async function checkCloudUnlockCredentials(
  dropId: string,
  publisherId?: string
): Promise<{ accountUsername: string; accountPassword: string; instructions: string } | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_DOC_ID.test(dropId)) return null;
  try {
    const isAdminUser = isOwnerEmail(fbUser.email);
    const isPublisher = Boolean(publisherId && publisherId === fbUser.uid);
    if (!isAdminUser && !isPublisher) {
      const unlockSnap = await getDoc(doc(db, 'users', fbUser.uid, 'unlocks', dropId));
      if (!unlockSnap.exists()) return null;
    }
    const secretSnap = await getDoc(doc(db, 'dropSecrets', dropId));
    if (!secretSnap.exists()) return null;
    const d = secretSnap.data() as Record<string, unknown>;
    const accountUsername = typeof d.steamUsername === 'string' ? d.steamUsername : '';
    const accountPassword = typeof d.steamPassword === 'string' ? d.steamPassword : '';
    if (!accountUsername || !accountPassword) return null;
    return {
      accountUsername,
      accountPassword,
      instructions: typeof d.instructions === 'string' ? d.instructions : '',
    };
  } catch {
    return null;
  }
}

export async function loadDropSecretsForAdmin(
  dropIds: string[]
): Promise<Array<{ dropId: string; steamUsername: string; steamPassword: string; instructions: string }>> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return [];
  const results: Array<{ dropId: string; steamUsername: string; steamPassword: string; instructions: string }> = [];
  const validIds = dropIds.filter((id) => VALID_DOC_ID.test(id)).slice(0, 200);
  await Promise.allSettled(
    validIds.map(async (dropId) => {
      try {
        const snap = await getDoc(doc(db, 'dropSecrets', dropId));
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const steamUsername = typeof d.steamUsername === 'string' ? d.steamUsername : '';
        const steamPassword = typeof d.steamPassword === 'string' ? d.steamPassword : '';
        if (steamUsername && steamPassword) {
          results.push({
            dropId,
            steamUsername,
            steamPassword,
            instructions: typeof d.instructions === 'string' ? d.instructions : '',
          });
        }
      } catch {
        // skip inaccessible secret
      }
    })
  );
  return results;
}

export async function purgeLegacyDropsWithoutSecretsFromFirestore(): Promise<number> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return 0;
  let purged = 0;
  try {
    const snap = await getDocs(query(collection(db, 'drops'), limit(200)));
    await Promise.allSettled(
      snap.docs.map(async (d) => {
        if (!VALID_DOC_ID.test(d.id)) return;
        const secretSnap = await getDoc(doc(db, 'dropSecrets', d.id)).catch(() => null);
        const sData = secretSnap?.exists() ? (secretSnap.data() as Record<string, unknown>) : null;
        const hasCreds =
          Boolean(sData) &&
          typeof sData?.steamUsername === 'string' &&
          sData.steamUsername.trim().length > 0 &&
          typeof sData?.steamPassword === 'string' &&
          sData.steamPassword.length > 0;
        if (!hasCreds) {
          await deleteDoc(doc(db, 'drops', d.id));
          if (secretSnap?.exists()) {
            await deleteDoc(doc(db, 'dropSecrets', d.id)).catch(() => {});
          }
          purged += 1;
        }
      })
    );
  } catch {
    return purged;
  }
  return purged;
}

export async function wipeAllDropsFromFirestore(): Promise<number> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) {
    throw new Error('Owner authentication required.');
  }
  let deleted = 0;
  const snap = await getDocs(query(collection(db, 'drops'), limit(200)));
  await Promise.allSettled(
    snap.docs.map(async (d) => {
      if (!VALID_DOC_ID.test(d.id)) return;
      await deleteDoc(doc(db, 'drops', d.id));
      await deleteDoc(doc(db, 'dropSecrets', d.id)).catch(() => {});
      const commentSnap = await getDocs(query(collection(db, 'comments', d.id, 'items'), limit(200))).catch(() => null);
      if (commentSnap) {
        await Promise.allSettled(commentSnap.docs.map((c) => deleteDoc(doc(db, 'comments', d.id, 'items', c.id))));
      }
      deleted += 1;
    })
  );
  return deleted;
}

export async function recordReferralInFirestore(params: {
  inviterUid: string;
  inviteeUid: string;
  referralCode: string;
  inviteeName: string;
}): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || fbUser.uid !== params.inviteeUid) return;
  if (!VALID_DOC_ID.test(params.inviterUid) || !VALID_DOC_ID.test(params.inviteeUid)) return;
  if (params.inviterUid === params.inviteeUid) return;
  const code = params.referralCode.trim().slice(0, 32);
  const name = params.inviteeName.trim().slice(0, 32) || 'Member';
  if (code.length < 3) return;
  try {
    await setDoc(doc(db, 'referrals', params.inviteeUid), {
      inviterUid: params.inviterUid,
      inviteeUid: params.inviteeUid,
      referralCode: code,
      inviteeName: name,
      inviterRewardPts: 15,
      inviteeRewardPts: 10,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already recorded or rules deny duplicate
  }
}

export async function loadInviterReferralsFromFirestore(
  inviterUid: string
): Promise<Array<{ id: string; inviteeName: string; rewardPts: number; createdAt: string }>> {
  const fbUser = auth.currentUser;
  if (!fbUser || !VALID_DOC_ID.test(inviterUid)) return [];
  if (fbUser.uid !== inviterUid && !isOwnerEmail(fbUser.email)) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'referrals'), where('inviterUid', '==', inviterUid), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawCreated = data.createdAt as { toDate?: () => Date } | string | undefined;
      const createdAt =
        typeof rawCreated === 'object' && rawCreated !== null && typeof rawCreated.toDate === 'function'
          ? rawCreated.toDate().toISOString()
          : typeof rawCreated === 'string'
          ? rawCreated
          : new Date().toISOString();
      return {
        id: d.id,
        inviteeName: typeof data.inviteeName === 'string' ? data.inviteeName : 'Member',
        rewardPts: typeof data.inviterRewardPts === 'number' ? data.inviterRewardPts : 15,
        createdAt,
      };
    });
  } catch {
    return [];
  }
}
export async function loadProductsFromFirestore(): Promise<CloudStoreProduct[]> {
  if (!auth.currentUser) return [];
  try {
    const pSnap = await getDocs(query(collection(db, 'products'), limit(150)));
    return pSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CloudStoreProduct, 'id'>),
    }));
  } catch {
    return [];
  }
}

export async function loadGiveawaysFromFirestore(): Promise<CloudGiveaway[]> {
  if (!auth.currentUser) return [];
  try {
    const gSnap = await getDocs(query(collection(db, 'giveaways'), limit(150)));
    return gSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CloudGiveaway, 'id'>),
    }));
  } catch {
    return [];
  }
}

export interface CloudAdminUserRow {
  id: string;
  email: string;
  username: string;
  displayName?: string;
  plan: 'free' | 'premium' | 'pro';
  planUntil?: string | null;
  role: 'user' | 'mod' | 'admin';
  xp: number;
  level: number;
  points: number;
  disabled: boolean;
  createdAt: string;
}

export async function loadUsersForAdminFromFirestore(): Promise<CloudAdminUserRow[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(500)));
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawXp = Math.max(1, Math.floor(Number(data.xp) || 1));
      const rawLevel = Math.max(1, Math.floor(Number(data.level) || Math.floor(rawXp / 100) + 1));
      return {
        id: d.id,
        email: typeof data.email === 'string' ? data.email : '',
        username: typeof data.username === 'string' ? data.username : 'Member',
        displayName: typeof data.displayName === 'string' ? data.displayName : '',
        plan: data.plan === 'pro' ? 'pro' : data.plan === 'premium' ? 'premium' : 'free',
        planUntil: typeof data.planUntil === 'string' ? data.planUntil : null,
        role: data.role === 'admin' ? 'admin' : data.role === 'mod' ? 'mod' : 'user',
        xp: Math.max(rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1),
        level: rawLevel,
        points: Math.max(0, Math.floor(Number(data.points) || 0)),
        disabled: Boolean(data.disabled),
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function deleteCommentFromFirestore(dropId: string, commentId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(dropId) || !VALID_DOC_ID.test(commentId)) return;
  try {
    await deleteDoc(doc(db, 'comments', dropId, 'items', commentId));
  } catch {
    // non-fatal
  }
}

export async function deleteUserFromFirestore(uid: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !isOwnerEmail(fbUser.email)) return;
  if (!VALID_DOC_ID.test(uid)) return;
  await Promise.allSettled([
    deleteDoc(doc(db, 'users', uid)),
    deleteDoc(doc(db, 'publicProfiles', uid)),
  ]);
}

export function subscribeToUserProfile(
  uid: string,
  onUpdate: (profile: FirestoreUserProfile) => void
): () => void {
  if (!VALID_DOC_ID.test(uid)) return () => {};
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      onUpdate(snap.data() as FirestoreUserProfile);
    },
    (error) => {
      console.warn('Firestore user listener warning:', error);
    }
  );
}

export function subscribeToAppConfig(onUpdate: (cfg: CloudAppConfig) => void): () => void {
  return onSnapshot(
    doc(db, 'config', 'app'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as Record<string, unknown>;
      onUpdate({
        dailyFreeUnlockLimit: Number(d.dailyFreeUnlockLimit) || 5,
        autoDisableReportThreshold: Number(d.autoDisableReportThreshold) || 3,
        telegramHandle: typeof d.telegramHandle === 'string' ? d.telegramHandle : '@omarr_rr1',
        telegramUrl: typeof d.telegramUrl === 'string' ? d.telegramUrl : 'https://t.me/omarr_rr1',
        announcement: typeof d.announcement === 'string' ? d.announcement : '',
        announcementImageUrl: typeof d.announcementImageUrl === 'string' ? d.announcementImageUrl : '',
        maintenanceMode: Boolean(d.maintenanceMode),
      });
    },
    (error) => {
      console.warn('Firestore config listener warning:', error);
    }
  );
}

