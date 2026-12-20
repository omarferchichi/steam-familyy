import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Crown,
  Palette,
  Award,
  Sparkles,
  Coins,
  ThumbsUp,
  MessageSquare,
  Lock,
  Gift,
  Send,
  Loader2,
  CheckCircle2,
  X,
  KeyRound,
} from 'lucide-react';
import { AuthUser, Lang } from '../types/steamdrop';
import { ApiError, apiRequest, TELEGRAM_URL, TELEGRAM_HANDLE } from '../lib/api';
import { isOwnerEmail } from '../lib/firebase';

interface CelebrationReward {
  rewardPlan: 'premium' | 'pro' | 'points';
  pointsBonus: number;
  durationDays: number;
}

const CONFETTI_PIECES = Array.from({ length: 24 }, (_, i) => {
  const colors = ['#14C8A5', '#F5B942', '#38BDF8', '#A78BFA', '#FB7185', '#4ADE80'];
  return {
    left: `${(i * 4.3 + 2) % 96}%`,
    color: colors[i % colors.length],
    delay: `${(i % 6) * 0.12}s`,
    size: i % 3 === 0 ? 'h-3 w-1.5' : 'h-2.5 w-2.5',
    rounded: i % 2 === 0 ? 'rounded-full' : 'rounded-sm',
  };
});

