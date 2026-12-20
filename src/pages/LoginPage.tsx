import { useEffect, useState } from 'react';
import {
  Mail,
  Lock,
  User,
  Globe,
  Sun,
  Moon,
  ShieldCheck,
  Send,
  Loader2,
  MailCheck,
  RefreshCw,
  LogOut,
  CheckCircle2,
  KeyRound,
  Monitor,
  Smartphone,
  Disc3,
  ShoppingBag,
  Gift,
  Users,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { AuthUser, Lang } from '../types/steamdrop';
import { apiRequest, setAuthToken, TELEGRAM_URL, TELEGRAM_HANDLE } from '../lib/api';
import {
  auth,
  USERNAME_REGEX,
  createFirebaseUserRecords,
  ensureGoogleUserRecords,
  ensureUserDocsExistInFirestore,
  isUsernameTakenInFirestore,
  loadFirestoreUserProfile,
  loadPublicProfileById,
  mapFirebaseAuthError,
  recordReferralInFirestore,
  resolveEmailForIdentifier,
  runAuthWithRecovery,
  syncUserStatsToFirestore,
} from '../lib/firebase';
import { TRANSLATIONS } from '../i18n/translations';

interface LoginPageProps {
  lang: Lang;
  dark: boolean;
  notice?: string | null;
  pendingVerifyUser?: FirebaseUser | null;
  totalMembers?: number;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onEmailVerified: (fbUser: FirebaseUser) => Promise<void>;
}

export function LoginPage({
  lang,
  dark,
  notice,
  pendingVerifyUser,
  totalMembers = 0,
  onToggleLang,
  onToggleTheme,
  onAuthenticated,
  onEmailVerified,
}: LoginPageProps) {
  const t = TRANSLATIONS[lang];
  const ar = lang === 'ar';
  const initialRefCode = (() => {
    try {
      return (window.localStorage.getItem('sd_ref_code') || '').trim();
    } catch {
      return '';
    }
  })();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialRefCode ? 'register' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialRefCode);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [checkingVerify, setCheckingVerify] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const syncWithBackend = async (fbUser: FirebaseUser, preferredUsername?: string) => {
    const idToken = await fbUser.getIdToken(true);
    let [fsProfile, pubProfile] = await Promise.all([
      loadFirestoreUserProfile(fbUser.uid).catch(() => null),
      loadPublicProfileById(fbUser.uid).catch(() => null),
    ]);
    if (!fsProfile) {
      await ensureUserDocsExistInFirestore(fbUser, preferredUsername).catch(() => {});
      [fsProfile, pubProfile] = await Promise.all([
        loadFirestoreUserProfile(fbUser.uid).catch(() => null),
        loadPublicProfileById(fbUser.uid).catch(() => null),
      ]);
    }
    const codeToSend = referralCode.trim();
    const synced = await apiRequest<{
      user: AuthUser;
      token?: string;
      referralReward?: {
        inviterUid: string;
        inviterName: string;
        referralCode: string;
        ptsEarned: number;
        xpEarned: number;
      };
    }>('/api/auth/firebase-sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({
        idToken,
        username: fsProfile?.username || pubProfile?.username || preferredUsername || '',
        displayName: fsProfile?.displayName || pubProfile?.displayName || fbUser.displayName || '',
        avatarUrl: fsProfile?.avatarUrl || pubProfile?.avatarUrl || fbUser.photoURL || '',
        bio: fsProfile?.bio || pubProfile?.bio || '',
        nameColor: fsProfile?.nameColor || pubProfile?.nameColor || '',
        badge: fsProfile?.badge || pubProfile?.badge || '',
        ...(codeToSend ? { referralCode: codeToSend } : {}),
      }),
    });
    if (synced.referralReward) {
      try {
        window.localStorage.removeItem('sd_ref_code');
      } catch {
        // ignore storage errors
      }
      await recordReferralInFirestore({
        inviterUid: synced.referralReward.inviterUid,
        inviteeUid: synced.user.id,
        referralCode: synced.referralReward.referralCode,
        inviteeName: synced.user.displayName || synced.user.username,
      }).catch(() => {});
      await syncUserStatsToFirestore(synced.user.id, {
        xp: synced.user.xp,
        level: synced.user.level,
        points: synced.user.points,
      }).catch(() => {});
    }
    const useServerReferral = Boolean(synced.referralReward);
    const cloudAuth = useServerReferral ? null : fsProfile || pubProfile;
    const rawLevel = cloudAuth
      ? Math.max(1, Number(cloudAuth.level) || 1)
      : Math.max(1, synced.user.level || 1);
    const rawXp = cloudAuth
      ? Math.max(1, Number(cloudAuth.xp) || 1)
      : Math.max(1, synced.user.xp || 1);
    const finalXp = Math.max(rawXp, rawLevel > 1 ? (rawLevel - 1) * 100 : 1);
    const finalLevel = Math.max(rawLevel, Math.floor(finalXp / 100) + 1);
    const finalPoints = useServerReferral
      ? Math.max(0, synced.user.points || 0)
      : fsProfile && typeof fsProfile.points === 'number'
      ? Math.max(0, Math.floor(fsProfile.points))
      : pubProfile && typeof pubProfile.points === 'number'
      ? Math.max(0, Math.floor(pubProfile.points))
      : Math.max(0, synced.user.points || 0);
    const finalPlan: 'free' | 'premium' | 'pro' =
      fsProfile?.plan === 'pro' || fsProfile?.plan === 'premium' || fsProfile?.plan === 'free'
        ? fsProfile.plan
        : pubProfile?.plan === 'pro' || pubProfile?.plan === 'premium' || pubProfile?.plan === 'free'
        ? pubProfile.plan
        : synced.user.plan;

    const mergedUser: AuthUser = {
      ...synced.user,
      xp: finalXp,
      level: finalLevel,
      points: finalPoints,
      plan: finalPlan,
      planUntil:
        fsProfile && fsProfile.planUntil !== undefined
          ? fsProfile.planUntil
          : synced.user.planUntil || null,
      displayName: fsProfile?.displayName || pubProfile?.displayName || synced.user.displayName || '',
      avatarUrl: fsProfile?.avatarUrl || pubProfile?.avatarUrl || synced.user.avatarUrl || '',
      bio: fsProfile?.bio || pubProfile?.bio || synced.user.bio || '',
      nameColor: fsProfile?.nameColor || pubProfile?.nameColor || synced.user.nameColor,
      badge: fsProfile?.badge ?? pubProfile?.badge ?? synced.user.badge ?? '',
    };

    if (synced.token) setAuthToken(synced.token);
    onAuthenticated(mergedUser);
  };

  const tryLegacyMigration = async (rawIdentifier: string, rawPassword: string) => {
    try {
      const legacy = await apiRequest<{ user: AuthUser; token?: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: rawIdentifier, password: rawPassword }),
      });
      if (!legacy?.user?.email) return false;

      // Migrate legacy account seamlessly into Firebase Auth + Firestore
      const cred = await runAuthWithRecovery(() =>
        createUserWithEmailAndPassword(auth, legacy.user.email, rawPassword)
      );
      await createFirebaseUserRecords(cred.user, legacy.user.username, {
        displayName: legacy.user.displayName,
        avatarUrl: legacy.user.avatarUrl,
        bio: legacy.user.bio,
      }).catch(() => {});
      await runAuthWithRecovery(() => sendEmailVerification(cred.user)).catch(() => {});
      setResendCooldown(60);
      setInfoMsg(
        ar
          ? 'تم نقل حسابك للتخزين السحابي الدائم! أرسلنا رابط تأكيد إلى بريدك الإلكتروني.'
          : 'Your account has been upgraded to permanent cloud storage! We sent a verification link to your email.'
      );
      return true;
    } catch {
      return false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      if (mode === 'reset') {
        const resolved = await resolveEmailForIdentifier(identifier);
        if (!resolved) {
          setError(
            ar
              ? 'لم نجد حساباً بهذا البريد أو اسم المستخدم.'
              : 'No account found with that email or username.'
          );
          return;
        }
        await runAuthWithRecovery(() => sendPasswordResetEmail(auth, resolved));
        setInfoMsg(
          ar
            ? `تم إرسال رابط إعادة تعيين كلمة المرور إلى ${resolved}. تحقّق من بريدك (والرسائل غير المرغوب فيها).`
            : `Password reset link sent to ${resolved}. Please check your inbox and spam folder.`
        );
        return;
      }

      if (mode === 'login') {
        const trimmed = identifier.trim();
        const resolved = await resolveEmailForIdentifier(trimmed);

        if (!resolved) {
          const migrated = await tryLegacyMigration(trimmed, password);
          if (!migrated) {
            setError(
              ar
                ? 'لم نجد حساباً بهذا الاسم أو البريد الإلكتروني.'
                : 'No account found with that username or email.'
            );
          }
          return;
        }

        try {
          const cred = await runAuthWithRecovery(() =>
            signInWithEmailAndPassword(auth, resolved, password)
          );
          if (!cred.user.emailVerified) {
            setInfoMsg(
              ar
                ? 'يرجى تأكيد بريدك الإلكتروني أولاً عبر الرابط المرسل إلى صندوق بريدك.'
                : 'Please verify your email first using the link sent to your inbox.'
            );
            return;
          }
          await syncWithBackend(cred.user);
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
            const migrated = await tryLegacyMigration(trimmed, password);
            if (migrated) return;
          }
          throw err;
        }
      } else {
        const cleanUsername = username.trim();
        const cleanEmail = email.trim().toLowerCase();

        if (!USERNAME_REGEX.test(cleanUsername)) {
          setError(
            ar
              ? 'اسم المستخدم يجب أن يكون 3 إلى 24 حرفاً (أحرف إنجليزية، أرقام، _ . -).'
              : 'Username must be 3-24 characters (letters, numbers, _, ., -).'
          );
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setError(ar ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.');
          return;
        }
        if (password.length < 6) {
          setError(
            ar
              ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.'
              : 'Password must be at least 6 characters.'
          );
          return;
        }

        const taken = await isUsernameTakenInFirestore(cleanUsername);
        if (taken) {
          setError(ar ? 'اسم المستخدم مستخدم بالفعل، اختر اسماً آخر.' : 'This username is already taken.');
          return;
        }

        const cred = await runAuthWithRecovery(() =>
          createUserWithEmailAndPassword(auth, cleanEmail, password)
        );
        await createFirebaseUserRecords(cred.user, cleanUsername).catch(() => {});
        await runAuthWithRecovery(() => sendEmailVerification(cred.user));
        setResendCooldown(60);
        setInfoMsg(
          ar
            ? `تم إنشاء حسابك وإرسال رسالة تأكيد إلى ${cleanEmail}. افتح بريدك واضغط رابط التأكيد ثم اضغط زر المتابعة أدناه.`
            : `Account created! We sent a verification link to ${cleanEmail}. Open your inbox, click the link, then press Continue below.`
        );
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerified = async () => {
    const current = auth.currentUser || pendingVerifyUser;
    if (!current) return;
    setError(null);
    setInfoMsg(null);
    setCheckingVerify(true);
    try {
      await runAuthWithRecovery(() => current.reload());
      if (!auth.currentUser?.emailVerified) {
        setError(
          ar
            ? 'لم يتم تأكيد البريد الإلكتروني بعد. افتح الرابط المرسل لبريدك (وتحقّق من مجلد Spam) ثم حاول مجدداً.'
            : 'Your email is not verified yet. Please click the link sent to your inbox (check Spam/Junk) and try again.'
        );
        return;
      }
      await onEmailVerified(auth.currentUser);
    } catch (err) {
      setError(mapFirebaseAuthError(err, lang));
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleResendVerification = async () => {
    const current = auth.currentUser || pendingVerifyUser;
    if (!current || resendCooldown > 0) return;
    setError(null);
    setInfoMsg(null);
    setResending(true);
    try {
      await runAuthWithRecovery(() => sendEmailVerification(current));
      setResendCooldown(60);
      setInfoMsg(
        ar
          ? `تمت إعادة إرسال رسالة التأكيد إلى ${current.email}.`
          : `Verification email resent to ${current.email}.`
      );
    } catch (err) {
      setError(mapFirebaseAuthError(err, lang));
    } finally {
      setResending(false);
    }
  };

  const handleCancelVerify = async () => {
    setError(null);
    setInfoMsg(null);
    await signOut(auth).catch(() => {});
    setAuthToken(null);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await runAuthWithRecovery(() => signInWithPopup(auth, provider));
      await ensureGoogleUserRecords(cred.user).catch(() => {});
      await syncWithBackend(cred.user);
    } catch (err) {
      setError(mapFirebaseAuthError(err, lang));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#F4F7FB] px-4 py-10 text-slate-900 dark:bg-[#070E19] dark:text-slate-100">
      {/* Ambient subtle accents */}
      <div className="pointer-events-none fixed -top-32 start-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-[#14C8A5]/15 blur-3xl rtl:translate-x-1/2" />
      <div className="pointer-events-none fixed bottom-0 end-0 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" />

      {/* Top corner toggles */}
      <div className="fixed end-4 top-4 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleLang}
          className="sd-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold dark:border-slate-700 dark:bg-[#1E293B]"
        >
          <Globe className="h-3.5 w-3.5 text-[#14C8A5]" />
          {lang === 'en' ? 'العربية' : 'EN'}
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="sd-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#1E293B]"
        >
          {dark ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-md space-y-6 lg:grid lg:max-w-5xl lg:grid-cols-12 lg:items-center lg:gap-12 lg:space-y-0">
        {/* Desktop / PC Showcase Panel */}
        <section className="hidden lg:col-span-7 lg:block lg:space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#14C8A5]/35 bg-[#14C8A5]/10 px-3.5 py-1.5 text-xs font-bold text-[#0EA587] dark:text-[#7CEAD4]">
            <Monitor className="h-3.5 w-3.5 text-[#14C8A5]" />
            <span>{ar ? 'متاح على الكمبيوتر والهاتف' : 'Built for PC & Mobile'}</span>
            {totalMembers > 0 && (
              <>
                <span className="text-[#14C8A5]/50">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Users className="h-3.5 w-3.5 text-[#14C8A5]" />
                  {totalMembers.toLocaleString()} {ar ? 'عضو' : 'members'}
                </span>
              </>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/40 shadow-[0_0_20px_rgba(20,200,165,0.22)]">
                <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
                  <path d="M12 2 21 7v10l-9 5-9-5V7l9-5Zm0 3.2L6 8.6v6.8l6 3.4 6-3.4V8.6l-6-3.4Zm-1.5 3.6L16 12l-5.5 3.2V8.8Z" />
                </svg>
              </div>
              <h1 className="font-display text-4xl font-extrabold tracking-tight">
                Steam <span className="text-[#14C8A5]">Family</span>
              </h1>
            </div>
            <h2 className="text-balance font-display text-2xl font-bold leading-snug text-slate-800 dark:text-slate-100">
              {ar
                ? 'منصة الحسابات الموثّقة والمكافآت اليومية على الكمبيوتر والهاتف'
                : 'Verified Steam Accounts, Lucky Wheel & Digital Store — Ready on PC'}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {ar
                ? 'تصفّح حسابات ستيم موثوقة، اجمع النقاط عبر عجلة الحظ والمهام، شارك في السحوبات واستبدل مكافآتك من أي متصفح كمبيوتر أو هاتف بحساب سحابي دائم.'
                : 'Browse verified Steam game accounts, spin the daily Lucky Wheel, join community giveaways, and redeem store rewards seamlessly across Windows, macOS, Linux, and mobile.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="sd-glass rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#243B55]">
              <ShieldCheck className="h-5 w-5 text-[#14C8A5]" />
              <p className="mt-2 font-display text-sm font-extrabold">
                {ar ? 'حسابات ستيم موثقة' : 'Steam-Verified Drops'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {ar ? 'بحث سريع عن الألعاب والحسابات المجانية وبالنقاط.' : 'Instant desktop search across free, points & VIP drops.'}
              </p>
            </div>
            <div className="sd-glass rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#243B55]">
              <Disc3 className="h-5 w-5 text-[#F5B942]" />
              <p className="mt-2 font-display text-sm font-extrabold">
                {ar ? 'عجلة الحظ اليومية' : 'Daily Lucky Wheel'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {ar ? 'اربح نقاطاً ومكافآت يومية بسهولة من متصفحك.' : 'Win 1–4 points per spin and level up your profile.'}
              </p>
            </div>
            <div className="sd-glass rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#243B55]">
              <ShoppingBag className="h-5 w-5 text-sky-400" />
              <p className="mt-2 font-display text-sm font-extrabold">
                {ar ? 'المتجر والرتب' : 'Digital Store & Ranks'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {ar ? 'استبدل نقاطك ببطاقات ومزايا حصرية وتنافس في الترتيب.' : 'Redeem points for products, badges & leaderboard rank.'}
              </p>
            </div>
            <div className="sd-glass rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#243B55]">
              <Gift className="h-5 w-5 text-emerald-400" />
              <p className="mt-2 font-display text-sm font-extrabold">
                {ar ? 'تزامن كامل PC و هاتف' : 'PC & Mobile Sync'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {ar ? 'حساب سحابي واحد يحفظ نقاطك على جميع أجهزتك.' : 'Cloud profile preserves your points & unlocks everywhere.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Monitor className="h-3.5 w-3.5 text-[#14C8A5]" /> Windows / macOS / Linux
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-[#14C8A5]" /> Android / iOS
            </span>
          </div>
        </section>

        <div className="space-y-6 lg:col-span-5">
        {/* Brand mark (mobile / compact viewports) */}
        <div className="text-center lg:hidden">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/40">
            <svg viewBox="0 0 24 24" className="h-7 w-7 fill-current" aria-hidden="true">
              <path d="M12 2 21 7v10l-9 5-9-5V7l9-5Zm0 3.2L6 8.6v6.8l6 3.4 6-3.4V8.6l-6-3.4Zm-1.5 3.6L16 12l-5.5 3.2V8.8Z" />
            </svg>
          </div>
          <p className="font-display text-3xl font-extrabold tracking-tight">
            Steam <span className="text-[#14C8A5]">Family</span>
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {pendingVerifyUser
              ? ar
                ? 'أكّد بريدك الإلكتروني لتفعيل حسابك'
                : 'Verify your email to activate your account'
              : mode === 'login'
              ? t.loginSubtitle
              : mode === 'register'
              ? t.createAccountSubtitle
              : ar
              ? 'استعادة كلمة المرور عبر البريد الإلكتروني'
              : 'Reset your password via email'}
          </p>
        </div>

        {/* Verification Screen */}
        {pendingVerifyUser ? (
          <div className="space-y-4 rounded-[24px] border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700/70 dark:bg-[#1E293B]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5]">
              <MailCheck className="h-7 w-7" />
            </div>

            <div className="text-center">
              <h2 className="text-lg font-extrabold">
                {ar ? 'تحقّق من بريدك الإلكتروني' : 'Check your email inbox'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-300">
                {ar
                  ? 'أرسلنا رابط تأكيد حقيقي إلى:'
                  : 'We sent a verification link to:'}
              </p>
              <p className="mt-1 break-all text-sm font-bold text-[#14C8A5]">
                {pendingVerifyUser.email}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {ar
                  ? 'افتح الرابط داخل الرسالة لتفعيل حسابك (تحقّق أيضاً من مجلد الرسائل غير المرغوب فيها Spam / Junk).'
                  : 'Click the link inside the email to activate your account (also check your Spam/Junk folder).'}
              </p>
            </div>

            {infoMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-[#14C8A5]/40 bg-[#14C8A5]/10 px-3.5 py-2.5 text-xs font-medium text-[#14C8A5]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-500 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleCheckVerified}
              disabled={checkingVerify}
              className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14C8A5] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587] disabled:opacity-60"
            >
              {checkingVerify ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {ar ? 'أكدت بريدي الإلكتروني — متابعة' : "I've verified my email — Continue"}
            </button>

            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resending || resendCooldown > 0}
              className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 hover:border-[#14C8A5] disabled:opacity-60 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200"
            >
              {resending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {resendCooldown > 0
                ? ar
                  ? `إعادة الإرسال بعد ${resendCooldown} ثانية`
                  : `Resend available in ${resendCooldown}s`
                : ar
                ? 'إعادة إرسال رابط التأكيد'
                : 'Resend verification email'}
            </button>

            <button
              type="button"
              onClick={handleCancelVerify}
              className="sd-press inline-flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-red-400 dark:text-slate-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              {ar ? 'تسجيل الخروج أو استخدام بريد آخر' : 'Sign out or use a different email'}
            </button>
          </div>
        ) : (
          /* Auth Card */
          <div className="sd-fade-up sd-glass-teal rounded-[24px] border border-slate-200 bg-white p-6 shadow-xl dark:border-[#14C8A5]/30">
            {/* Segmented mode switch */}
            {mode !== 'reset' && (
              <div className="mb-5 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-[#0F172A]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className={`sd-press rounded-lg py-2 text-sm font-bold ${
                    mode === 'login'
                      ? 'bg-[#14C8A5] text-[#0B1120] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {t.signIn}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className={`sd-press rounded-lg py-2 text-sm font-bold ${
                    mode === 'register'
                      ? 'bg-[#14C8A5] text-[#0B1120] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {t.register}
                </button>
              </div>
            )}

            {notice && (
              <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                {notice}
              </div>
            )}

            {referralCode.trim().length >= 3 && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#F5B942]/45 bg-[#F5B942]/12 px-3.5 py-2.5 text-xs font-bold text-[#F5B942]">
                <Gift className="h-4 w-4 shrink-0" />
                <span>
                  {ar
                    ? 'دعاك صديق! سجّل الآن لتحصل على +10 نقاط و +15 XP مجاناً'
                    : 'Invited by a friend! Sign up to earn +10 pts & +15 XP'}
                </span>
              </div>
            )}

            {infoMsg && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#14C8A5]/40 bg-[#14C8A5]/10 px-3.5 py-2.5 text-xs font-medium text-[#14C8A5]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            {mode !== 'reset' && (
              <>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading || loading}
                  className="sd-press mb-4 inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-bold text-slate-800 hover:border-[#14C8A5] disabled:opacity-60 dark:border-slate-600 dark:bg-[#0F172A] dark:text-slate-100"
                >
                  {googleLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#14C8A5]" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                  )}
                  {ar ? 'المتابعة باستخدام Google' : 'Continue with Google'}
                </button>
                <div className="mb-4 flex items-center gap-3 text-[11px] font-semibold text-slate-400">
                  <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                  <span>{ar ? 'أو بالبريد الإلكتروني / اسم المستخدم' : 'OR EMAIL / USERNAME'}</span>
                  <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'login' || mode === 'reset' ? (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {ar ? 'البريد الإلكتروني أو اسم المستخدم' : 'Email or Username'}
                  </span>
                  <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <input
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={ar ? 'you@example.com أو اسم المستخدم' : 'you@example.com or username'}
                      className="w-full bg-transparent text-sm outline-none"
                    />
                  </div>
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {ar ? 'اسم المستخدم' : 'Username'}
                    </span>
                    <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
                      <User className="h-4 w-4 text-slate-400" />
                      <input
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="GamerOmar"
                        className="w-full bg-transparent text-sm outline-none"
                      />
                    </div>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {ar ? 'البريد الإلكتروني' : 'Email Address'}
                    </span>
                    <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
                      <Mail className="h-4 w-4 text-slate-400" />
                      <input
                        required
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full bg-transparent text-sm outline-none"
                      />
                    </div>
                  </label>
                </>
              )}

              {mode !== 'reset' && (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {ar ? 'كلمة المرور' : 'Password'}
                  </span>
                  <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]">
                    <Lock className="h-4 w-4 text-slate-400" />
                    <input
                      required
                      type="password"
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-transparent text-sm outline-none"
                    />
                  </div>
                </label>
              )}

              {mode === 'register' && (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {ar ? 'كود الإحالة (اختياري — +10 نقاط)' : 'Referral Code (optional — +10 pts)'}
                  </span>
                  <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 focus-within:border-[#F5B942] dark:border-slate-700 dark:bg-[#0F172A]">
                    <Gift className="h-4 w-4 text-[#F5B942]" />
                    <input
                      value={referralCode}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 32);
                        setReferralCode(val);
                        try {
                          if (val.trim()) window.localStorage.setItem('sd_ref_code', val.trim());
                          else window.localStorage.removeItem('sd_ref_code');
                        } catch {
                          // ignore storage errors
                        }
                      }}
                      placeholder={ar ? 'مثال: SD1A2B3C4D' : 'e.g. SD1A2B3C4D'}
                      className="w-full bg-transparent font-mono text-sm uppercase outline-none"
                    />
                  </div>
                </label>
              )}

              {error && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-500 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="sd-press sd-sheen inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#14C8A5] to-[#0EA587] py-3 text-sm font-extrabold text-[#07101C] shadow-[0_6px_22px_rgba(20,200,165,0.28)] hover:brightness-105 disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === 'login'
                  ? t.signIn
                  : mode === 'register'
                  ? t.register
                  : ar
                  ? 'إرسال رابط إعادة التعيين'
                  : 'Send Reset Link'}
              </button>

              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {ar ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                </button>
              ) : mode === 'reset' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfoMsg(null);
                  }}
                  className="inline-flex w-full items-center justify-center text-xs font-semibold text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
                >
                  {ar ? 'العودة لتسجيل الدخول' : 'Back to sign in'}
                </button>
              ) : null}
            </form>

            <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-700/70 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#14C8A5]" />
                {ar ? 'حسابات دائمة ومحمية' : 'Permanent cloud accounts'}
              </span>
              <a
                href={TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-[#38BDF8] hover:underline"
              >
                <Send className="h-3.5 w-3.5" />
                {TELEGRAM_HANDLE}
              </a>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
