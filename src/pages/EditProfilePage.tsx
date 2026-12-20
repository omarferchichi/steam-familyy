import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Crown,
  Link2,
  Loader2,
  Lock,
  Palette,
  Shield,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { AuthUser, Lang } from '../types/steamdrop';
import { apiRequest } from '../lib/api';
import { auth, mapFirebaseAuthError, syncProfileFieldsToFirestore } from '../lib/firebase';
import {
  BADGE_OPTIONS,
  NAME_COLOR_SWATCHES,
  ProfileBadgeIcon,
  UserAvatar,
  getNameTextClass,
  getNameTextStyle,
} from '../lib/nameStyles';

interface EditProfilePageProps {
  lang: Lang;
  user: AuthUser;
  onBack: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onOpenPremium: () => void;
}

export function EditProfilePage({
  lang,
  user,
  onBack,
  onUserUpdated,
  onOpenPremium,
}: EditProfilePageProps) {
  const [tab, setTab] = useState<'customization' | 'security'>('customization');
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [nameColor, setNameColor] = useState(user.nameColor || '#E2E8F0');
  const [badge, setBadge] = useState(user.badge || '');

  const [savingName, setSavingName] = useState(false);
  const [savingPic, setSavingPic] = useState(false);
  const [savingPremium, setSavingPremium] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const isPremium = user.plan !== 'free';
  const shownName = displayName.trim() || user.displayName || user.username;
  const isDataUrl = avatarUrl.startsWith('data:image/');

  const saveProfilePatch = async (
    payload: Record<string, unknown>,
    successMsg: string,
    setBusy: (v: boolean) => void
  ) => {
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      let nextUser: AuthUser = {
        ...user,
        ...(typeof payload.username === 'string' ? { username: payload.username } : {}),
        ...(typeof payload.displayName === 'string' ? { displayName: payload.displayName } : {}),
        ...(typeof payload.avatarUrl === 'string' ? { avatarUrl: payload.avatarUrl } : {}),
        ...(typeof payload.bio === 'string' ? { bio: payload.bio } : {}),
        ...(typeof payload.nameColor === 'string' ? { nameColor: payload.nameColor } : {}),
        ...(typeof payload.badge === 'string' ? { badge: payload.badge } : {}),
      };
      let serverOk = false;
      try {
        const res = await apiRequest<{ user: AuthUser }>('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        nextUser = res.user;
        serverOk = true;
      } catch {
        // Fall through to direct Firestore persistence
      }
      let cloudOk = false;
      if (auth.currentUser) {
        cloudOk = await syncProfileFieldsToFirestore(auth.currentUser.uid, {
          username: typeof payload.username === 'string' ? nextUser.username : undefined,
          previousUsername: typeof payload.username === 'string' ? user.username : undefined,
          displayName: typeof payload.displayName === 'string' ? nextUser.displayName : undefined,
          avatarUrl: typeof payload.avatarUrl === 'string' ? nextUser.avatarUrl : undefined,
          bio: typeof payload.bio === 'string' ? nextUser.bio : undefined,
          nameColor: typeof payload.nameColor === 'string' ? nextUser.nameColor : undefined,
          badge: typeof payload.badge === 'string' ? nextUser.badge : undefined,
        });
      }
      if (!serverOk && !cloudOk) {
        throw new Error(lang === 'ar' ? 'تعذّر حفظ التعديلات. حاول مرة أخرى.' : 'Could not save changes. Please retry.');
      }
      onUserUpdated(nextUser);
      setNotice(successMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDisplayName = () => {
    saveProfilePatch(
      { displayName: displayName.trim() },
      lang === 'ar' ? 'تم حفظ اسم العرض بنجاح.' : 'Display name saved.',
      setSavingName
    );
  };

  const handleSavePicture = () => {
    saveProfilePatch(
      { avatarUrl: avatarUrl.trim() },
      lang === 'ar' ? 'تم حفظ صورة الملف الشخصي.' : 'Profile picture saved.',
      setSavingPic
    );
  };

  const handleRemovePicture = async () => {
    setAvatarUrl('');
    await saveProfilePatch(
      { avatarUrl: '' },
      lang === 'ar' ? 'تم حذف صورة الملف الشخصي.' : 'Profile picture removed.',
      setSavingPic
    );
  };

  const resizeImageToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(lang === 'ar' ? 'تعذّرت قراءة الصورة.' : 'Could not read image file.'));
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        // Preserve small animated GIFs directly
        if (file.type === 'image/gif' && file.size <= 350 * 1024 && result.startsWith('data:image/gif;base64,')) {
          resolve(result);
          return;
        }
        const img = new Image();
        img.onerror = () =>
          reject(new Error(lang === 'ar' ? 'الملف المحدد ليس صورة صالحة.' : 'Selected file is not a valid image.'));
        img.onload = () => {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error(lang === 'ar' ? 'تعذّرت معالجة الصورة.' : 'Could not process image.'));
            return;
          }
          // Center-crop to square
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          let encoded = canvas.toDataURL('image/webp', 0.85);
          if (!encoded.startsWith('data:image/webp;base64,')) {
            encoded = canvas.toDataURL('image/jpeg', 0.86);
          }
          resolve(encoded);
        };
        img.src = result;
      };
      reader.readAsDataURL(file);
    });

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setError(null);

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setError(
        lang === 'ar'
          ? 'يرجى اختيار صورة بصيغة JPG أو PNG أو WebP أو GIF.'
          : 'Please choose a JPG, PNG, WebP, or GIF image.'
      );
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError(
        lang === 'ar'
          ? 'حجم الصورة كبير جداً (الحد الأقصى 12 ميجابايت قبل التصغير).'
          : 'Image is too large (max 12 MB before compression).'
      );
      return;
    }

    setSavingPic(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      let nextUser: AuthUser = { ...user, avatarUrl: dataUrl };
      let serverOk = false;
      try {
        const res = await apiRequest<{ user: AuthUser }>('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({ avatarUrl: dataUrl }),
        });
        nextUser = res.user;
        serverOk = true;
      } catch {
        // Fall through to direct Firestore persistence
      }
      const nextAvatar = nextUser.avatarUrl || dataUrl;
      let cloudOk = false;
      if (auth.currentUser) {
        cloudOk = await syncProfileFieldsToFirestore(auth.currentUser.uid, { avatarUrl: nextAvatar });
      }
      if (!serverOk && !cloudOk) {
        throw new Error(lang === 'ar' ? 'تعذّر حفظ الصورة. حاول مرة أخرى.' : 'Could not save picture. Please retry.');
      }
      setAvatarUrl(nextAvatar);
      onUserUpdated({ ...nextUser, avatarUrl: nextAvatar });
      setShowUrlInput(false);
      setNotice(
        lang === 'ar'
          ? 'تم رفع وحفظ صورة ملفك الشخصي بنجاح!'
          : 'Profile picture uploaded and saved!'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
          ? 'فشل رفع الصورة.'
          : 'Failed to upload picture.'
      );
    } finally {
      setSavingPic(false);
    }
  };

  const handleSavePremium = () => {
    if (!isPremium) {
      onOpenPremium();
      return;
    }
    saveProfilePatch(
      { nameColor, badge },
      lang === 'ar' ? 'تم حفظ تخصيصات البريميوم.' : 'Premium customizations saved.',
      setSavingPremium
    );
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    if (newPassword.length < 6) {
      setError(lang === 'ar' ? 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' : 'New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'New passwords do not match.');
      return;
    }
    setSavingPass(true);
    try {
      const fbUser = auth.currentUser;
      if (fbUser && fbUser.email) {
        const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
        await reauthenticateWithCredential(fbUser, cred);
        await updatePassword(fbUser, newPassword);
      } else {
        await apiRequest('/api/profile/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(lang === 'ar' ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.');
    } catch (err) {
      setError(mapFirebaseAuthError(err, lang));
    } finally {
      setSavingPass(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-6">
      <button
        type="button"
        onClick={onBack}
        className="sd-press inline-flex items-center gap-1.5 text-sm font-semibold text-slate-400 hover:text-[#14C8A5]"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
        {lang === 'ar' ? 'رجوع' : 'Back'}
      </button>

      <h1 className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">
        {lang === 'ar' ? 'تعديل الملف الشخصي' : 'Edit Profile'}
      </h1>

      {/* Segmented pill tabs matching screenshot */}
      <div className="grid grid-cols-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5 dark:border-slate-700/70 dark:bg-[#192231]">
        <button
          type="button"
          onClick={() => {
            setTab('customization');
            setNotice(null);
            setError(null);
          }}
          className={`sd-press inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-extrabold transition-colors ${
            tab === 'customization'
              ? 'bg-[#14C8A5] text-white dark:text-[#0B1120]'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          <User className="h-4 w-4" />
          {lang === 'ar' ? 'التخصيص' : 'Customization'}
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('security');
            setNotice(null);
            setError(null);
          }}
          className={`sd-press inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-extrabold transition-colors ${
            tab === 'security'
              ? 'bg-[#14C8A5] text-white dark:text-[#0B1120]'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          <Shield className="h-4 w-4" />
          {lang === 'ar' ? 'الأمان' : 'Security'}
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

      {tab === 'customization' ? (
        <div className="space-y-5">
          {/* Outer CUSTOMIZATION container matching screenshot */}
          <div className="space-y-4 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#192231]">
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-400">
              <User className="h-4 w-4" />
              {lang === 'ar' ? 'التخصيص' : 'CUSTOMIZATION'}
            </p>

            {/* DISPLAY NAME card */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700/70 dark:bg-[#141D2B]">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-300">
                <User className="h-3.5 w-3.5 text-slate-400" />
                {lang === 'ar' ? 'اسم العرض' : 'DISPLAY NAME'}
              </p>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? (
                  <>
                    هذا هو الاسم الذي يراه الآخرون في ملفك الشخصي. اسم الدخول الخاص بك (
                    <span className="font-bold text-slate-900 dark:text-white">{user.username}</span>) يبقى كما هو.
                  </>
                ) : (
                  <>
                    This is the name others see on your profile. Your login username (
                    <span className="font-bold text-slate-900 dark:text-white">{user.username}</span>) stays the same.
                  </>
                )}
              </p>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={32}
                placeholder={lang === 'ar' ? 'أدخل اسم عرض...' : 'Enter a display name...'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
              />
              <button
                type="button"
                disabled={savingName}
                onClick={handleSaveDisplayName}
                className="sd-press w-full rounded-xl bg-[#0EA587] py-2.5 text-sm font-extrabold text-white hover:bg-[#14C8A5] hover:text-[#0B1120] disabled:opacity-60"
              >
                {lang === 'ar' ? 'حفظ اسم العرض' : 'Save Display Name'}
              </button>
            </div>

            {/* PROFILE PICTURE card */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700/70 dark:bg-[#141D2B]">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-300">
                <Camera className="h-3.5 w-3.5 text-slate-400" />
                {lang === 'ar' ? 'صورة الملف الشخصي' : 'PROFILE PICTURE'}
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileSelected}
                className="hidden"
              />

              <div className="flex justify-center py-2">
                <button
                  type="button"
                  disabled={savingPic}
                  onClick={() => fileInputRef.current?.click()}
                  title={lang === 'ar' ? 'اختر صورة من جهازك' : 'Choose a photo from your device'}
                  className="sd-press group relative rounded-full focus:outline-none focus:ring-2 focus:ring-[#14C8A5]"
                >
                  <UserAvatar
                    name={shownName}
                    avatarUrl={avatarUrl.trim() || undefined}
                    sizeClass="h-24 w-24 text-2xl"
                    className="border-2 border-slate-500/60 transition-opacity group-hover:opacity-85"
                  />
                  <span className="absolute bottom-0 end-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#141D2B] bg-[#14C8A5] text-[#0B1120] shadow-md">
                    {savingPic ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                  </span>
                </button>
              </div>

              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'اختر صورة من هاتفك أو الكمبيوتر (JPG / PNG / WebP / GIF).'
                  : 'Upload a photo directly from your phone or PC (JPG, PNG, WebP, or GIF).'}
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={savingPic}
                  onClick={() => fileInputRef.current?.click()}
                  className="sd-press inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0EA587] py-2.5 text-sm font-extrabold text-white hover:bg-[#14C8A5] hover:text-[#0B1120] disabled:opacity-60"
                >
                  {savingPic ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {lang === 'ar' ? 'اختيار صورة من الجهاز' : 'Choose from Device'}
                </button>

                {avatarUrl.trim() && (
                  <button
                    type="button"
                    disabled={savingPic}
                    onClick={handleRemovePicture}
                    aria-label={lang === 'ar' ? 'حذف الصورة' : 'Remove picture'}
                    className="sd-press inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    {lang === 'ar' ? 'حذف' : 'Remove'}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowUrlInput((v) => !v)}
                className="inline-flex w-full items-center justify-center gap-1.5 pt-1 text-[11px] font-semibold text-slate-400 hover:text-[#14C8A5]"
              >
                <Link2 className="h-3.5 w-3.5" />
                {showUrlInput
                  ? lang === 'ar'
                    ? 'إخفاء رابط الصورة'
                    : 'Hide image URL option'
                  : lang === 'ar'
                  ? 'أو الصق رابط صورة'
                  : 'Or paste an image URL'}
              </button>

              {showUrlInput && (
                <div className="space-y-2.5 pt-1">
                  <input
                    value={isDataUrl ? '' : avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="https://example.com/avatar.jpg"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
                  />
                  <button
                    type="button"
                    disabled={savingPic}
                    onClick={handleSavePicture}
                    className="sd-press w-full rounded-xl border border-[#14C8A5]/45 bg-[#14C8A5]/10 py-2 text-xs font-extrabold text-[#14C8A5] hover:bg-[#14C8A5]/20 disabled:opacity-60"
                  >
                    {lang === 'ar' ? 'حفظ الرابط' : 'Save Image URL'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* PREMIUM CUSTOMIZATION gold-accented card matching screenshot */}
          <div className="space-y-4 rounded-[22px] border border-[#F5B942]/35 bg-[#1B1F27] p-5 text-white shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Crown className="h-5 w-5 shrink-0 text-[#F5B942]" />
                <h2 className="font-display text-base font-extrabold uppercase tracking-wide text-[#F5B942]">
                  {lang === 'ar' ? 'تخصيص البريميوم' : 'PREMIUM CUSTOMIZATION'}
                </h2>
              </div>
              {!isPremium && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#F5B942]/45 bg-[#F5B942]/10 px-2.5 py-1 text-[11px] font-bold text-[#F5B942]">
                  <Lock className="h-3 w-3" />
                  {lang === 'ar' ? 'مغلق' : 'Locked'}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-400">
              {isPremium
                ? lang === 'ar'
                  ? 'اختر لون اسمك والشارة لتظهر في المتصدرين والحسابات والملف الشخصي.'
                  : 'Choose your name color and badge displayed across the leaderboard, listings, and profile.'
                : lang === 'ar'
                ? 'قم بالترقية إلى Premium أو Pro لفتح هذه التخصيصات.'
                : 'Upgrade to Premium or Pro to unlock these customizations.'}
            </p>

            {/* Live preview */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-700/70 bg-[#111827] px-3.5 py-2.5 text-sm">
              <span className="text-xs text-slate-500">{lang === 'ar' ? 'معاينة:' : 'Preview:'}</span>
              <span
                key={nameColor}
                className={`text-base font-extrabold ${getNameTextClass(nameColor)}`}
                style={getNameTextStyle(nameColor)}
              >
                {shownName}
              </span>
              <ProfileBadgeIcon badge={badge} className="h-4 w-4 shrink-0" />
            </div>

            {/* Name Color Swatches */}
            <div className="space-y-2.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                <Palette className="h-3.5 w-3.5 text-slate-400" />
                {lang === 'ar' ? 'لون الاسم' : 'Name Color'}
              </p>
              <div className="grid grid-cols-7 gap-2.5">
                {NAME_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    title={swatch.label}
                    disabled={!isPremium}
                    onClick={() => setNameColor(swatch.id)}
                    style={swatch.style}
                    className={`h-9 w-9 rounded-full border-2 transition-transform ${
                      swatch.animated ? 'sd-swatch-animated' : ''
                    } ${
                      nameColor === swatch.id
                        ? 'scale-105 border-white ring-2 ring-[#F5B942]'
                        : 'border-transparent hover:scale-105'
                    } ${!isPremium ? 'cursor-not-allowed opacity-70' : ''}`}
                  />
                ))}
              </div>
            </div>

            {/* Badge Grid matching screenshot */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-300">
                {lang === 'ar' ? 'الشارة' : 'Badge'}
              </p>
              <div className="flex flex-wrap gap-2">
                {BADGE_OPTIONS.map((b) => {
                  const Icon = b.Icon;
                  const active = badge === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={!isPremium}
                      onClick={() => setBadge(active ? '' : b.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        active
                          ? 'border-[#F5B942] bg-[#F5B942]/15 text-[#F5B942]'
                          : 'border-slate-700 bg-[#141D2B] text-slate-300 hover:border-slate-500'
                      } ${!isPremium ? 'cursor-not-allowed opacity-65' : ''}`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${b.color}`} />
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={savingPremium}
              onClick={handleSavePremium}
              className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#F5B942]/50 bg-[#141D2B] py-3 text-sm font-extrabold text-[#F5B942] hover:bg-[#F5B942]/15"
            >
              <Crown className="h-4 w-4" />
              {isPremium
                ? lang === 'ar'
                  ? 'حفظ تخصيصات البريميوم'
                  : 'Save Premium Customizations'
                : lang === 'ar'
                ? 'افتح تخصيصات البريميوم'
                : 'Unlock premium customizations'}
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handlePasswordChange}
          className="space-y-4 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#192231]"
        >
          <div>
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-400">
              <Shield className="h-4 w-4" />
              {lang === 'ar' ? 'الأمان وكلمة المرور' : 'SECURITY'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? `البريد الإلكتروني: ${user.email}` : `Account email: ${user.email}`}
            </p>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-400">
              {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
            </span>
            <input
              required
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-400">
              {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
            </span>
            <input
              required
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-400">
              {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
            </span>
            <input
              required
              type="password"
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <button
            type="submit"
            disabled={savingPass}
            className="sd-press w-full rounded-xl bg-[#14C8A5] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587] disabled:opacity-60"
          >
            {lang === 'ar' ? 'تغيير كلمة المرور' : 'Update Password'}
          </button>
        </form>
      )}
    </div>
  );
}
