import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface StoredUser {
  id: string;
  email: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  passwordHash: string;
  salt: string;
  xp: number;
  points: number;
  plan: 'free' | 'premium' | 'pro';
  planUntil: string | null;
  role: 'user' | 'mod' | 'admin';
  nameColor: string;
  badge: string;
  bio: string;
  createdAt: string;
  disabled: boolean;
  unlocksToday: number;
  unlocksDate: string;
  spinsToday?: number;
  spinsDate?: string;
  storeAdsToday?: number;
  storeAdsDate?: string;
  referralCode?: string;
  referredBy?: string | null;
  referralsCount?: number;
  referralPointsEarned?: number;
  statsUpdatedAt?: number;
  isSeededLeader?: boolean;
}

export const REFERRAL_INVITER_REWARD_PTS = 15;
export const REFERRAL_INVITER_REWARD_XP = 25;
export const REFERRAL_INVITEE_REWARD_PTS = 10;
export const REFERRAL_INVITEE_REWARD_XP = 15;

export function generateReferralCode(uid: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`steamdrop-ref:${uid}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `SD${hash}`;
}

export interface StoredReferral {
  id: string;
  inviterUid: string;
  inviterName: string;
  inviteeUid: string;
  inviteeName: string;
  inviterRewardPts: number;
  inviteeRewardPts: number;
  createdAt: string;
}

export interface StoredDrop {
  id: string;
  title: string;
  description: string;
  games: string[];
  pointsCost: number;
  unlockRequirement: 'login' | 'like' | 'comment' | 'vip';
  access: 'free' | 'vip';
  status: 'active' | 'disabled';
  pinned: boolean;
  publisherId: string;
  publisherName: string;
  publisherLevel: number;
  publisherRole: 'user' | 'mod' | 'admin';
  publisherColor: string;
  publisherBadge: string;
  publisherJoinedAt: string;
  views: number;
  likes: string[];
  reports: { uid: string; username: string; reason: string; createdAt: string }[];
  unlockedBy: string[];
  steamVerified: boolean;
  steamId64: string;
  steamPersonaName: string;
  steamProfileUrl: string;
  steamAvatarUrl: string;
  steamPrivacy: string;
  vacBanned: boolean;
  steamUsername: string;
  encryptedPassword: string;
  instructions: string;
  createdAt: string;
}

export interface StoredComment {
  id: string;
  dropId: string;
  uid: string;
  username: string;
  level: number;
  role: 'user' | 'mod' | 'admin';
  nameColor: string;
  badge: string;
  text: string;
  parentId: string | null;
  likes: string[];
  createdAt: string;
}

export interface StoredGiveaway {
  id: string;
  title: string;
  description: string;
  prize: string;
  status: 'active' | 'ended';
  maxEntries: number;
  entries: string[];
  endsAt: string;
  taskLabel: string;
  taskUrl: string;
  secretCodeHash: string | null;
  requiresCode: boolean;
  winner: string | null;
  imageUrl?: string;
}

export interface StoredProduct {
  id: string;
  title: string;
  category: string;
  pricePoints: number;
  inStock: boolean;
  stockCount: number;
  rating: number;
  gradient: string;
  tag: string;
  description: string;
  imageUrl?: string;
}

export interface StoredMessage {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  text: string;
  createdAt: string;
  read: boolean;
}

export interface StoredNotification {
  id: string;
  uid: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface StoredRedeemCode {
  id?: string;
  code?: string;
  codeHash?: string;
  preview?: string;
  label?: string;
  createdAt?: string;
  createdBy?: string;
  usedAt?: string;
  usedByName?: string;
  rewardPlan: 'premium' | 'pro' | 'points';
  pointsBonus: number;
  durationDays: number;
  maxUses: number;
  usedBy: string[];
}

export interface StoredAdSession {
  id: string;
  uid: string;
  purpose: 'store' | 'wheel';
  startedAt: number;
  consumed: boolean;
}

export interface StoredPlanGrant {
  email: string;
  plan: 'premium' | 'pro';
  pointsBonus: number;
  durationDays: number;
  appliedAt: string | null;
}

export interface DatabaseState {
  users: StoredUser[];
  drops: StoredDrop[];
  comments: StoredComment[];
  giveaways: StoredGiveaway[];
  products: StoredProduct[];
  messages: StoredMessage[];
  notifications: StoredNotification[];
  redeemCodes: StoredRedeemCode[];
  adSessions: StoredAdSession[];
  planGrants: StoredPlanGrant[];
  referrals: StoredReferral[];
  config: {
    telegramUrl: string;
    telegramHandle: string;
    dailyFreeUnlockLimit: number;
    autoDisableReportThreshold: number;
    memberCountOffset: number;
    announcement?: string;
    announcementImageUrl?: string;
    maintenanceMode?: boolean;
  };
}

interface SecretsFile {
  sessionSecret: string;
  encryptionKeyHex: string;
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);
const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'steamdrop-data')
  : path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'steamdrop.json');
const SECRETS_PATH = path.join(DATA_DIR, '.secrets.json');

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
  } catch {
    // Ignore read-only filesystem errors in serverless runtimes
  }
}

function loadOrCreateSecrets(): SecretsFile {
  ensureDataDir();
  try {
    if (fs.existsSync(SECRETS_PATH)) {
      const raw = fs.readFileSync(SECRETS_PATH, 'utf8');
      return JSON.parse(raw) as SecretsFile;
    }
  } catch {
    // Fall through to generate in-memory / env secrets
  }
  const generated: SecretsFile = {
    sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    encryptionKeyHex: process.env.CRED_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex'),
  };
  try {
    fs.writeFileSync(SECRETS_PATH, JSON.stringify(generated, null, 2), { mode: 0o600 });
  } catch {
    // Keep secrets in memory if filesystem is read-only
  }
  return generated;
}

const SECRETS = loadOrCreateSecrets();

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function encryptCredential(plaintext: string): string {
  const key = Buffer.from(SECRETS.encryptionKeyHex, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptCredential(envelope: string): string {
  if (!envelope) return '';
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  const key = Buffer.from(SECRETS.encryptionKeyHex, 'hex');
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const data = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function signSessionToken(uid: string): string {
  const payload = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRETS.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRETS.sessionSecret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { uid: string; exp: number };
    if (!parsed.uid || Date.now() > parsed.exp) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

export function levelFromXp(xp: number): number {
  return Math.max(1, Math.floor(xp / 100) + 1);
}

export function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName || '',
    avatarUrl: u.avatarUrl || '',
    xp: u.xp,
    level: levelFromXp(u.xp),
    points: u.points,
    plan: u.plan,
    planUntil: u.planUntil,
    role: u.role,
    nameColor: u.nameColor,
    badge: u.badge,
    bio: u.bio,
    createdAt: u.createdAt,
    unlocksToday: u.unlocksToday,
    spinsToday: u.spinsDate === new Date().toISOString().slice(0, 10) ? (u.spinsToday ?? 0) : 0,
    storeAdsToday: u.storeAdsDate === new Date().toISOString().slice(0, 10) ? (u.storeAdsToday ?? 0) : 0,
    referralCode: u.referralCode || generateReferralCode(u.id),
    referredBy: u.referredBy || null,
    referralsCount: u.referralsCount ?? 0,
    referralPointsEarned: u.referralPointsEarned ?? 0,
  };
}

function createInitialState(): DatabaseState {
  const now = new Date().toISOString();
  const makeLeader = (
    id: string,
    username: string,
    xp: number,
    role: 'user' | 'mod' | 'admin',
    nameColor: string,
    badge: string,
    plan: 'free' | 'premium' | 'pro'
  ): StoredUser => {
    const randomPass = crypto.randomBytes(24).toString('hex');
    const { hash, salt } = hashPassword(randomPass);
    return {
      id,
      email: `${id}@community.steamdrop.local`,
      username,
      passwordHash: hash,
      salt,
      xp,
      points: 120,
      plan,
      planUntil: null,
      role,
      nameColor,
      badge,
      bio: 'Verified Steam Family community contributor.',
      createdAt: '2025-03-10T12:00:00.000Z',
      disabled: false,
      unlocksToday: 0,
      unlocksDate: now.slice(0, 10),
      isSeededLeader: true,
    };
  };

  const leaders: StoredUser[] = [
    makeLeader('owner-omar', 'Omar', 71189, 'admin', '#F5B942', 'crown', 'pro'),
    makeLeader('lead-aryose', 'ARYOSE', 38716, 'user', '#38BDF8', 'medal', 'pro'),
    makeLeader('lead-khaled', 'KHALED', 30841, 'user', '#F8FAFC', 'star', 'premium'),
    makeLeader('lead-sinjo', 'SINJO', 27286, 'user', '#E2E8F0', '', 'free'),
    makeLeader('lead-chifou', 'Chifou', 19244, 'user', '#F5B942', 'diamond', 'pro'),
    makeLeader('lead-pitfall', 'Pitfall', 16624, 'user', '#E2E8F0', '', 'free'),
    makeLeader('lead-oned', 'ONED', 10811, 'user', '#E2E8F0', '', 'free'),
    makeLeader('lead-hirmano', 'Hirmano', 9555, 'mod', '#4ADE80', 'bolt', 'pro'),
    makeLeader('lead-limited', 'Limited', 8097, 'user', '#E2E8F0', '', 'free'),
    makeLeader('lead-zwyyyyx', 'zwyyyyx', 6521, 'user', '#E2E8F0', '', 'free'),
  ];

  // Note: No fake Steam account passwords are seeded. Real Steam accounts are
  // added exclusively by verified users passing the live steamcommunity.com check.
  const giveaways: StoredGiveaway[] = [
    {
      id: 'gw-tg-drop',
      title: 'Steam Family Pro Membership Giveaway',
      description: 'Join our Telegram channel @omarr_rr1, message or check the pinned post for the entry code, and enter for a full year of Pro.',
      prize: '1-Year Pro VIP',
      status: 'active',
      maxEntries: 500,
      entries: ['lead-aryose', 'lead-khaled'],
      endsAt: 'Jan 30, 2027',
      taskLabel: 'Join Telegram @omarr_rr1 & enter the code',
      taskUrl: 'https://t.me/omarr_rr1',
      secretCodeHash: null,
      requiresCode: false,
      winner: null,
    },
    {
      id: 'gw-re-requiem',
      title: 'Resident Evil Requiem Offline',
      description: 'Resident Evil Requiem Offline Activation giveaway. Winner receives verified Steam offline access details via Telegram.',
      prize: 'Offline Activation',
      status: 'ended',
      maxEntries: 10000,
      entries: Array.from({ length: 30 }, (_, i) => `u-${i}`),
      endsAt: 'Aug 20, 2026',
      taskLabel: 'Join Telegram Channel And Write The Code Below',
      taskUrl: 'https://t.me/omarr_rr1',
      secretCodeHash: null,
      requiresCode: true,
      winner: 'belkxcem',
    },
    {
      id: 'gw-ac-shadows',
      title: "Assassin's Creed Shadows",
      description: "Assassin's Creed Shadows Offline Activation giveaway. Delivered privately to the selected winner.",
      prize: "Assassin's Creed...",
      status: 'ended',
      maxEntries: 1000,
      entries: Array.from({ length: 19 }, (_, i) => `u-${i}`),
      endsAt: 'Jul 7, 2026',
      taskLabel: 'Open the link and copy the code',
      taskUrl: 'https://t.me/omarr_rr1',
      secretCodeHash: null,
      requiresCode: true,
      winner: 'Gandraft',
    },
  ];

  const products: StoredProduct[] = [
    {
      id: 'prod-dayz',
      title: 'DAYZ Steam Account [offline]',
      category: 'Steam Account',
      pricePoints: 100,
      inStock: false,
      stockCount: 0,
      rating: 0,
      gradient: 'from-slate-600/70 via-slate-800 to-slate-950',
      tag: 'DAYZ',
      description: 'Restocked periodically via @omarr_rr1 on Telegram.',
    },
    {
      id: 'prod-badge-pack',
      title: 'Custom Profile Badge Pack',
      category: 'Cosmetic',
      pricePoints: 40,
      inStock: true,
      stockCount: 50,
      rating: 4.8,
      gradient: 'from-teal-500/40 via-slate-800 to-indigo-900',
      tag: 'BADGE',
      description: 'Unlock extra profile flair badges displayed on comments and leaderboard.',
    },
    {
      id: 'prod-pro-voucher',
      title: 'Pro VIP Telegram Order Pass',
      category: 'VIP Upgrade',
      pricePoints: 250,
      inStock: true,
      stockCount: 25,
      rating: 5.0,
      gradient: 'from-amber-500/40 via-slate-800 to-blue-950',
      tag: 'VIP',
      description: 'Reserve a Pro upgrade or buy directly via Telegram t.me/omarr_rr1 for $2.99/month.',
    },
  ];

  return {
    users: [],
    drops: [],
    comments: [],
    giveaways,
    products,
    messages: [],
    notifications: [],
    redeemCodes: [
      {
        code: 'WELCOME-XP',
        rewardPlan: 'points',
        pointsBonus: 25,
        durationDays: 0,
        maxUses: 1000,
        usedBy: [],
      },
      ...getSeededSubscriptionCodes(),
    ],
    adSessions: [],
    planGrants: getSeededPlanGrants(),
    referrals: [],
    config: {
      telegramUrl: 'https://t.me/omarr_rr1',
      telegramHandle: '@omarr_rr1',
      dailyFreeUnlockLimit: 5,
      autoDisableReportThreshold: 5,
      memberCountOffset: 0,
      announcement: '',
      maintenanceMode: false,
    },
  };
}

function getSeededPlanGrants(): StoredPlanGrant[] {
  return [
    {
      email: 'mouhebmouheb121@gmail.com',
      plan: 'pro',
      pointsBonus: 1000,
      durationDays: 365,
      appliedAt: null,
    },
  ];
}

export const OWNER_EMAIL = (process.env.OWNER_EMAIL || 'omar56417943@gmail.com').trim().toLowerCase();
export const ADMIN_EMAILS = Array.from(new Set([OWNER_EMAIL, 'mouhebmouheb121@gmail.com']));

export function isOwnerUser(user: Pick<StoredUser, 'email' | 'isSeededLeader'> | null | undefined): boolean {
  if (!user || user.isSeededLeader) return false;
  return ADMIN_EMAILS.includes(user.email.toLowerCase());
}

export function hashRedeemCode(raw: string): string {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, '');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function maskRedeemCode(code: string): string {
  const parts = code.split('-');
  if (parts.length >= 4) {
    return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1]}`;
  }
  return `••••-${code.slice(-4)}`;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCodeGroup(len = 4): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateRedeemCodeString(plan: 'pro' | 'premium' | 'points'): string {
  const prefix = plan === 'pro' ? 'PRO' : plan === 'premium' ? 'PRM' : 'PTS';
  return `SD-${prefix}-${randomCodeGroup(4)}-${randomCodeGroup(4)}-${randomCodeGroup(4)}`;
}

