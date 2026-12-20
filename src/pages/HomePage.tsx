import { useEffect, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Users,
  ShieldCheck,
  Send,
  Megaphone,
  AlertTriangle,
  Crown,
  ArrowRight,
  Gamepad2,
  X,
} from 'lucide-react';
import { AppPage, AuthUser, DropItem, Lang } from '../types/steamdrop';
import { TRANSLATIONS } from '../i18n/translations';
import { DropCard } from '../components/DropCard';
import { TELEGRAM_URL, TELEGRAM_HANDLE } from '../lib/api';
import { isOwnerEmail } from '../lib/firebase';
import { ProfileBadgeIcon, UserAvatar, getNameTextClass, getNameTextStyle } from '../lib/nameStyles';

interface HomePageProps {
  mode?: 'home' | 'browse';
  initialQuery?: string;
  user: AuthUser;
  drops: DropItem[];
  lang: Lang;
  totalMembers: number;
  loading: boolean;
  announcement?: string;
  announcementImageUrl?: string;
  maintenanceMode?: boolean;
  onSearch: (q: string, filter: 'all' | 'free' | 'points' | 'vip') => void;
  onOpenDrop: (id: string) => void;
  onOpenProfile?: (userId: string) => void;
  onNavigate: (page: AppPage) => void;
}

function WheelEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="wheelGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#F5B942" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="23" fill="url(#wheelGlow)" />
      <g className="sd-spin-slow origin-center" style={{ transformOrigin: '24px 24px' }}>
        <circle cx="24" cy="24" r="16" fill="#0F1C2E" stroke="#F5B942" strokeWidth="2.5" />
        <path d="M24 24 L24 9 A15 15 0 0 1 39 24 Z" fill="#14C8A5" opacity="0.9" />
        <path d="M24 24 L39 24 A15 15 0 0 1 24 39 Z" fill="#F5B942" opacity="0.9" />
        <path d="M24 24 L24 39 A15 15 0 0 1 9 24 Z" fill="#38BDF8" opacity="0.9" />
        <path d="M24 24 L9 24 A15 15 0 0 1 24 9 Z" fill="#FBBF24" opacity="0.85" />
        <circle cx="24" cy="24" r="15" fill="none" stroke="#FDE68A" strokeWidth="1.5" />
      </g>
      <polygon points="24,4 21,10 27,10" fill="#FDE68A" />
      <circle cx="24" cy="24" r="4.5" fill="#0A1422" stroke="#FDE68A" strokeWidth="2" />
    </svg>
  );
}

function StoreEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="bagGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#14C8A5" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <path d="M17 17v-3a7 7 0 0 1 14 0v3" fill="none" stroke="#7DD3FC" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="11" y="16" width="26" height="22" rx="5" fill="#0E2036" stroke="url(#bagGrad)" strokeWidth="2.2" />
      <rect x="17" y="22" width="14" height="10" rx="2.5" fill="url(#bagGrad)" opacity="0.3" />
      <path d="M21 27h6M24 24v6" stroke="#5EEAD4" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function TrophyEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="goldTrophy" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <path d="M16 12h16v10a8 8 0 0 1-16 0V12Z" fill="url(#goldTrophy)" />
      <path d="M16 15H11a3 3 0 0 0 0 6h5M32 15h5a3 3 0 0 1 0 6h-5" fill="none" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M24 30v6M17 38h14" stroke="#FDE68A" strokeWidth="2.5" strokeLinecap="round" />
      <polygon points="24,15 25.4,18.2 28.8,18.5 26.2,20.7 27,24 24,22.2 21,24 21.8,20.7 19.2,18.5 22.6,18.2" fill="#0B1422" opacity="0.65" />
    </svg>
  );
}

function GiftEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect x="11" y="21" width="26" height="17" rx="3.5" fill="#0E2532" stroke="#14C8A5" strokeWidth="2.2" />
      <rect x="9" y="16" width="30" height="6" rx="2.5" fill="#14C8A5" opacity="0.88" />
      <path d="M24 16v22" stroke="#F5B942" strokeWidth="3" />
      <path d="M24 16c-3-4-8-4-8-1s4 1 8 1ZM24 16c3-4 8-4 8-1s-4 1-8 1Z" fill="none" stroke="#FDE68A" strokeWidth="2" />
    </svg>
  );
}

function CrownEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="crownGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#F5B942" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
      </defs>
      <path d="M9 32L12 16l8 7 4-9 4 9 8-7 3 16H9Z" fill="url(#crownGold)" stroke="#FEF08A" strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="10" y="34" width="28" height="3.5" rx="1.75" fill="#F5B942" />
      <circle cx="24" cy="12" r="2" fill="#FEF08A" />
      <circle cx="12" cy="14" r="1.8" fill="#FEF08A" />
      <circle cx="36" cy="14" r="1.8" fill="#FEF08A" />
    </svg>
  );
}

function AdminShieldEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="shieldEdge" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#14C8A5" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <path d="M24 8l13 5v10c0 8.5-5.5 14.5-13 17-7.5-2.5-13-8.5-13-17V13l13-5Z" fill="#0E2036" stroke="url(#shieldEdge)" strokeWidth="2.4" />
      <circle cx="21.5" cy="22.5" r="4" fill="none" stroke="#F5B942" strokeWidth="2.2" />
      <path d="M24.5 25.5L30 31M27.5 28.5l2-2" stroke="#F5B942" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function MessagesEmblem({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        d="M11 14a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H21l-7 5v-5h1a4 4 0 0 1-4-4V14Z"
        fill="#0E2036"
        stroke="#38BDF8"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="21" r="1.8" fill="#14C8A5" />
      <circle cx="24" cy="21" r="1.8" fill="#14C8A5" />
      <circle cx="29" cy="21" r="1.8" fill="#14C8A5" />
    </svg>
  );
}

