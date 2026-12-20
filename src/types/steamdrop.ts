export type Lang = 'en' | 'ar';
export type UserPlan = 'free' | 'premium' | 'pro';
export type AppPage =
  | 'home'
  | 'browse'
  | 'detail'
  | 'submit'
  | 'leaderboard'
  | 'giveaways'
  | 'store'
  | 'wheel'
  | 'premium'
  | 'profile'
  | 'edit-profile'
  | 'messages'
  | 'notifications'
  | 'owner-codes'
  | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  xp: number;
  level: number;
  points: number;
  plan: UserPlan;
  planUntil: string | null;
  role: 'user' | 'mod' | 'admin';
  nameColor: string;
  badge: string;
  bio: string;
  createdAt: string;
  unlocksToday: number;
  spinsToday?: number;
  storeAdsToday?: number;
  referralCode?: string;
  referredBy?: string | null;
  referralsCount?: number;
  referralPointsEarned?: number;
}

export interface DropItem {
  id: string;
  title: string;
  description: string;
  games: string[];
  gamesCount: number;
  pointsCost: number;
  unlockRequirement: 'login' | 'like' | 'comment' | 'vip';
  access: 'free' | 'vip';
  status: 'active' | 'disabled';
  pinned: boolean;
  publisherId: string;
  publisherName: string;
  publisherDisplayName?: string;
  publisherAvatarUrl?: string;
  publisherLevel: number;
  publisherRole: 'user' | 'mod' | 'admin';
  publisherColor: string;
  publisherBadge: string;
  publisherJoinedAt: string;
  publisherUploadsCount?: number;
  publisherTotalLikes?: number;
  views: number;
  likesCount: number;
  likedByMe: boolean;
  commentsCount: number;
  salesCount?: number;
  reportsCount: number;
  unlockedByMe: boolean;
  steamVerified: boolean;
  steamId64: string;
  steamPersonaName: string;
  steamProfileUrl: string;
  steamAvatarUrl: string;
  steamPrivacy: string;
  vacBanned: boolean;
  instructions: string;
  credentialsAvailable?: boolean;
  createdAt: string;
}

export interface DropComment {
  id: string;
  dropId: string;
  uid: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  level: number;
  role: 'user' | 'mod' | 'admin';
  nameColor: string;
  badge: string;
  text: string;
  parentId: string | null;
  likesCount: number;
  likedByMe: boolean;
  createdAt: string;
}

export interface VerifiedSteamProfile {
  exists: boolean;
  steamId64: string;
  personaName: string;
  profileUrl: string;
  avatarUrl: string;
  privacyState: string;
  onlineState: string;
  vacBanned: boolean;
  tradeBanState: string;
  isLimitedAccount: boolean;
  queryNormalized: string;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  xp: number;
  level: number;
  role: 'user' | 'mod' | 'admin';
  nameColor: string;
  badge: string;
  plan: UserPlan;
}

export interface GiveawayItem {
  id: string;
  title: string;
  description: string;
  prize: string;
  status: 'active' | 'ended';
  entriesCount: number;
  maxEntries: number;
  enteredByMe: boolean;
  endsAt: string;
  taskLabel: string;
  taskUrl: string;
  requiresCode: boolean;
  winner: string | null;
  imageUrl?: string;
}

export interface StoreProduct {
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

export interface DirectMessage {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  text: string;
  createdAt: string;
  read: boolean;
}

export interface NotificationItem {
  id: string;
  uid: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}