function getSeededSubscriptionCodes(): StoredRedeemCode[] {
  const proHashes = [
    'a540184b68b1b74c5584948a3f9353d46e94054e68e3d67ba6124138cf29c227',
    '1327cc27fcc126458ae76d9c82d5f15f54c1ede5d0e665b65b3f148d6049a31d',
    '13ba02d09f59d07a9d9e68a38404f30ee61096b1b190b3b31d0e281c5478069c',
    '890f8b1d84786c6716a6e172dbd95dbedf1daa7d46851120981650a9ea94f967',
    '85f20b88d96b750134fc2bbc9d00d0c6404f707c1175ded60cefe9134c574a0d',
    '17b35a0eeac1cb9e33b992c13e12805bba49e4e8c9cb4be242322570291e060a',
    'e15433b21c7d3adc33528bdfeccfd3162dabf5d642ac0c1d15d052896ae5c9ee',
    '745514e47b01e9c910e3ee6d1f525dd02a2566351254b570c0e2163bef0a28a1',
    '125f9ed18b7bc9d0136c0258e431533d26208ccbbb7ec6db95d94ddc1f0336d4',
    'bdf1cfba9665d26436222522af32f643a197797670d390da83712cc8e703e2c4',
  ];
  const premiumHashes = [
    '81f9f99a09494d85e558590a31fe264567c071f22a4247e99f5bb86dcef21008',
    'c750645905d814815bd29578ab6b9d17906fce6c5e5e8a57dfd4dec4e1dcadb9',
    'da38383dcaf98356d3b740cb482424ca6b4787dcbb6d32993495a4f4e7c291a5',
    '22f75e299fc165d532713ba0b70bf3a856f20ab287fda4a3578ae6775fc54c1d',
    '2d296a53700a6171256face0e818b9cad527ce11059cc881eba6c51a72bba71b',
  ];

  return [
    ...proHashes.map((codeHash, i) => ({
      id: `rc-pro-${i + 1}`,
      codeHash,
      preview: `SD-PRO-••••-SEED${i + 1}`,
      label: 'Initial Pro Pack',
      createdAt: '2026-12-19T10:37:00.000Z',
      rewardPlan: 'pro' as const,
      pointsBonus: 1000,
      durationDays: 365,
      maxUses: 1,
      usedBy: [],
    })),
    ...premiumHashes.map((codeHash, i) => ({
      id: `rc-prm-${i + 1}`,
      codeHash,
      preview: `SD-PRM-••••-SEED${i + 1}`,
      label: 'Initial Premium Pack',
      createdAt: '2026-12-19T10:37:00.000Z',
      rewardPlan: 'premium' as const,
      pointsBonus: 0,
      durationDays: 30,
      maxUses: 1,
      usedBy: [],
    })),
  ];
}

