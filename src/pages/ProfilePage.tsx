import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Coins,
  Gamepad2,
  Heart,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import { AuthUser, DropItem, Lang } from '../types/steamdrop';
import { apiRequest } from '../lib/api';
import {
  loadDropsFromFirestore,
  loadFirestoreUserProfile,
  loadPublicProfileById,
  syncUserStatsToFirestore,
} from '../lib/firebase';
import { ProfileBadgeIcon, UserAvatar, getNameTextClass, getNameTextStyle } from '../lib/nameStyles';

interface ProfilePageProps {
  lang?: Lang;
  user: AuthUser;
  targetUserId?: string | null;
  onBack?: () => void;
  onEditProfile?: () => void;
  onLogout: () => void;
  onOpenDrop?: (drop: DropItem) => void;
}

interface PublicProfile {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  xp: number;
  level: number;
  points: number;
  plan: string;
  role: string;
  nameColor: string;
  badge: string;
  bio: string;
  createdAt: string;
}

interface ProfileStats {
  uploadsCount: number;
  totalLikes: number;
  totalSales: number;
  uploads: DropItem[];
}

export function ProfilePage({
  lang = 'en',
  user,
  targetUserId,
  onBack,
  onEditProfile,
  onLogout,
  onOpenDrop,
}: ProfilePageProps) {
  const isMe = !targetUserId || targetUserId === user.id;
  const [profile, setProfile] = useState<PublicProfile>(user);
  const [stats, setStats] = useState<ProfileStats>({
    uploadsCount: 0,
    totalLikes: 0,
    totalSales: 0,
    uploads: [],
  });
  const [loading, setLoading] = useState(!isMe);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setErr(null);

    if (isMe) {
      setProfile(user);
      setLoading(false);
      Promise.all([
        apiRequest<ProfileStats>('/api/profile/stats').catch(() => null),
        loadFirestoreUserProfile(user.id).catch(() => null),
        loadPublicProfileById(user.id).catch(() => null),
        loadDropsFromFirestore(true).catch(() => [] as DropItem[]),
      ]).then(([serverStats, fsProfile, pubProfile, cloudDrops]) => {
        if (!active) return;
        const myCloudUploads = cloudDrops.filter((d) => d.publisherId === user.id);
        const uploadsMap = new Map<string, DropItem>();
        for (const u of serverStats?.uploads || []) uploadsMap.set(u.id, u);
        for (const cd of myCloudUploads) {
          if (!uploadsMap.has(cd.id)) uploadsMap.set(cd.id, cd);
        }
        const mergedUploads = Array.from(uploadsMap.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        const authCloud = fsProfile || pubProfile;
        const rawLevel = authCloud
          ? Math.max(1, Number(authCloud.level) || 1)
          : Math.max(1, user.level || 1);
        const rawXp = authCloud
          ? Math.max(1, Number(authCloud.xp) || 1)
          : Math.max(1, user.xp || 1);
        const finalXp = Math.max(rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);
        const finalLevel = Math.max(rawLevel, Math.floor(finalXp / 100) + 1);
        const finalPoints =
          fsProfile && typeof fsProfile.points === 'number'
            ? Math.max(0, Math.floor(fsProfile.points))
            : pubProfile && typeof pubProfile.points === 'number'
            ? Math.max(0, Math.floor(pubProfile.points))
            : Math.max(0, user.points || 0);
        const finalPlan: 'free' | 'premium' | 'pro' =
          fsProfile?.plan === 'pro' || fsProfile?.plan === 'premium' || fsProfile?.plan === 'free'
            ? fsProfile.plan
            : pubProfile?.plan === 'pro' || pubProfile?.plan === 'premium' || pubProfile?.plan === 'free'
            ? pubProfile.plan
            : user.plan;
        const uploadsCount = Math.max(
          0,
          mergedUploads.length,
          serverStats?.uploadsCount || 0,
          fsProfile?.uploadsCount || 0,
          pubProfile?.uploadsCount || 0
        );
        const totalLikes = Math.max(
          0,
          serverStats?.totalLikes || 0,
          fsProfile?.totalLikes || 0,
          pubProfile?.totalLikes || 0
        );
        setProfile({
          ...user,
          xp: finalXp,
          level: finalLevel,
          points: finalPoints,
          plan: finalPlan,
          displayName: fsProfile?.displayName || pubProfile?.displayName || user.displayName || '',
          avatarUrl: fsProfile?.avatarUrl || pubProfile?.avatarUrl || user.avatarUrl || '',
          bio: fsProfile?.bio || pubProfile?.bio || user.bio || '',
          nameColor: fsProfile?.nameColor || pubProfile?.nameColor || user.nameColor,
          badge: fsProfile?.badge ?? pubProfile?.badge ?? user.badge ?? '',
        });
        setStats({
          uploadsCount,
          totalLikes,
          totalSales: serverStats?.totalSales || 0,
          uploads: mergedUploads,
        });
        // Only write upward counts; never overwrite cloud XP/level/points during a passive mount.
        if ((serverStats?.uploadsCount ?? 0) > 0 || (serverStats?.totalLikes ?? 0) > 0) {
          void syncUserStatsToFirestore(
            user.id,
            {
              ...(serverStats?.uploadsCount ? { uploadsCount: serverStats.uploadsCount } : {}),
              ...(serverStats?.totalLikes ? { totalLikes: serverStats.totalLikes } : {}),
            },
            { onlyIfHigher: true }
          );
        }
      });
    } else if (targetUserId) {
      setLoading(true);
      Promise.all([
        apiRequest<{ profile: PublicProfile } & ProfileStats>(
          `/api/users/${encodeURIComponent(targetUserId)}/profile`
        ).catch((error) => ({ __error: error instanceof Error ? error.message : 'Profile not found.' })),
        loadPublicProfileById(targetUserId).catch(() => null),
        loadDropsFromFirestore().catch(() => [] as DropItem[]),
      ])
        .then(([serverRes, cloudPub, cloudDrops]) => {
          if (!active) return;
          const serverOk = serverRes && !('__error' in serverRes);
          if (!serverOk && !cloudPub) {
            setErr('__error' in serverRes ? serverRes.__error : 'Profile not found.');
            return;
          }
          const sp = serverOk ? serverRes.profile : null;
          const targetCloudUploads = cloudDrops.filter((d) => d.publisherId === targetUserId);
          const uploadsMap = new Map<string, DropItem>();
          if (serverOk) {
            for (const u of serverRes.uploads || []) uploadsMap.set(u.id, u);
          }
          for (const cd of targetCloudUploads) {
            if (!uploadsMap.has(cd.id)) uploadsMap.set(cd.id, cd);
          }
          const mergedUploads = Array.from(uploadsMap.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
          const rawLevel = cloudPub
            ? Math.max(1, Number(cloudPub.level) || 1)
            : Math.max(1, sp?.level || 1);
          const rawXp = cloudPub
            ? Math.max(1, Number(cloudPub.xp) || 1)
            : Math.max(1, sp?.xp || 1);
          const finalXp = Math.max(rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);
          const finalLevel = Math.max(rawLevel, Math.floor(finalXp / 100) + 1);
          const plan =
            cloudPub?.plan === 'pro' || cloudPub?.plan === 'premium' || cloudPub?.plan === 'free'
              ? cloudPub.plan
              : sp?.plan || 'free';
          const finalPoints =
            cloudPub && typeof cloudPub.points === 'number'
              ? Math.max(0, Math.floor(cloudPub.points))
              : Math.max(0, sp?.points || 0);

          setProfile({
            id: sp?.id || cloudPub?.uid || targetUserId,
            username: cloudPub?.username || sp?.username || 'Member',
            displayName: cloudPub?.displayName || sp?.displayName || '',
            avatarUrl: cloudPub?.avatarUrl || sp?.avatarUrl || '',
            xp: finalXp,
            level: finalLevel,
            points: finalPoints,
            plan,
            role: cloudPub?.role || sp?.role || 'user',
            nameColor: cloudPub?.nameColor || sp?.nameColor || '#E2E8F0',
            badge: cloudPub?.badge ?? sp?.badge ?? '',
            bio: cloudPub?.bio || sp?.bio || '',
            createdAt: cloudPub?.createdAt || sp?.createdAt || new Date().toISOString(),
          });
          setStats({
            uploadsCount: Math.max(
              0,
              mergedUploads.length,
              (serverOk ? serverRes.uploadsCount : 0) || 0,
              cloudPub?.uploadsCount || 0
            ),
            totalLikes: Math.max(0, (serverOk ? serverRes.totalLikes : 0) || 0, cloudPub?.totalLikes || 0),
            totalSales: serverOk ? serverRes.totalSales : 0,
            uploads: mergedUploads,
          });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [isMe, targetUserId, user]);

  const shownName = profile.displayName || profile.username;
  const xpInLevel = profile.xp % 100;
  const xpToNext = 100 - xpInLevel;
  const joinedLabel = (() => {
    const d = new Date(profile.createdAt);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(lang === 'ar' ? 'ar' : 'en-US', {
      month: 'long',
      year: 'numeric',
    });
  })();

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-5 px-4 py-6">
        <div className="sd-shimmer h-80 rounded-[24px]" />
        <div className="sd-shimmer h-36 rounded-[20px]" />
      </div>
    );
  }

  if (err) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <p className="text-sm font-bold text-red-400">{err}</p>
        {onBack && (
          <button type="button" onClick={onBack} className="mt-4 text-sm font-bold text-[#14C8A5] hover:underline">
            ← {lang === 'ar' ? 'رجوع' : 'Back'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6 px-4 py-6">
      {!isMe && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="sd-press inline-flex items-center gap-1.5 text-sm font-semibold text-slate-400 hover:text-[#14C8A5]"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          {lang === 'ar' ? 'رجوع' : 'Back'}
        </button>
      )}

      {/* Main Profile Card matching screenshot */}
      <div className="overflow-hidden rounded-[24px] border border-slate-200 bg-white dark:border-slate-700/70 dark:bg-[#192231]">
        <div className="px-6 pb-6 pt-7 text-center">
          {/* Large centered avatar with overlapping level badge */}
          <div className="relative mx-auto flex h-32 w-32 items-center justify-center">
            <div className="flex h-32 w-32 items-center justify-center rounded-full border-2 border-slate-400/70 bg-[#1B2433] p-1.5 dark:border-slate-400/60">
              <UserAvatar
                name={shownName}
                avatarUrl={profile.avatarUrl}
                sizeClass="h-full w-full text-4xl"
                className="border border-slate-600/60"
              />
            </div>
            <span className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#192231] bg-slate-300 text-sm font-extrabold text-slate-900 shadow">
              {profile.level}
            </span>
          </div>

          {/* Display Name / Username & Join date */}
          <h1 className="mt-5 flex items-center justify-center gap-2 font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            <span
              key={profile.nameColor}
              className={getNameTextClass(profile.nameColor)}
              style={getNameTextStyle(profile.nameColor)}
            >
              {shownName}
            </span>
            <ProfileBadgeIcon badge={profile.badge} className="h-6 w-6" />
          </h1>
          {profile.displayName && (
            <p className="mt-0.5 text-xs font-semibold text-slate-400">@{profile.username}</p>
          )}
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
            <Calendar className="h-4 w-4" />
            {lang === 'ar' ? `انضم في ${joinedLabel}` : `Joined ${joinedLabel}`}
          </p>

          {profile.bio && (
            <p className="mx-auto mt-2 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              {profile.bio}
            </p>
          )}

          {/* Level & XP Progress */}
          <div className="mx-auto mt-6 max-w-xs text-left rtl:text-right">
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="text-slate-900 dark:text-white">
                {lang === 'ar' ? `المستوى ${profile.level}` : `Level ${profile.level}`}
              </span>
              <span className="text-slate-500 dark:text-slate-300">
                {profile.xp.toLocaleString()} XP
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#14C8A5] transition-all duration-500"
                style={{ width: `${Math.max(4, xpInLevel)}%` }}
              />
            </div>
            <p className="mt-1.5 text-right text-xs font-medium text-slate-500 dark:text-slate-400 rtl:text-left">
              {lang === 'ar'
                ? `${xpToNext} XP للمستوى التالي`
                : `${xpToNext} XP to next level`}
            </p>
          </div>
        </div>

        {/* 3-Column Stats Grid */}
        <div className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 dark:divide-slate-700/70 dark:border-slate-700/70 rtl:divide-x-reverse">
          <div className="flex flex-col items-center justify-center px-2 py-5">
            <Gamepad2 className="h-5 w-5 text-[#14C8A5]" />
            <span className="mt-1.5 font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {stats.uploadsCount}
            </span>
            <span className="mt-0.5 text-[11px] font-bold tracking-widest text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'المرفوعة' : 'UPLOADS'}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center px-2 py-5">
            <Heart className="h-5 w-5 text-rose-500" />
            <span className="mt-1.5 font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {stats.totalLikes}
            </span>
            <span className="mt-0.5 text-[11px] font-bold tracking-widest text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'الإعجابات' : 'LIKES'}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center px-2 py-5">
            <Coins className="h-5 w-5 text-[#F5B942]" />
            <span className="mt-1.5 font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {profile.points}
            </span>
            <span className="mt-0.5 text-[11px] font-bold tracking-widest text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'النقاط' : 'POINTS'}
            </span>
          </div>
        </div>

        {/* Action Row: Edit Profile + Logout (only on own profile) */}
        {isMe && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-700/70">
            <button
              type="button"
              onClick={onEditProfile}
              className="sd-press inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-transparent px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-500/70 dark:text-white dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
              {lang === 'ar' ? 'تعديل الملف' : 'Edit Profile'}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="sd-press inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 px-4 py-2.5 text-xs font-bold text-red-400 hover:bg-red-500/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              {lang === 'ar' ? 'تسجيل الخروج' : 'Log out'}
            </button>
          </div>
        )}
      </div>

      {/* Upload History section matching screenshot */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold text-slate-900 dark:text-white">
            <span className="h-6 w-1.5 rounded-full bg-[#14C8A5]" />
            {lang === 'ar' ? 'سجل الرفع' : 'Upload History'}
          </h2>
          {stats.totalSales > 0 && (
            <span className="text-xs font-bold text-[#14C8A5]">
              {stats.totalSales} {lang === 'ar' ? 'إجمالي المبيعات' : 'total sales'}
            </span>
          )}
        </div>

        {stats.uploads.length === 0 ? (
          <div className="rounded-[20px] border border-slate-200 bg-white px-6 py-12 text-center text-sm font-medium text-slate-500 dark:border-slate-700/70 dark:bg-[#192231] dark:text-slate-400">
            {lang === 'ar' ? 'لا توجد حسابات مرفوعة بعد.' : 'No uploads yet.'}
          </div>
        ) : (
          <div className="space-y-3">
            {stats.uploads.map((drop) => (
              <button
                key={drop.id}
                type="button"
                onClick={() => onOpenDrop?.(drop)}
                className="sd-press flex w-full items-center justify-between gap-3 rounded-[20px] border border-slate-200 bg-white p-4 text-left hover:border-[#14C8A5]/60 dark:border-slate-700/70 dark:bg-[#192231] rtl:text-right"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate font-display text-base font-extrabold text-slate-900 dark:text-white">
                      {drop.title}
                    </p>
                    {drop.steamVerified && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 text-rose-400">
                      <Heart className="h-3.5 w-3.5" /> {drop.likesCount}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#14C8A5]">
                      <Users className="h-3.5 w-3.5" /> {drop.salesCount ?? 0}{' '}
                      {lang === 'ar' ? 'مبيعات' : 'sales'}
                    </span>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                    drop.access === 'vip'
                      ? 'bg-[#F5B942]/15 text-[#F5B942]'
                      : drop.pointsCost > 0
                      ? 'bg-sky-500/15 text-sky-400'
                      : 'bg-emerald-500/15 text-emerald-400'
                  }`}
                >
                  {drop.access === 'vip'
                    ? 'VIP'
                    : drop.pointsCost > 0
                    ? `${drop.pointsCost} pts`
                    : lang === 'ar'
                    ? 'مجاني'
                    : 'Free'}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
