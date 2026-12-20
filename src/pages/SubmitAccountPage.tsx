import { useState } from 'react';
import {
  ArrowLeft,
  Info,
  Bold,
  Italic,
  Underline,
  Link2,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  ExternalLink,
  Eye,
  EyeOff,
  ClipboardPaste,
} from 'lucide-react';
import { AuthUser, DropItem, Lang, VerifiedSteamProfile } from '../types/steamdrop';
import { apiRequest } from '../lib/api';
import { saveDropWithSecretToFirestore, syncUserStatsToFirestore } from '../lib/firebase';
import { TRANSLATIONS } from '../i18n/translations';

interface SubmitAccountPageProps {
  lang: Lang;
  onBack: () => void;
  onPublished: (drop: DropItem, updatedUser: AuthUser) => void;
}

export function SubmitAccountPage({ lang, onBack, onPublished }: SubmitAccountPageProps) {
  const t = TRANSLATIONS[lang];
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [gamesInput, setGamesInput] = useState('');
  const [pointsCostInput, setPointsCostInput] = useState('0');
  const [unlockRequirement, setUnlockRequirement] = useState<'login' | 'like' | 'comment' | 'vip'>('login');
  const [steamUsername, setSteamUsername] = useState('');
  const [steamPassword, setSteamPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [instructions, setInstructions] = useState('Switch to Offline Mode after downloading. Do not change password or email.');

  const [checking, setChecking] = useState(false);
  const [verifiedProfile, setVerifiedProfile] = useState<VerifiedSteamProfile | null>(null);
  const [checkNotice, setCheckNotice] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const insertFormat = (wrap: string) => {
    setDescription((prev) => `${prev}${prev ? ' ' : ''}${wrap}`);
  };

  const pointsCost = (() => {
    const n = Number(pointsCostInput);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(500, Math.floor(n));
  })();

  const handlePointsInputChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly === '') {
      setPointsCostInput('');
      return;
    }
    const stripped = digitsOnly.replace(/^0+(?=\d)/, '');
    const clamped = Math.min(500, Number(stripped));
    setPointsCostInput(String(clamped));
  };

  const handleCheckAccount = async () => {
    const query = steamUsername.trim();
    setCheckError(null);
    setCheckNotice(null);
    setVerifiedProfile(null);
    if (!query) {
      setCheckError(
        lang === 'ar' ? 'أدخل اسم مستخدم Steam أولاً.' : 'Enter a Steam username first.'
      );
      return;
    }
    setChecking(true);
    try {
      const data = await apiRequest<{ exists: boolean; profile: VerifiedSteamProfile }>(
        '/api/steam/check',
        {
          method: 'POST',
          body: JSON.stringify({ steamIdentifier: query }),
        }
      );
      if (data.exists && data.profile) {
        setVerifiedProfile(data.profile);
      } else {
        setCheckNotice(
          lang === 'ar'
            ? `لم يُعثر على بروفايل عام لـ "${query}". يمكنك النشر الآن مباشرةً باسم المستخدم وكلمة المرور فقط (سيظهر كـ Login Only).`
            : `No public profile found for "${query}". You can still publish right now with username & password only (listed as Login Only).`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to check Steam right now.';
      const isPrivateLogin = /no public steam profile|could not be found|does not exist/i.test(msg);
      if (isPrivateLogin) {
        setCheckNotice(
          lang === 'ar'
            ? `اسم الدخول "${query}" خاص ولا يظهر علنياً في Steam. يمكنك النشر الآن مباشرةً باسم المستخدم وكلمة المرور فقط (سيظهر كـ Login Only).`
            : `"${query}" is a private Steam login (no public /id/ URL). You can publish right now with just username & password (listed honestly as Login Only).`
        );
      } else {
        setCheckError(msg);
      }
    } finally {
      setChecking(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    if (!steamUsername.trim() || steamPassword.length < 4) {
      setPublishError(
        lang === 'ar'
          ? 'أدخل اسم مستخدم Steam وكلمة المرور (4 أحرف على الأقل).'
          : 'Enter a Steam username and password (at least 4 characters).'
      );
      return;
    }
    setPublishing(true);
    try {
      const data = await apiRequest<{ drop: DropItem; user: AuthUser }>('/api/drops', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          games: gamesInput,
          pointsCost,
          unlockRequirement,
          agreedTerms,
          steamUsername: steamUsername.trim(),
          steamLookup: steamUsername.trim(),
          steamPassword,
          instructions,
        }),
      });
      const secretPayload = {
        steamUsername: steamUsername.trim(),
        steamPassword,
        instructions,
      };
      try {
        await saveDropWithSecretToFirestore(data.drop, secretPayload);
      } catch {
        // Retry once cleanly before completing navigation
        await saveDropWithSecretToFirestore(data.drop, secretPayload).catch((err) => {
          console.error('Cloud drop+secret backup retry failed:', err);
        });
      }
      if (
        (data.drop.publisherUploadsCount ?? 0) > 0 ||
        (data.drop.publisherTotalLikes ?? 0) > 0
      ) {
        void syncUserStatsToFirestore(
          data.user.id,
          {
            ...(data.drop.publisherUploadsCount ? { uploadsCount: data.drop.publisherUploadsCount } : {}),
            ...(data.drop.publisherTotalLikes ? { totalLikes: data.drop.publisherTotalLikes } : {}),
          },
          { onlyIfHigher: true }
        );
      }
      onPublished(data.drop, data.user);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Publishing failed.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6">
      <button
        type="button"
        onClick={onBack}
        className="sd-press inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
        {t.back}
      </button>

      <div>
        <h1 className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">
          {t.uploadAccount}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {lang === 'ar'
            ? 'شارك حساب ستيم حقيقي واربح XP. يجب التحقق من وجود الحساب فعلياً في Steam قبل النشر.'
            : 'Share your Steam account and earn XP. You must verify the account exists on Steam before posting.'}
        </p>
      </div>

      {/* Earn Rewards blue banner matching screenshot */}
      <div className="flex items-start gap-3 rounded-2xl border border-blue-500/35 bg-blue-500/10 p-4 text-sm text-blue-600 dark:text-blue-300">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" />
        <div>
          <p className="font-bold">{t.earnRewards}</p>
          <p className="mt-0.5 text-xs leading-relaxed opacity-90">{t.earnRewardsDesc}</p>
        </div>
      </div>

      {/* Account Details Form matching screenshot */}
      <form
        onSubmit={handlePublish}
        className="space-y-5 rounded-[22px] border border-slate-200 bg-white p-6 dark:border-slate-700/70 dark:bg-[#1E293B]"
      >
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'تفاصيل الحساب' : 'Account Details'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'املأ التفاصيل وضع اسم المستخدم وكلمة المرور فقط للنشر فوراً (يتم التحقق تلقائياً إن كان البروفايل عاماً).'
              : 'Fill in the details with just username & password to publish immediately (auto-verifies if profile is public).'}
          </p>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
            {lang === 'ar' ? 'عنوان العرض' : 'Listing Title'}
          </span>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. CS2 Prime + Rust + Terraria"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
            {lang === 'ar' ? 'الوصف' : 'Description'}
          </span>
          <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-50 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
            <div className="flex items-center gap-1 border-b border-slate-200 px-2.5 py-1.5 dark:border-slate-700">
              <button type="button" onClick={() => insertFormat('**bold**')} className="rounded p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800"><Bold className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => insertFormat('*italic*')} className="rounded p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800"><Italic className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => insertFormat('__note__')} className="rounded p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800"><Underline className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => insertFormat('https://')} className="rounded p-1.5 hover:bg-slate-200 dark:hover:bg-slate-800"><Link2 className="h-3.5 w-3.5" /></button>
            </div>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the account, games included, any notes..."
              className="w-full resize-none bg-transparent p-3.5 text-sm outline-none"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={agreedTerms}
            onChange={(e) => setAgreedTerms(e.target.checked)}
            className="h-4 w-4 rounded accent-[#14C8A5]"
          />
          <span>
            {lang === 'ar' ? 'أوافق على ' : 'I agree to the '}
            <span className="font-bold text-[#14C8A5]">Terms and Rules</span>
          </span>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
            {lang === 'ar' ? 'الألعاب (مفصولة بفاصلة)' : 'Games (comma-separated)'}
          </span>
          <input
            required
            value={gamesInput}
            onChange={(e) => setGamesInput(e.target.value)}
            placeholder="Elden Ring, Rust, CS2, Terraria"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
        </label>

        <div className="space-y-3">
          <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            {lang === 'ar' ? 'نوع السعر / الوصول' : 'Listing Price / Access Mode'}
          </span>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setUnlockRequirement('login');
                setPointsCostInput('0');
              }}
              className={`sd-press rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                unlockRequirement !== 'vip' && pointsCost === 0
                  ? 'border-[#14C8A5] bg-[#14C8A5]/15 text-[#14C8A5]'
                  : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              {lang === 'ar' ? 'مجاني (Free)' : 'Free'}
            </button>
            <button
              type="button"
              onClick={() => {
                setUnlockRequirement('login');
                if (pointsCost === 0) setPointsCostInput('10');
              }}
              className={`sd-press rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                unlockRequirement !== 'vip' && pointsCost > 0
                  ? 'border-sky-400 bg-sky-500/15 text-sky-400'
                  : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              {lang === 'ar' ? 'للبيع بنقاط' : 'Sell for Points'}
            </button>
            <button
              type="button"
              onClick={() => {
                setUnlockRequirement('vip');
                setPointsCostInput('0');
              }}
              className={`sd-press rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                unlockRequirement === 'vip'
                  ? 'border-[#F5B942] bg-[#F5B942]/15 text-[#F5B942]'
                  : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              VIP
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
              {lang === 'ar' ? 'سعر النقاط (0 = مجاني، حتى 500)' : 'Points Cost (0 = Free, up to 500)'}
            </span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              disabled={unlockRequirement === 'vip'}
              value={pointsCostInput}
              placeholder="0"
              onFocus={() => {
                if (pointsCostInput === '0') setPointsCostInput('');
              }}
              onBlur={() => {
                if (pointsCostInput === '') setPointsCostInput('0');
              }}
              onChange={(e) => handlePointsInputChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] disabled:opacity-50 dark:border-slate-700 dark:bg-[#0F172A]"
            />
            <span className="mt-1 block text-[11px] text-slate-400">
              {lang === 'ar'
                ? 'تستلم كامل النقاط + 20 XP مع كل مشترٍ لرفع مستواك.'
                : 'You earn the full points + 20 XP per buyer to level up.'}
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
              {lang === 'ar' ? 'شرط الفتح' : 'Unlock Requirement'}
            </span>
            <select
              value={unlockRequirement}
              onChange={(e) => {
                const next = e.target.value as 'login' | 'like' | 'comment' | 'vip';
                setUnlockRequirement(next);
                if (next === 'vip') setPointsCostInput('0');
              }}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            >
              <option value="login">Login only — open via Free or Points</option>
              <option value="like">Like post to unlock</option>
              <option value="comment">Comment to unlock</option>
              <option value="vip">VIP / Pro only</option>
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
            {lang === 'ar' ? 'تعليمات الاستخدام' : 'Usage Instructions'}
          </span>
          <input
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
        </label>

        {/* STEAM CREDENTIALS Sub-card matching screenshot */}
        <div className="space-y-4 rounded-2xl border border-slate-300 bg-slate-100/70 p-4 dark:border-slate-700 dark:bg-[#111827]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              STEAM CREDENTIALS
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14C8A5]">
              <ShieldCheck className="h-3.5 w-3.5" /> Live Check
            </span>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'ar' ? 'اسم مستخدم Steam (للدخول)' : 'Steam Username'}
            </span>
            <input
              required
              value={steamUsername}
              onChange={(e) => {
                setSteamUsername(e.target.value);
                setVerifiedProfile(null);
                setCheckNotice(null);
                setCheckError(null);
              }}
              placeholder="your_steam_username"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'ar' ? 'كلمة مرور Steam (تُشفّر على السيرفر)' : 'Steam Password (encrypted on server)'}
            </span>
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                value={steamPassword}
                onChange={(e) => {
                  setSteamPassword(e.target.value);
                  setPasteNotice(null);
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={lang === 'ar' ? 'اكتب أو الصق كلمة المرور' : 'Type or paste password'}
                className="min-w-0 flex-1 select-text bg-transparent py-1 text-sm outline-none"
              />
              <button
                type="button"
                title={lang === 'ar' ? 'لصق من الحافظة' : 'Paste from clipboard'}
                onClick={async () => {
                  setPasteNotice(null);
                  try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) {
                      setSteamPassword(clip.trim());
                    } else {
                      setPasteNotice(lang === 'ar' ? 'الحافظة فارغة.' : 'Clipboard is empty.');
                    }
                  } catch {
                    setPasteNotice(
                      lang === 'ar'
                        ? 'اضغط مطولاً داخل الحقل ثم اختر لصق.'
                        : 'Long-press inside the field and tap Paste.'
                    );
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-[#14C8A5] hover:text-[#14C8A5] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'لصق' : 'Paste'}</span>
              </button>
              <button
                type="button"
                title={showPassword ? 'Hide' : 'Show'}
                onClick={() => setShowPassword((v) => !v)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {pasteNotice && (
              <span className="mt-1 block text-[11px] font-medium text-amber-400">{pasteNotice}</span>
            )}
          </label>

          <button
            type="button"
            onClick={handleCheckAccount}
            disabled={checking}
            className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#14C8A5]/50 bg-[#14C8A5]/10 py-2.5 text-sm font-extrabold text-[#14C8A5] hover:bg-[#14C8A5]/20 disabled:opacity-60"
          >
            {checking && <Loader2 className="h-4 w-4 animate-spin" />}
            {lang === 'ar' ? 'فحص الحساب في Steam (اختياري)' : 'Check Account on Steam (Optional)'}
          </button>

          {/* Real Steam verification result */}
          {verifiedProfile && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              {verifiedProfile.avatarUrl && (
                <img
                  src={verifiedProfile.avatarUrl}
                  alt={verifiedProfile.personaName}
                  className="h-11 w-11 rounded-lg border border-emerald-400/40 object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-extrabold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {lang === 'ar' ? 'حساب Steam حقيقي وموجود!' : 'Real Steam Account Verified!'}
                </p>
                <p className="truncate font-semibold text-slate-900 dark:text-white">
                  {verifiedProfile.personaName} · ID: {verifiedProfile.steamId64}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Privacy: {verifiedProfile.privacyState} · VAC: {verifiedProfile.vacBanned ? 'Banned' : 'Clean'}
                </p>
              </div>
              <a
                href={verifiedProfile.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-emerald-500/20 p-2 text-emerald-400 hover:bg-emerald-500/30"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          )}

          {checkNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-500 dark:text-amber-300">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{checkNotice}</span>
            </div>
          )}

          {checkError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-semibold text-red-500 dark:text-red-300">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{checkError}</span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'يمكنك النشر فوراً باسم المستخدم وكلمة المرور فقط. تُشفّر كلمة المرور بـ AES-256-GCM ولا تُرسل إلى Valve أبداً.'
              : 'You can publish immediately with just username & password. Passwords are never sent to Valve and are stored AES-256-GCM encrypted.'}
          </p>
        </div>

        {publishError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-400">
            {publishError}
          </div>
        )}

        <button
          type="submit"
          disabled={publishing}
          className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14C8A5] py-3.5 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {publishing && <Loader2 className="h-4 w-4 animate-spin" />}
          {t.publishAccountBtn}
        </button>
      </form>
    </div>
  );
}