function ensureSeededRedeemCodes(db: DatabaseState): boolean {
  if (!Array.isArray(db.redeemCodes)) {
    db.redeemCodes = createInitialState().redeemCodes;
    return true;
  }
  let changed = false;
  for (const seeded of getSeededSubscriptionCodes()) {
    const existing = db.redeemCodes.find((c) => c.codeHash === seeded.codeHash);
    if (!existing) {
      db.redeemCodes.push({ ...seeded, usedBy: [] });
      changed = true;
    } else if (!existing.id || !existing.preview) {
      existing.id = existing.id || seeded.id;
      existing.preview = existing.preview || seeded.preview;
      existing.label = existing.label || seeded.label;
      existing.createdAt = existing.createdAt || seeded.createdAt;
      changed = true;
    }
  }
  return changed;
}

export function applyPendingPlanGrants(db: DatabaseState, targetUser?: StoredUser): boolean {
  if (!Array.isArray(db.planGrants) || db.planGrants.length === 0) return false;
  let changed = false;
  const candidates = targetUser ? [targetUser] : db.users;

  for (const grant of db.planGrants) {
    if (grant.appliedAt) continue;
    const match = candidates.find(
      (u) => !u.disabled && !u.isSeededLeader && u.email.toLowerCase() === grant.email.toLowerCase()
    );
    if (!match) continue;

    match.plan = grant.plan;
    match.planUntil = new Date(Date.now() + grant.durationDays * 86400_000).toISOString();
    match.points += grant.pointsBonus;
    grant.appliedAt = new Date().toISOString();
    db.notifications.unshift({
      id: newId('n'),
      uid: match.id,
      title: `${grant.plan.toUpperCase()} VIP Plan Activated!`,
      body: `Your ${grant.plan.toUpperCase()} membership ($2.99/month) is now active for ${grant.durationDays} days with +${grant.pointsBonus} points.`,
      createdAt: new Date().toISOString(),
      read: false,
    });
    changed = true;
  }

  return changed;
}