export function HomePage({
  mode = 'home',
  initialQuery = '',
  user,
  drops,
  lang,
  totalMembers,
  loading,
  announcement,
  announcementImageUrl,
  maintenanceMode,
  onSearch,
  onOpenDrop,
  onOpenProfile,
  onNavigate,
}: HomePageProps) {
  const t = TRANSLATIONS[lang];
  const ar = lang === 'ar';
  const [query, setQuery] = useState(initialQuery);
  const [activeQuery, setActiveQuery] = useState(initialQuery.trim());
  const [filter, setFilter] = useState<'all' | 'free' | 'points' | 'vip'>('all');
  const resultsRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const firstMountRef = useRef(true);
  const isBrowse = mode === 'browse';
  const isAdmin = isOwnerEmail(user.email);
  const xpInLevel = user.xp % 100;
  const shownName = user.displayName || user.username;
  const planBadgeText =
    user.plan === 'pro'
      ? ar
        ? 'عضو PRO'
        : 'PRO MEMBER'
      : user.plan === 'premium'
      ? 'PREMIUM'
      : ar
      ? 'عضو مجاني'
      : 'FREE MEMBER';

  useEffect(() => {
    if (initialQuery.trim()) {
      setQuery(initialQuery);
      setActiveQuery(initialQuery.trim());
      onSearch(initialQuery, filter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveQuery(query.trim());
      onSearch(query, filter);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, filter, onSearch]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(query.trim());
    onSearch(query, filter);
    if (!isBrowse) {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleClearSearch = () => {
    setQuery('');
    setActiveQuery('');
    onSearch('', filter);
  };

  const handleFilter = (next: 'all' | 'free' | 'points' | 'vip') => {
    setFilter(next);
  };

  const quickTiles: Array<{
    id: AppPage;
    label: string;
    emblem: React.ReactNode;
  }> = [
    { id: 'wheel', label: t.luckyWheel, emblem: <WheelEmblem className="h-10 w-10" /> },
    { id: 'store', label: t.store, emblem: <StoreEmblem className="h-10 w-10" /> },
    { id: 'leaderboard', label: t.leaderboard, emblem: <TrophyEmblem className="h-10 w-10" /> },
    { id: 'giveaways', label: t.giveaways, emblem: <GiftEmblem className="h-10 w-10" /> },
    { id: 'premium', label: 'VIP / Pro', emblem: <CrownEmblem className="h-10 w-10" /> },
    ...(isAdmin
      ? [
          {
            id: 'admin' as AppPage,
            label: ar ? 'لوحة الأدمن' : 'Admin Panel',
            emblem: <AdminShieldEmblem className="h-10 w-10" />,
          },
        ]
      : [
          {
            id: 'messages' as AppPage,
            label: t.messages,
            emblem: <MessagesEmblem className="h-10 w-10" />,
          },
        ]),
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-3.5 pb-8 pt-3 sm:px-6 lg:max-w-6xl lg:space-y-6 lg:pt-5 xl:max-w-7xl">
      {!isBrowse && (
        <>
          {/* Centered SteamDrop Brand Crest matching mockup */}
          <div className="sd-fade-up flex items-center justify-center gap-2 pt-0.5 sm:hidden">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/35 shadow-[0_0_14px_rgba(20,200,165,0.25)]">
              <Gamepad2 className="h-4 w-4" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-[#14C8A5]">
              Steam <span className="text-[#14C8A5] dark:text-white">Family</span>
            </span>
          </div>

      {/* Top Dashboard Split: stacked on mobile, crisp Hero (8 cols) + Member Card (4 cols) side-by-side on PC */}
      <div className="grid gap-4 lg:grid-cols-12 lg:items-stretch lg:gap-6">
        {/* User Status Card: top on mobile, right panel on PC */}
        <div
          className="sd-fade-up sd-glass order-1 flex flex-col justify-between rounded-[22px] border border-slate-200 bg-white p-3.5 text-start shadow-sm dark:border-[#243B55] sm:p-4 lg:order-2 lg:col-span-4 lg:p-6"
          style={{ animationDelay: '35ms' }}
        >
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="sd-press w-full text-start"
          >
            <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-start lg:gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative shrink-0">
                  <div className="rounded-full p-0.5 ring-2 ring-[#14C8A5]/75 shadow-[0_0_16px_rgba(20,200,165,0.3)]">
                    <UserAvatar name={shownName} avatarUrl={user.avatarUrl} sizeClass="h-12 w-12 lg:h-14 lg:w-14 text-base" />
                  </div>
                  <span className="absolute -bottom-1 start-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#F5B942] px-2 py-0.5 text-[9px] font-black text-[#0B1120] shadow rtl:translate-x-1/2">
                    Lv {user.level}
                  </span>
                </div>

                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate font-display text-base font-extrabold text-slate-900 dark:text-white lg:text-lg">
                    <span
                      key={user.nameColor}
                      className={`truncate ${getNameTextClass(user.nameColor)}`}
                      style={getNameTextStyle(user.nameColor)}
                    >
                      {shownName}
                    </span>
                    {user.plan !== 'free' ? (
                      <Crown className="h-4 w-4 shrink-0 text-[#F5B942]" />
                    ) : (
                      <ProfileBadgeIcon badge={user.badge} className="h-4 w-4 shrink-0" />
                    )}
                  </p>
                  <p className="mt-0.5 font-mono text-base font-black text-[#D97706] dark:text-[#F5B942] tabular-nums lg:text-lg">
                    {user.points.toLocaleString()} pts
                  </p>
                </div>
              </div>

              <div className="shrink-0 text-end lg:w-full lg:text-start">
                <div className="flex items-center justify-end lg:justify-between">
                  <span
                    className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider ${
                      user.plan !== 'free'
                        ? 'border-[#F5B942]/50 bg-[#F5B942]/12 text-[#F5B942]'
                        : 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                    }`}
                  >
                    {planBadgeText}
                  </span>
                  <span className="hidden text-[11px] font-semibold text-slate-400 lg:inline">
                    {xpInLevel}/100 XP
                  </span>
                </div>
                <p className="mt-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums lg:hidden">
                  {xpInLevel}/100 XP {ar ? `للمستوى ${user.level + 1}` : `to Level ${user.level + 1}`}
                </p>
                <div className="ms-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 sm:w-32 lg:ms-0 lg:mt-2 lg:h-2 lg:w-full">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#14C8A5] to-[#38BDF8] shadow-[0_0_8px_rgba(20,200,165,0.65)] transition-all duration-500"
                    style={{ width: `${Math.max(6, xpInLevel)}%` }}
                  />
                </div>
              </div>
            </div>
          </button>

          {/* Desktop Quick Account Actions */}
          <div className="mt-5 hidden grid-cols-2 gap-2 border-t border-slate-200/70 pt-4 dark:border-[#1E334D] lg:grid">
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="sd-press rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#14C8A5]/50 hover:text-[#14C8A5] dark:border-[#243B55] dark:bg-[#0D1A2B] dark:text-slate-200"
            >
              {t.viewProfile}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('store')}
              className="sd-press rounded-xl border border-[#14C8A5]/35 bg-[#14C8A5]/10 px-3 py-2 text-xs font-bold text-[#0EA587] hover:bg-[#14C8A5]/20 dark:text-[#14C8A5]"
            >
              {t.store}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('giveaways')}
              className="sd-press rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#14C8A5]/50 hover:text-[#14C8A5] dark:border-[#243B55] dark:bg-[#0D1A2B] dark:text-slate-200"
            >
              {t.giveaways}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="sd-press rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#F5B942]/50 hover:text-[#F5B942] dark:border-[#243B55] dark:bg-[#0D1A2B] dark:text-slate-200"
            >
              {t.leaderboard}
            </button>
          </div>
        </div>

        {/* Main Glowing Hero Card */}
        <section
          className="sd-fade-up sd-glass-teal order-2 relative overflow-hidden rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm dark:border-[#14C8A5]/30 md:p-7 lg:order-1 lg:col-span-8 lg:p-8"
          style={{ animationDelay: '70ms' }}
        >
          <div className="pointer-events-none absolute -top-24 start-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-[#14C8A5]/12 blur-3xl rtl:translate-x-1/2" />

          <div className="relative space-y-4 text-center lg:text-start">
            {/* Member count pill with subtle teal pulse waves */}
            <div className="flex items-center justify-center gap-2 lg:justify-start">
              <span className="hidden h-px w-8 bg-gradient-to-r from-transparent to-[#14C8A5]/70 sm:block lg:hidden" />
              <div className="inline-flex items-center gap-2 rounded-full border border-[#14C8A5]/35 bg-[#14C8A5]/10 px-3.5 py-1 text-xs font-bold text-[#0EA587] dark:text-[#7CEAD4]">
                <Users className="h-3.5 w-3.5 text-[#14C8A5]" />
                <span className="tabular-nums">
                  {totalMembers.toLocaleString()} {ar ? 'عضو مسجل' : 'Registered Members'}
                </span>
              </div>
              <svg viewBox="0 0 36 16" className="h-4 w-9 text-[#14C8A5]/80" fill="none" aria-hidden="true">
                <path
                  d="M1 8h8l3-5 4 10 3-5h16"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <h1 className="font-display text-balance text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
              {t.welcomePrefix} <span className="text-[#14C8A5]">{t.brand}</span>
            </h1>
            <p className="mx-auto max-w-xl text-xs leading-relaxed text-slate-600 dark:text-slate-300 sm:text-sm lg:mx-0">
              {t.heroDesc}
            </p>

            {/* Primary glowing action + dual quick buttons */}
            <div className="mx-auto max-w-xl space-y-2.5 pt-1 lg:mx-0 lg:max-w-none">
              <button
                type="button"
                onClick={() => onNavigate('submit')}
                className="sd-press sd-sheen flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#14C8A5] to-[#0EA587] px-5 py-3 text-sm font-extrabold text-[#07101C] shadow-[0_6px_26px_rgba(20,200,165,0.32)] hover:brightness-105"
              >
                <Plus className="h-4 w-4 stroke-[2.5]" />
                {t.submitAccount}
              </button>

              {/* Dual action buttons: Lucky Wheel & Telegram */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('wheel')}
                  className="sd-press flex items-center gap-2.5 rounded-2xl border border-[#F5B942]/40 bg-gradient-to-br from-[#F5B942]/16 to-[#F5B942]/5 px-3 py-2.5 text-start hover:border-[#F5B942]/70"
                >
                  <WheelEmblem className="h-9 w-9 shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-slate-900 dark:text-[#FDE68A] sm:text-sm">
                      {t.luckyWheel}
                    </p>
                    <p className="truncate text-[10px] font-semibold text-slate-500 dark:text-[#F5B942]/80">
                      {ar ? 'إعلانات وعجلة الحظ' : 'Ads & Lucky Wheel'}
                    </p>
                  </div>
                </button>

                <a
                  href={TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sd-press flex items-center gap-2.5 rounded-2xl border border-sky-400/40 bg-gradient-to-br from-sky-500/16 to-sky-500/5 px-3 py-2.5 text-start hover:border-sky-400/70"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/35">
                    <Send className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white sm:text-sm">
                      {TELEGRAM_HANDLE}
                    </p>
                    <p className="truncate text-[10px] font-semibold text-slate-500 dark:text-sky-300/80">
                      {ar ? 'طلبات تيليغرام' : 'Telegram orders'}
                    </p>
                  </div>
                </a>
              </div>

              {/* Integrated Search bar with PC Ctrl+K shortcut hint */}
              <form onSubmit={handleSubmitSearch} className="flex items-center gap-2 pt-0.5">
                <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-[#243B55] dark:bg-[#08121E]/90">
                  <Search className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="w-full bg-transparent text-xs outline-none sm:text-sm"
                  />
                  {!query && (
                    <kbd className="hidden shrink-0 rounded-md border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 dark:border-slate-700 dark:bg-slate-800/80 lg:inline-flex">
                      Ctrl+K
                    </kbd>
                  )}
                  {query && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="Clear search"
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="sd-press shrink-0 rounded-xl border border-slate-300 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 dark:border-[#2A4362] dark:bg-[#17283D] dark:hover:bg-[#1E3550] sm:px-5 sm:text-sm"
                >
                  {t.searchBtn}
                </button>
              </form>
            </div>
          </div>
        </section>
      </div>

      {maintenanceMode && (
        <div className="sd-fade-up flex items-center gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {ar
              ? 'الموقع في وضع الصيانة المؤقتة — قد تتأخر بعض العمليات.'
              : 'Maintenance mode is currently active — some actions may be delayed.'}
          </span>
        </div>
      )}

      {(announcement || announcementImageUrl) && (
        <div
          className={`sd-fade-up relative flex items-center gap-3 overflow-hidden rounded-2xl border border-[#14C8A5]/40 px-4 py-3.5 text-sm font-bold ${
            announcementImageUrl ? 'min-h-[72px] text-white' : 'bg-[#14C8A5]/10 text-[#14C8A5]'
          }`}
        >
          {announcementImageUrl && (
            <>
              <img
                src={announcementImageUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0B1120]/85 via-[#0B1120]/70 to-[#0B1120]/55" />
            </>
          )}
          <Megaphone className="relative z-10 h-4 w-4 shrink-0 text-[#14C8A5]" />
          {announcement && <span className="relative z-10 drop-shadow-sm">{announcement}</span>}
        </div>
      )}

      {/* Quick Action Tiles: 3x2 on mobile/tablet, sleek 6-across row on desktop */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5 lg:grid-cols-6 lg:gap-4">
        {quickTiles.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            style={{ animationDelay: `${110 + idx * 45}ms` }}
            className="sd-press sd-fade-up sd-glass group flex min-h-[96px] flex-col items-center justify-center gap-2 rounded-[18px] border border-slate-200 bg-white px-2 py-3 text-center shadow-sm hover:-translate-y-0.5 hover:border-[#14C8A5]/50 dark:border-[#243B55] sm:min-h-[108px] lg:min-h-[116px]"
          >
            <div className="sd-float-gentle transition-transform duration-200 group-hover:scale-110">
              {item.emblem}
            </div>
            <span className="max-w-full truncate text-[11px] font-extrabold text-slate-800 dark:text-slate-100 sm:text-xs">
              {item.label}
            </span>
          </button>
        ))}
      </div>
        </>
      )}

      {isBrowse && (
        <div className="sd-fade-up sd-glass-teal space-y-3 rounded-[22px] border border-slate-200 bg-white p-4 dark:border-[#14C8A5]/30 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              {t.exploreAccounts}
            </h1>
            <button
              type="button"
              onClick={() => onNavigate('submit')}
              className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-[#14C8A5] px-3 py-1.5 text-xs font-extrabold text-[#07101C]"
            >
              <Plus className="h-3.5 w-3.5" />
              {t.submitAccount}
            </button>
          </div>
          <form onSubmit={handleSubmitSearch} className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-[#243B55] dark:bg-[#08121E]/90">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full bg-transparent text-xs outline-none sm:text-sm"
              />
              {query && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search"
                  className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="sd-press shrink-0 rounded-xl bg-[#14C8A5] px-4 py-2.5 text-xs font-extrabold text-[#07101C] sm:px-5 sm:text-sm"
            >
              {t.searchBtn}
            </button>
          </form>
        </div>
      )}

      {/* Latest Steam Accounts Feed */}
      <section ref={resultsRef} className="sd-fade-up scroll-mt-16 space-y-3.5" style={{ animationDelay: '240ms' }}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white sm:text-2xl">
            {activeQuery
              ? ar
                ? `نتائج البحث عن "${activeQuery}" (${drops.length})`
                : `Results for "${activeQuery}" (${drops.length})`
              : ar
              ? 'أحدث حسابات ستيم'
              : 'Latest Steam Accounts'}
          </h2>
          {activeQuery ? (
            <button
              type="button"
              onClick={handleClearSearch}
              className="inline-flex items-center gap-1 text-xs font-extrabold text-rose-400 hover:underline sm:text-sm"
            >
              <X className="h-3.5 w-3.5" />
              {ar ? 'مسح البحث' : 'Clear search'}
            </button>
          ) : (
            !isBrowse && (
              <button
                type="button"
                onClick={() => onNavigate('browse')}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-[#14C8A5] hover:underline sm:text-sm"
              >
                {ar ? 'تصفح الكل' : 'Explore All'}
                <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </button>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: ar ? 'الكل' : 'All' },
              { id: 'free', label: ar ? 'مجاني' : 'Free' },
              { id: 'points', label: ar ? 'نقاط' : 'Points' },
              { id: 'vip', label: 'VIP' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleFilter(tab.id)}
              className={`sd-press rounded-full border px-3.5 py-1 text-xs font-bold transition-colors ${
                filter === tab.id
                  ? 'border-[#14C8A5] bg-[#14C8A5]/15 text-[#0EA587] shadow-[0_0_12px_rgba(20,200,165,0.25)] dark:text-[#14C8A5]'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-[#243B55] dark:bg-[#0E1A2B] dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="sd-shimmer h-44 rounded-[20px]" />
            ))}
          </div>
        ) : drops.length === 0 ? (
          <div className="sd-glass rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm dark:border-[#243B55]">
            <div className="flex items-start gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#14C8A5]/35 bg-[#14C8A5]/10 text-[#14C8A5] shadow-[0_0_18px_rgba(20,200,165,0.18)]">
                {activeQuery ? <Search className="h-7 w-7" /> : <ShieldCheck className="h-7 w-7" />}
              </div>
              <div className="min-w-0 flex-1 text-start">
                <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {activeQuery
                    ? ar
                      ? `لا توجد نتائج مطابقة لـ "${activeQuery}"`
                      : `No results matching "${activeQuery}"`
                    : filter === 'points'
                    ? ar
                      ? 'لا توجد حسابات معروضة بالنقاط بعد'
                      : 'No Points Accounts Listed Yet'
                    : filter === 'free'
                    ? ar
                      ? 'لا توجد حسابات مجانية بعد'
                      : 'No Free Accounts Listed Yet'
                    : filter === 'vip'
                    ? ar
                      ? 'لا توجد حسابات VIP بعد'
                      : 'No VIP Accounts Listed Yet'
                    : ar
                    ? 'لا توجد حسابات منشورة بعد'
                    : 'No Steam Accounts Listed Yet'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {activeQuery
                    ? ar
                      ? 'جرّب البحث باسم لعبة مختلفة أو اسم حساب آخر، أو امسح البحث لعرض جميع الحسابات.'
                      : 'Try another game title or account name, or clear the search to see all listings.'
                    : filter === 'points'
                    ? ar
                      ? 'لا نضيف أي حسابات وهمية. انشر حساباً واختر "للبيع بنقاط" ليظهر هنا فوراً ويكسبك نقاطاً + 20 XP.'
                      : 'No fake listings are added. Submit an account set to "Sell for Points" and it will appear here right away.'
                    : ar
                    ? 'لا نضيف أي حساب وهمي. اضغط على نشر حساب وانشر حسابك الموثق ليظهر هنا فوراً!'
                    : 'No fake accounts allowed. Submit a verified Steam account and it will appear here instantly!'}
                </p>
              </div>
            </div>
            {activeQuery ? (
              <button
                type="button"
                onClick={handleClearSearch}
                className="sd-press mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-100 px-5 py-3 text-sm font-extrabold text-slate-800 hover:bg-slate-200 dark:border-[#243B55] dark:bg-[#132238] dark:text-white dark:hover:bg-[#1A2F4C]"
              >
                <X className="h-4 w-4" />
                {ar ? 'إظهار جميع الحسابات' : 'Show All Accounts'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('submit')}
                className="sd-press sd-sheen mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#14C8A5] to-[#0EA587] px-5 py-3 text-sm font-extrabold text-[#07101C] shadow-[0_4px_20px_rgba(20,200,165,0.28)] hover:brightness-105"
              >
                <Plus className="h-4 w-4 stroke-[2.5]" />
                {t.uploadAccount} (+50 XP)
              </button>
            )}
          </div>
        ) : (
          <div className="grid items-stretch gap-4 md:grid-cols-2 lg:grid-cols-3">
            {drops.map((drop, i) => (
              <div key={drop.id} className="sd-fade-up h-full min-w-0" style={{ animationDelay: `${i * 50}ms` }}>
                <DropCard drop={drop} onOpen={onOpenDrop} onOpenProfile={onOpenProfile} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
