import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, RotateCcw, Sparkles, X } from 'lucide-react';
import { Lang } from '../types/steamdrop';

// Real HTML Direct Link ad URLs (rotated on each reward open — zero JS injected into SteamDrop).
const REWARD_DIRECT_LINKS = [
  'https://asiafilm.org/4/b194089f9cce37ff3e7927dfcf1f7d1c',
  'https://asiafilm.org/4/b7143e4ba0d374025d36d2e6e6404763',
] as const;

const AD_DURATION_SECONDS = 8;
let adRotationIndex = 0;

interface RewardedAdModalProps {
  open: boolean;
  lang: Lang;
  rewardLabel: string;
  onGranted: () => void;
  onClose: () => void;
}

type ModalStage = 'ready' | 'watching' | 'complete';

export function RewardedAdModal({
  open,
  lang,
  rewardLabel,
  onGranted,
  onClose,
}: RewardedAdModalProps) {
  const ar = lang === 'ar';
  const [stage, setStage] = useState<ModalStage>('ready');
  const [secondsLeft, setSecondsLeft] = useState(AD_DURATION_SECONDS);
  const [adUrl, setAdUrl] = useState<string>(REWARD_DIRECT_LINKS[0]);
  const [returnedFromAd, setReturnedFromAd] = useState(false);
  const openedAtRef = useRef<number | null>(null);
  const leftTabRef = useRef(false);
  const grantedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const nextUrl = REWARD_DIRECT_LINKS[adRotationIndex % REWARD_DIRECT_LINKS.length];
    adRotationIndex += 1;
    setAdUrl(nextUrl);
    setStage('ready');
    setSecondsLeft(AD_DURATION_SECONDS);
    setReturnedFromAd(false);
    openedAtRef.current = null;
    leftTabRef.current = false;
    grantedRef.current = false;
  }, [open]);

  // Keep counting while the user is visiting the ad page in another tab
  useEffect(() => {
    if (!open || stage !== 'watching') return;

    const updateRemaining = () => {
      if (!openedAtRef.current) return;
      const elapsedSec = Math.floor((Date.now() - openedAtRef.current) / 1000);
      const remaining = Math.max(0, AD_DURATION_SECONDS - elapsedSec);
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setStage('complete');
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        leftTabRef.current = true;
      } else if (leftTabRef.current) {
        setReturnedFromAd(true);
        updateRemaining();
      }
    };

    const handleFocus = () => {
      if (leftTabRef.current) {
        setReturnedFromAd(true);
        updateRemaining();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    const interval = window.setInterval(updateRemaining, 500);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(interval);
    };
  }, [open, stage]);

  if (!open) return null;

  const progressPct = Math.round(((AD_DURATION_SECONDS - secondsLeft) / AD_DURATION_SECONDS) * 100);

  const handleOpenAdClick = () => {
    if (!openedAtRef.current) {
      openedAtRef.current = Date.now();
    }
    setSecondsLeft(AD_DURATION_SECONDS);
    setStage('watching');
  };

  const handleClaim = () => {
    if (stage !== 'complete' || grantedRef.current) return;
    grantedRef.current = true;
    onGranted();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="sd-pop-in w-full max-w-md rounded-[24px] border border-[#14C8A5]/35 bg-gradient-to-b from-[#132238] to-[#0B1526] p-6 text-white shadow-[0_0_45px_rgba(20,200,165,0.18)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#14C8A5]">
              {ar ? 'إعلان مكافأة' : 'Rewarded Ad'}
            </p>
            <h2 className="mt-1 font-display text-xl font-extrabold">
              {ar ? 'افتح الإعلان ثم عد للمكافأة' : 'Open Ad & Return to Claim'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-700/80 bg-[#08101E]/85 px-3.5 py-2.5 text-xs text-slate-300">
          <Sparkles className="h-3.5 w-3.5 text-[#14C8A5]" />
          <span className="font-bold text-[#14C8A5]">{rewardLabel}</span>
          <span className="text-slate-600">•</span>
          <span>
            {ar
              ? `المدة: ${AD_DURATION_SECONDS} ثانية`
              : `Duration: ${AD_DURATION_SECONDS}s`}
          </span>
        </div>

        {stage === 'ready' && (
          <div className="mt-5 flex min-h-[195px] flex-col items-center justify-center rounded-2xl border border-[#14C8A5]/25 bg-[#08101E]/90 p-5 text-center">
            <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/35">
              <div className="sd-glow-pulse absolute inset-0 rounded-2xl bg-[#14C8A5]/20 blur-md" />
              <ExternalLink className="relative h-7 w-7" />
            </div>
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-slate-300">
              {ar
                ? 'اضغط الزر بالأسفل للدخول إلى صفحة الإعلان، انتظر 8 ثوانٍ هناك، ثم ارجع إلى هنا لاستلام مكافأتك.'
                : 'Tap below to visit the ad page, wait 8 seconds there, then return here to claim your reward.'}
            </p>
            <a
              href={adUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleOpenAdClick}
              className="sd-press sd-sheen mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#14C8A5] to-[#0EA587] px-5 py-3 text-sm font-extrabold text-[#07101C] shadow-[0_4px_20px_rgba(20,200,165,0.35)] hover:brightness-105"
            >
              <ExternalLink className="h-4 w-4" />
              {ar ? 'الدخول إلى الإعلان' : 'Open Ad Now'}
            </a>
          </div>
        )}

        {stage === 'watching' && (
          <div className="mt-5 space-y-4 rounded-2xl border border-slate-700/70 bg-[#0F172A] p-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5]">
              <Clock className="h-6 w-6 animate-pulse" />
            </div>

            <div>
              <h3 className="text-sm font-extrabold text-white">
                {returnedFromAd
                  ? ar
                    ? `أهلاً بعودتك! تبقّى ${secondsLeft} ثانية`
                    : `Welcome back! ${secondsLeft}s remaining`
                  : ar
                  ? `ابقَ في الإعلان ثم عد (${secondsLeft} ثانية)`
                  : `Stay on the ad, then return (${secondsLeft}s)`}
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {ar
                  ? 'فور انتهاء العد سيظهر لك زر استلام المكافأة.'
                  : 'Once the timer hits 0, the claim button will appear.'}
              </p>
            </div>

            <div className="space-y-1.5 text-start">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-slate-400">{ar ? 'التقدّم' : 'Progress'}</span>
                <span className="font-mono text-[#14C8A5]">{progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#14C8A5] transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <a
              href={adUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#38BDF8] hover:underline"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {ar ? 'إعادة فتح الإعلان' : 'Re-open ad'}
            </a>
          </div>
        )}

        {stage === 'complete' && (
          <div className="mt-5 flex min-h-[190px] flex-col items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center">
            <CheckCircle2 className="h-11 w-11 text-emerald-400" />
            <h3 className="mt-2.5 text-base font-extrabold text-emerald-300">
              {ar ? 'تمت المشاهدة بنجاح!' : 'Ad Completed!'}
            </h3>
            <p className="mt-1 text-xs text-slate-300">{rewardLabel}</p>
            <button
              type="button"
              onClick={handleClaim}
              className="sd-press mt-4 inline-flex items-center gap-2 rounded-xl bg-[#14C8A5] px-6 py-2.5 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587]"
            >
              <Sparkles className="h-4 w-4" />
              {ar ? 'احصل على المكافأة الآن' : 'Claim Reward Now'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