function RewardCelebrationModal({
  reward,
  lang,
  onClose,
  onEditProfile,
}: {
  reward: CelebrationReward;
  lang: Lang;
  onClose: () => void;
  onEditProfile: () => void;
}) {
  const [displayPts, setDisplayPts] = useState(0);

  useEffect(() => {
    if (reward.pointsBonus <= 0) {
      setDisplayPts(0);
      return;
    }
    const durationMs = 1150;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayPts(Math.round(reward.pointsBonus * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reward.pointsBonus]);

  const isPro = reward.rewardPlan === 'pro';
  const isPremium = reward.rewardPlan === 'premium';
  const accentColor = isPro
    ? 'text-[#F5B942]'
    : isPremium
    ? 'text-amber-400'
    : 'text-[#14C8A5]';
  const glowBg = isPro
    ? 'bg-[#F5B942]/30'
    : isPremium
    ? 'bg-amber-400/25'
    : 'bg-[#14C8A5]/30';
  const borderClass = isPro
    ? 'border-[#F5B942]/50'
    : isPremium
    ? 'border-amber-400/45'
    : 'border-[#14C8A5]/50';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`sd-pop-in relative w-full max-w-sm overflow-hidden rounded-[26px] border ${borderClass} bg-[#111827] p-6 text-center shadow-2xl`}
      >
        {/* Confetti burst */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-60 overflow-hidden">
          {CONFETTI_PIECES.map((p, idx) => (
            <span
              key={idx}
              className={`sd-confetti-piece absolute top-0 ${p.size} ${p.rounded}`}
              style={{
                left: p.left,
                backgroundColor: p.color,
                animationDelay: p.delay,
              }}
            />
          ))}
        </div>

        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute end-3.5 top-3.5 z-10 rounded-full p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Central glowing emblem */}
        <div className="relative mx-auto mb-4 flex h-24 w-24 items-center justify-center">
          <div className={`sd-glow-pulse absolute inset-0 rounded-full blur-2xl ${glowBg}`} />
          <div
            className={`relative flex h-20 w-20 items-center justify-center rounded-3xl border ${borderClass} bg-[#1E293B] shadow-lg`}
          >
            {isPro ? (
              <Crown className="h-10 w-10 text-[#F5B942]" />
            ) : isPremium ? (
              <BadgeCheck className="h-10 w-10 text-amber-400" />
            ) : (
              <Coins className="h-10 w-10 text-[#14C8A5]" />
            )}
          </div>
          {reward.pointsBonus > 0 && (
            <>
              <Sparkles className="sd-float-up absolute -start-3 top-2 h-5 w-5 text-[#F5B942]" />
              <Coins
                className="sd-float-up absolute -end-2 bottom-2 h-5 w-5 text-[#14C8A5]"
                style={{ animationDelay: '0.55s' }}
              />
            </>
          )}
        </div>

        <p className={`text-xs font-extrabold uppercase tracking-widest ${accentColor}`}>
          {lang === 'ar' ? 'تم التفعيل بنجاح' : 'Activation Complete'}
        </p>
        <h2 className="mt-1 font-display text-2xl font-extrabold text-white">
          {isPro
            ? lang === 'ar'
              ? 'مبروك! اشتراك Pro VIP'
              : 'Welcome to Pro VIP!'
            : isPremium
            ? lang === 'ar'
              ? 'مبروك! اشتراك Premium'
              : 'Welcome to Premium!'
            : lang === 'ar'
            ? 'مبروك! تمت إضافة النقاط'
            : 'Points Added!'}
        </h2>

        {reward.pointsBonus > 0 && (
          <div className="my-4 rounded-2xl border border-[#F5B942]/35 bg-gradient-to-br from-[#F5B942]/15 via-[#14C8A5]/10 to-transparent px-4 py-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'النقاط المضافة لحسابك' : 'Bonus Points Received'}
            </p>
            <p className="mt-1 flex items-center justify-center gap-2 font-display text-4xl font-extrabold text-[#F5B942] tabular-nums">
              <Coins className="h-7 w-7 text-amber-400" />
              +{displayPts.toLocaleString()}
              <span className="text-lg font-bold text-slate-300">pts</span>
            </p>
          </div>
        )}

        {reward.durationDays > 0 && (
          <p className="mt-2 text-xs font-semibold text-slate-300">
            {lang === 'ar'
              ? `المدة المفعّلة: ${reward.durationDays} يوم`
              : `Duration: ${reward.durationDays} days active`}
          </p>
        )}

        <div className="relative z-10 mt-5 space-y-2.5">
          {reward.rewardPlan !== 'points' && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditProfile();
              }}
              className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B942] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-amber-300"
            >
              <Sparkles className="h-4 w-4" />
              {lang === 'ar' ? 'تخصيص الاسم والشارة الآن' : 'Customize Name & Badge'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="sd-press w-full rounded-xl bg-[#14C8A5] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587]"
          >
            {lang === 'ar' ? 'متابعة' : 'Awesome, Continue!'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface PremiumPageProps {
  lang?: Lang;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onOpenProfile: () => void;
  onOpenOwnerCodes?: () => void;
  onOpenEarnPoints?: (reason?: string) => void;
}

export function PremiumPage({
  lang = 'en',
  user,
  onUserUpdated,
  onOpenProfile,
  onOpenOwnerCodes,
  onOpenEarnPoints,
}: PremiumPageProps) {
  const [tab, setTab] = useState<'premium' | 'pro'>('pro');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [redeemNotice, setRedeemNotice] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const [celebration, setCelebration] = useState<CelebrationReward | null>(null);

  const isProActive = user.plan === 'pro';
  const isPremiumActive = user.plan === 'premium';
  const planExpiryText = user.planUntil ? new Date(user.planUntil).toLocaleDateString() : null;

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setRedeemError(lang === 'ar' ? 'يرجى إدخال الكود أولاً.' : 'Please enter a code first.');
      return;
    }
    setRedeemNotice(null);
    setRedeemError(null);
    setNotice(null);
    setError(null);
    setRedeeming(true);
    try {
      const res = await apiRequest<{
        message: string;
        rewardPlan?: 'premium' | 'pro' | 'points';
        pointsBonus?: number;
        durationDays?: number;
        user: AuthUser;
      }>('/api/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: trimmed }),
      });
      onUserUpdated(res.user);
      setRedeemNotice(
        res.rewardPlan === 'pro'
          ? lang === 'ar'
            ? `تم تفعيل Pro VIP (${res.durationDays ?? 30} يوم) + ${res.pointsBonus ?? 1000} نقطة!`
            : res.message
          : res.rewardPlan === 'premium'
          ? lang === 'ar'
            ? `تم تفعيل Premium (${res.durationDays ?? 30} يوم)!`
            : res.message
          : lang === 'ar'
          ? `تمت إضافة +${res.pointsBonus ?? 0} نقطة!`
          : res.message
      );
      setCode('');
      if (res.rewardPlan === 'pro' || res.rewardPlan === 'premium') {
        setTab(res.rewardPlan);
      }
      setCelebration({
        rewardPlan: res.rewardPlan ?? 'points',
        pointsBonus: res.pointsBonus ?? 0,
        durationDays: res.durationDays ?? 0,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Invalid code.';
      const isUsed =
        (err instanceof ApiError && err.status === 409) ||
        /already been used|already redeemed/i.test(rawMsg);
      if (isUsed) {
        setRedeemError(lang === 'ar' ? 'الكود مستخدم' : 'Code already used');
      } else if (/invalid or expired/i.test(rawMsg)) {
        setRedeemError(
          lang === 'ar' ? 'الكود غير صحيح أو منتهي الصلاحية.' : 'Invalid or expired redeem code.'
        );
      } else {
        setRedeemError(rawMsg);
      }
    } finally {
      setRedeeming(false);
    }
  };

  const redirectToEarnForPremium = () => {
    const missing = Math.max(1, 499 - user.points);
    const msg =
      lang === 'ar'
        ? `تحتاج ${missing} نقطة إضافية لشراء Premium (499 نقطة) — اكسب نقاط هنا!`
        : `You need ${missing} more pts to buy Premium (499 pts) — earn points here!`;
    onOpenEarnPoints?.(msg);
  };

  const handleBuyPoints = async () => {
    setNotice(null);
    setError(null);
    if (user.points < 499 && onOpenEarnPoints) {
      redirectToEarnForPremium();
      return;
    }
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/premium/buy-with-points', {
        method: 'POST',
      });
      onUserUpdated(res.user);
      setCelebration({
        rewardPlan: 'premium',
        pointsBonus: 0,
        durationDays: 30,
      });
      setNotice(
        lang === 'ar'
          ? 'تم تفعيل اشتراك Premium لمدة 30 يوماً!'
          : 'Premium plan activated for 30 days!'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Not enough points.';
      if (/not enough points|insufficient/i.test(msg) && onOpenEarnPoints) {
        redirectToEarnForPremium();
        return;
      }
      setError(msg);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-6">
      {/* Active subscription status banner */}
      {user.plan !== 'free' && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#14C8A5]/45 bg-[#14C8A5]/10 px-4 py-3 text-xs font-extrabold text-[#14C8A5]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {lang === 'ar'
              ? `اشتراكك الحالي: ${user.plan.toUpperCase()}`
              : `Active Plan: ${user.plan.toUpperCase()}`}
          </span>
          {user.planUntil && (
            <span className="font-mono text-[11px] text-slate-300">
              {new Date(user.planUntil).toLocaleDateString()}
            </span>
          )}
        </div>
      )}

      {/* Discount banner matching screenshot (hide when user already owns Pro) */}
      {!isProActive && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-center text-xs font-extrabold text-red-400">
          30% OFF — Limited Time Discount!
        </div>
      )}

      {/* Segmented toggle Premium | Pro */}
      <div className="grid grid-cols-2 rounded-2xl border border-slate-300 bg-slate-100 p-1.5 dark:border-slate-700 dark:bg-[#1E293B]">
        <button
          type="button"
          onClick={() => setTab('premium')}
          className={`sd-press inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-extrabold ${
            tab === 'premium'
              ? 'border border-amber-500/40 bg-amber-500/15 text-amber-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <BadgeCheck className="h-4 w-4" /> Premium
        </button>
        <button
          type="button"
          onClick={() => setTab('pro')}
          className={`sd-press inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-extrabold ${
            tab === 'pro'
              ? 'border border-sky-500/40 bg-sky-500/15 text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Crown className="h-4 w-4 text-[#F5B942]" /> Pro
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-400">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-bold text-red-400">
          {error}
        </div>
      )}

      {tab === 'premium' ? (
        <div
          className={`space-y-5 rounded-[22px] border p-6 ${
            isPremiumActive || isProActive
              ? 'border-[#14C8A5]/50 bg-white dark:bg-[#1E293B]'
              : 'border-amber-500/35 bg-white dark:bg-[#1E293B]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                <BadgeCheck className="h-7 w-7" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-extrabold text-amber-400">Premium</h2>
                <p className="text-xs text-slate-400">
                  {lang === 'ar' ? 'اشترِ بالنقاط أو عبر تيليجرام' : 'Buy with points or pay via Telegram'}
                </p>
              </div>
            </div>
            {(isPremiumActive || isProActive) && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#14C8A5]/45 bg-[#14C8A5]/15 px-3 py-1 text-[11px] font-extrabold text-[#14C8A5]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isProActive
                  ? lang === 'ar'
                    ? 'مشمول ضمن Pro'
                    : 'Included'
                  : lang === 'ar'
                  ? 'مُشتَرَى'
                  : 'Purchased'}
              </span>
            )}
          </div>

          <p>
            <span className="font-display text-3xl font-extrabold text-[#14C8A5]">499 pts</span>
            <span className="text-sm text-amber-400"> / month</span>
          </p>

          <div className="space-y-2.5 text-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">What you get</p>
            <p className="flex items-center gap-2.5"><Award className="h-4 w-4 text-amber-400" /> 2 badges to choose from</p>
            <p className="flex items-center gap-2.5"><Palette className="h-4 w-4 text-pink-400" /> Custom name color</p>
          </div>

          {isPremiumActive || isProActive ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#14C8A5]/40 bg-[#14C8A5]/10 py-3 text-sm font-extrabold text-[#14C8A5]">
                <CheckCircle2 className="h-4 w-4" />
                {isProActive
                  ? lang === 'ar'
                    ? 'مُفعّل تلقائياً مع اشتراك Pro'
                    : 'Active via Pro Plan'
                  : lang === 'ar'
                  ? 'تم الشراء ومُفعّل'
                  : 'Purchased & Active'}
                {planExpiryText && (
                  <span className="font-mono text-xs text-slate-300">({planExpiryText})</span>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenProfile}
                className="sd-press w-full rounded-xl border border-amber-500/40 bg-amber-500/10 py-2.5 text-xs font-extrabold text-amber-400 hover:bg-amber-500/20"
              >
                {lang === 'ar' ? 'تخصيص الاسم والشارة' : 'Customize Name & Badge'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleBuyPoints}
                className={`sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold text-[#0B1120] ${
                  user.points < 499
                    ? 'bg-[#F5B942] hover:bg-amber-300'
                    : 'bg-amber-500 hover:bg-amber-400'
                }`}
              >
                {user.points < 499 && <Coins className="h-4 w-4" />}
                {user.points < 499
                  ? lang === 'ar'
                    ? `ينقصك ${499 - user.points} نقطة — ربح نقاط`
                    : `Need ${499 - user.points} pts — Earn Points`
                  : `Buy with 499 pts (${user.points} pts)`}
              </button>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="sd-press flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 py-3 text-sm font-bold text-sky-400 hover:bg-sky-500/20"
              >
                <Send className="h-4 w-4" /> Pay via Telegram ({TELEGRAM_HANDLE})
              </a>
            </div>
          )}
        </div>
      ) : (
        <div
          className={`space-y-5 rounded-[22px] border p-6 ${
            isProActive
              ? 'border-[#F5B942]/60 bg-white shadow-[0_0_28px_rgba(245,185,66,0.12)] dark:bg-[#1E293B]'
              : 'border-sky-500/35 bg-white dark:bg-[#1E293B]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/25 text-amber-400">
                <Crown className="h-7 w-7" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-extrabold text-amber-400">Pro</h2>
                <p className="text-xs text-slate-400">All Premium features + more</p>
              </div>
            </div>
            {isProActive && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#F5B942]/50 bg-[#F5B942]/15 px-3 py-1 text-[11px] font-extrabold text-[#F5B942]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {lang === 'ar' ? 'مُشتَرَى' : 'Purchased'}
              </span>
            )}
          </div>

          <p className="flex items-baseline gap-2.5">
            {!isProActive && (
              <span className="text-lg font-bold text-red-400 line-through">$4.27</span>
            )}
            <span className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">$2.99</span>
            <span className="text-sm text-slate-400">{lang === 'ar' ? '/ شهرياً' : '/ month'}</span>
          </p>

          <div className="space-y-2.5 text-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Everything in Premium, plus</p>
            <p className="flex items-center gap-2.5"><Award className="h-4 w-4 text-sky-400" /> 8 badges to choose from + custom badge</p>
            <p className="flex items-center gap-2.5 text-[#14C8A5]"><Sparkles className="h-4 w-4 text-purple-400" /> Animated name colors</p>
            <p className="flex items-center gap-2.5"><Coins className="h-4 w-4 text-amber-400" /> You get 1000 points</p>
            <p className="flex items-center gap-2.5"><ThumbsUp className="h-4 w-4 text-sky-400" /> Bypass like restrictions</p>
            <p className="flex items-center gap-2.5"><MessageSquare className="h-4 w-4 text-sky-400" /> Bypass reply restrictions</p>
            <p className="flex items-center gap-2.5"><Lock className="h-4 w-4 text-sky-400" /> Access VIP content</p>
          </div>

          {isProActive ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#14C8A5]/45 bg-[#14C8A5]/10 py-3.5 text-sm font-extrabold text-[#14C8A5]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{lang === 'ar' ? 'تم الشراء — Pro VIP مُفعّل' : 'Purchased — Pro VIP Active'}</span>
                {planExpiryText && (
                  <span className="font-mono text-xs text-slate-300">({planExpiryText})</span>
                )}
              </div>
              <button
                type="button"
                onClick={onOpenProfile}
                className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B942] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-amber-300"
              >
                <Sparkles className="h-4 w-4" />
                {lang === 'ar' ? 'تخصيص الاسم والشارة في الملف الشخصي' : 'Customize Badges & Name Colors'}
              </button>
            </div>
          ) : (
            <>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="sd-press flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-extrabold text-white hover:bg-blue-500"
              >
                <Send className="h-4 w-4" /> Buy Pro — Telegram ({TELEGRAM_HANDLE})
              </a>
              <p className="text-center text-[11px] text-slate-400">
                Opens <span className="font-mono text-sky-400">t.me/omarr_rr1</span> directly to complete payment with the owner.
              </p>
            </>
          )}
        </div>
      )}

      {/* Redeem a Code card matching screenshot */}
      <div className="space-y-3 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-[#14C8A5]" />
          <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">Redeem a Code</h3>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Have a code from Telegram {TELEGRAM_HANDLE}? Enter it below to activate rewards.
        </p>
        <form onSubmit={handleRedeem} className="flex items-center gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={lang === 'ar' ? 'أدخل الكود هنا...' : 'Enter code (e.g. WELCOME-XP)'}
            className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-xs sm:text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
          <button
            type="submit"
            disabled={redeeming}
            className="sd-press inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0EA587] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#14C8A5] hover:text-[#0B1120] disabled:opacity-60"
          >
            {redeeming && <Loader2 className="h-4 w-4 animate-spin" />}
            {lang === 'ar' ? 'تفعيل' : 'Redeem'}
          </button>
        </form>

        {redeemNotice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{redeemNotice}</span>
          </div>
        )}
        {redeemError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-bold text-red-400">
            {redeemError}
          </div>
        )}
      </div>

      {isOwnerEmail(user.email) && onOpenOwnerCodes && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-[#F5B942]/45 bg-[#F5B942]/10 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5B942]/20 text-[#F5B942]">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-sm font-extrabold text-[#F5B942]">
                {lang === 'ar' ? 'لوحة المالك: صانع الأكواد' : 'Owner Panel: Code Generator'}
              </p>
              <p className="text-xs text-slate-300">
                {lang === 'ar'
                  ? 'اصنع أكواد اشتراك غير محدودة، كل كود يُستعمل مرة واحدة.'
                  : 'Create unlimited single-use subscription codes.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenOwnerCodes}
            className="sd-press rounded-xl bg-[#F5B942] px-4 py-2 text-xs font-extrabold text-[#0B1120] hover:bg-amber-300"
          >
            {lang === 'ar' ? 'فتح الصانع' : 'Open Generator'}
          </button>
        </div>
      )}

      {/* How badges & colors work */}
      <div className="space-y-2 rounded-[22px] border border-slate-200 bg-white p-5 text-xs leading-relaxed text-slate-500 dark:border-slate-700/70 dark:bg-[#1E293B] dark:text-slate-400">
        <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
          How badges & colors work
        </h3>
        <p>
          Once subscribed, go to{' '}
          <button type="button" onClick={onOpenProfile} className="font-bold text-[#14C8A5] hover:underline">
            Edit Profile
          </button>{' '}
          to pick your name color and badge. Your badge and name color will appear next to your name on all account posts, comments, and your profile page.
        </p>
        <p>
          {lang === 'ar' ? (
            <>
              الاشتراكات <strong className="text-slate-200">شهرية</strong> ويتم تفعيلها عبر المالك في تيليجرام ({TELEGRAM_HANDLE}).
            </>
          ) : (
            <>
              Subscriptions are <strong className="text-slate-200">monthly</strong> and activated by the owner via Telegram ({TELEGRAM_HANDLE}).
            </>
          )}
        </p>
      </div>
      {celebration && (
        <RewardCelebrationModal
          reward={celebration}
          lang={lang}
          onClose={() => setCelebration(null)}
          onEditProfile={onOpenProfile}
        />
      )}
    </div>
  );
}