function ensureSeededPlanGrants(db: DatabaseState): boolean {
  if (!Array.isArray(db.planGrants)) {
    db.planGrants = getSeededPlanGrants();
    return true;
  }
  let changed = false;
  for (const seeded of getSeededPlanGrants()) {
    if (!db.planGrants.some((g) => g.email.toLowerCase() === seeded.email.toLowerCase())) {
      db.planGrants.push({ ...seeded });
      changed = true;
    }
  }
  return changed;
}

let cachedDb: DatabaseState | null = null;
let cachedDbMtimeMs = 0;

export function getDb(): DatabaseState {
  ensureDataDir();
  if (fs.existsSync(DB_PATH)) {
    try {
      const stat = fs.statSync(DB_PATH);
      if (cachedDb && stat.mtimeMs === cachedDbMtimeMs) {
        return cachedDb;
      }
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<DatabaseState>;
      const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
      const realUsers = rawUsers.filter((u) => !u.isSeededLeader);
      const missingPlanGrantsField = !Array.isArray(parsed.planGrants);
      cachedDb = {
        ...createInitialState(),
        ...parsed,
        users: realUsers,
        adSessions: Array.isArray(parsed.adSessions) ? parsed.adSessions : [],
        planGrants: missingPlanGrantsField ? getSeededPlanGrants() : parsed.planGrants!,
        referrals: Array.isArray(parsed.referrals) ? parsed.referrals : [],
        config: {
          ...createInitialState().config,
          ...(parsed.config || {}),
          memberCountOffset: 0,
        },
      };
      // Ensure existing users have referral codes and update old $2.99/year product copy
      let normalizedExisting = false;
      for (const u of cachedDb.users) {
        if (!u.referralCode) {
          u.referralCode = generateReferralCode(u.id);
          normalizedExisting = true;
        }
      }
      const proVoucher = cachedDb.products.find((p) => p.id === 'prod-pro-voucher');
      if (proVoucher && proVoucher.description.includes('$2.99/year')) {
        proVoucher.description = proVoucher.description.replace('$2.99/year', '$2.99/month');
        normalizedExisting = true;
      }
      cachedDbMtimeMs = stat.mtimeMs;
      const seededAdded = ensureSeededPlanGrants(cachedDb);
      const codesAdded = ensureSeededRedeemCodes(cachedDb);
      const grantsApplied = applyPendingPlanGrants(cachedDb);
      if (realUsers.length !== rawUsers.length || missingPlanGrantsField || seededAdded || codesAdded || grantsApplied || normalizedExisting) {
        saveDb(cachedDb);
      }
      return cachedDb;
    } catch {
      // Fall through to recreate cleanly if corrupted
    }
  }
  cachedDb = createInitialState();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: DatabaseState): void {
  ensureDataDir();
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DB_PATH);
  cachedDb = db;
  try {
    cachedDbMtimeMs = fs.statSync(DB_PATH).mtimeMs;
  } catch {
    cachedDbMtimeMs = Date.now();
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}
