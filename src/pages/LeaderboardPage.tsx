import { useEffect, useState } from 'react';
import { Crown, Medal, Shield, Star } from 'lucide-react';
import { Lang, LeaderboardEntry } from '../types/steamdrop';
import { apiRequest } from '../lib/api';
import { auth, loadPublicProfilesFromFirestore } from '../lib/firebase';
import { ProfileBadgeIcon, UserAvatar, getNameTextClass, getNameTextStyle } from '../lib/nameStyles';

interface LeaderboardPageProps {
  lang?: Lang;
  onOpenProfile?: (userId: string) => void;
}

export function LeaderboardPage({ lang = 'en', onOpenProfile }: LeaderboardPageProps) {
  const [top10, setTop10] = useState<LeaderboardEntry[]>([]);
  const [me, setMe] = useState<{
    rank: number;
    id: string;
    username: string;
    displayName?: string;
    avatarUrl?: string;
    xp: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{
        top10: LeaderboardEntry[];
        myPosition: {
          rank: number;
          id: string;
          username: string;
          displayName?: string;
          avatarUrl?: string;
          xp: number;
        } | null;
      }>('/api/leaderboard').catch(() => ({ top10: [] as LeaderboardEntry[], myPosition: null })),
      loadPublicProfilesFromFirestore().catch(() => ({})),
    ])
      .then(([data, cloudProfiles]) => {
        if (!active) return;
        const mergedMap = new Map<string, LeaderboardEntry>();
        for (const entry of data.top10 || []) {
          mergedMap.set(entry.id, { ...entry });
        }
        for (const [uid, cp] of Object.entries(cloudProfiles)) {
          const cpLevel = Math.max(1, cp.level || 1);
          const cpXp = Math.max(1, cp.xp || 1, cpLevel > 1 ? (cpLevel - 1) * 100 : 1);
          const existing = mergedMap.get(uid);
          if (!existing) {
            mergedMap.set(uid, {
              rank: 0,
              id: uid,
              username: cp.username || 'Member',
              displayName: cp.displayName || '',
              avatarUrl: cp.avatarUrl || '',
              xp: cpXp,
              level: Math.max(cpLevel, Math.floor(cpXp / 100) + 1),
              plan: cp.plan || 'free',
              role: cp.role || 'user',
              nameColor: cp.nameColor || '#E2E8F0',
              badge: cp.badge || '',
            });
          } else {
            const bestXp = Math.max(existing.xp || 1, cpXp);
            const bestLevel = Math.max(existing.level || 1, cpLevel, Math.floor(bestXp / 100) + 1);
            mergedMap.set(uid, {
              ...existing,
              xp: bestXp,
              level: bestLevel,
              displayName: existing.displayName || cp.displayName || '',
              avatarUrl: existing.avatarUrl || cp.avatarUrl || '',
              nameColor:
                existing.nameColor && existing.nameColor !== '#E2E8F0'
                  ? existing.nameColor
                  : cp.nameColor || existing.nameColor,
              badge: existing.badge || cp.badge || '',
            });
          }
        }
        const sorted = Array.from(mergedMap.values())
          .sort((a, b) => b.xp - a.xp)
          .map((e, idx) => ({ ...e, rank: idx + 1 }));
        setTop10(sorted.slice(0, 10));

        const myUid = auth.currentUser?.uid || data.myPosition?.id;
        if (myUid) {
          const foundInSorted = sorted.find((e) => e.id === myUid);
          if (foundInSorted) {
            setMe({
              rank: foundInSorted.rank,
              id: foundInSorted.id,
              username: foundInSorted.username,
              displayName: foundInSorted.displayName,
              avatarUrl: foundInSorted.avatarUrl,
              xp: foundInSorted.xp,
            });
          } else {
            setMe(data.myPosition);
          }
        } else {
          setMe(data.myPosition);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
      <div className="text-center">
        <h1 className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">
          {lang === 'ar' ? 'لوحة المتصدرين' : 'Top 10 Leaderboard'}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {lang === 'ar'
            ? 'ترتيب حقيقي للمستخدمين المسجلين حسب الـ XP'
            : 'Real registered users ranked by total XP earned'}
        </p>
      </div>

      <div className="overflow-hidden rounded-[22px] border border-slate-200 bg-white dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 text-xs font-bold text-slate-500 dark:border-slate-700/70 dark:text-slate-400">
          <span className="flex items-center gap-6">
            <span>{lang === 'ar' ? 'الترتيب' : 'Rank'}</span>
            <span>{lang === 'ar' ? 'المستخدم' : 'User'}</span>
          </span>
          <span>XP</span>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="sd-shimmer h-12 rounded-xl" />
            ))}
          </div>
        ) : top10.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm font-medium text-slate-400">
            {lang === 'ar' ? 'لا يوجد مستخدمون في القائمة بعد.' : 'No ranked members yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700/50">
            {top10.map((entry) => {
              const shownName = entry.displayName || entry.username;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenProfile?.(entry.id)}
                  className="flex w-full items-center justify-between px-5 py-3.5 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="flex min-w-0 items-center gap-4">
                    <div className="flex w-9 shrink-0 items-center justify-center">
                      {entry.rank === 1 ? (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/20 text-amber-400 ring-1 ring-amber-400/40">
                          <Crown className="h-4 w-4" />
                        </span>
                      ) : entry.rank === 2 ? (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-400/20 text-slate-300 ring-1 ring-slate-400/40">
                          <Medal className="h-4 w-4" />
                        </span>
                      ) : entry.rank === 3 ? (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-500/20 text-orange-400 ring-1 ring-orange-400/40">
                          <Star className="h-4 w-4" />
                        </span>
                      ) : (
                        <span className="text-sm font-bold text-slate-400">#{entry.rank}</span>
                      )}
                    </div>

                    <UserAvatar
                      name={shownName}
                      avatarUrl={entry.avatarUrl}
                      sizeClass="h-10 w-10 text-xs"
                      className="border-2 border-slate-500/40"
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`truncate font-bold text-slate-900 dark:text-white ${getNameTextClass(entry.nameColor)}`}
                          style={getNameTextStyle(entry.nameColor)}
                        >
                          {shownName}
                        </span>
                        <ProfileBadgeIcon badge={entry.badge} className="h-4 w-4 shrink-0" />
                        {entry.role === 'admin' && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 ring-1 ring-amber-400/35">
                            <Shield className="h-2.5 w-2.5" /> ADMIN
                          </span>
                        )}
                        {entry.role === 'mod' && (
                          <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-400 ring-1 ring-sky-400/35">
                            <Shield className="h-2.5 w-2.5" /> MOD
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-semibold text-slate-400">Lv.{entry.level}</p>
                    </div>
                  </div>

                  <span className="shrink-0 font-mono text-sm font-bold text-[#14C8A5]">
                    {entry.xp.toLocaleString()}{' '}
                    <span className="text-xs font-normal text-slate-400">XP</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {me && (
          <button
            type="button"
            onClick={() => onOpenProfile?.(me.id)}
            className="block w-full border-t border-slate-200 bg-slate-100/70 text-start transition-colors hover:bg-slate-200/60 dark:border-slate-700 dark:bg-[#111827] dark:hover:bg-[#162033]"
          >
            <p className="py-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'مركزك' : 'Your Position'}
            </p>
            <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 dark:border-slate-700/60">
              <div className="flex items-center gap-4">
                <span className="w-9 text-center font-mono text-sm font-extrabold text-[#14C8A5]">
                  #{me.rank}
                </span>
                <UserAvatar
                  name={me.displayName || me.username}
                  avatarUrl={me.avatarUrl}
                  sizeClass="h-9 w-9 text-xs"
                  className="border border-slate-500/40"
                />
                <span className="text-sm font-bold text-[#14C8A5]">
                  {me.displayName || me.username}{' '}
                  <span className="font-normal text-slate-400">
                    {lang === 'ar' ? '(أنت)' : '(you)'}
                  </span>
                </span>
              </div>
              <span className="font-mono text-sm font-bold text-[#14C8A5]">
                {me.xp.toLocaleString()} <span className="text-xs font-normal text-slate-400">XP</span>
              </span>
            </div>
          </button>
        )}
      </div>
    </div>
  );
}
