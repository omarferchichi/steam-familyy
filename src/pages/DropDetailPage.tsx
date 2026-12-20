import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  MessageSquare,
  Heart,
  Lock,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Send,
  CheckCircle2,
  ExternalLink,
  Crown,
  ShieldAlert,
  Pin,
  PinOff,
  Trash2,
  Ban,
  Loader2,
  Coins,
} from 'lucide-react';
import { AuthUser, DropComment, DropItem, Lang } from '../types/steamdrop';
import { apiRequest, timeAgo } from '../lib/api';
import { TRANSLATIONS } from '../i18n/translations';
import { ReportModal } from '../components/ReportModal';
import {
  checkCloudUnlockCredentials,
  deleteCommentFromFirestore,
  deleteDropFromFirestore,
  isOwnerEmail,
  loadCommentsFromFirestore,
  loadDropByIdFromFirestore,
  loadLikesFromFirestore,
  recordUnlockReceiptInFirestore,
  saveCommentToFirestore,
  saveDropToFirestore,
  toggleLikeInFirestore,
  unlockDropInFirestore,
} from '../lib/firebase';
import { ProfileBadgeIcon, UserAvatar, getNameTextClass, getNameTextStyle } from '../lib/nameStyles';

interface DropDetailPageProps {
  dropId: string;
  lang: Lang;
  user: AuthUser;
  onBack: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onMessagePublisher: (username: string) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenPremium: () => void;
  onOpenEarnPoints?: (reason?: string) => void;
  onDeleted?: () => void;
}

export function DropDetailPage({
  dropId,
  lang,
  user,
  onBack,
  onUserUpdated,
  onMessagePublisher,
  onOpenProfile,
  onOpenPremium,
  onOpenEarnPoints,
  onDeleted,
}: DropDetailPageProps) {
  const t = TRANSLATIONS[lang];
  const isOwnerAdmin = isOwnerEmail(user.email);
  const [drop, setDrop] = useState<DropItem | null>(null);
  const [comments, setComments] = useState<DropComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [creds, setCreds] = useState<{ accountUsername: string; accountPassword: string; instructions: string } | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setCreds(null);
    setUnlockError(null);

    apiRequest<{ drop: DropItem; comments: DropComment[] }>(`/api/drops/${dropId}`)
      .then(async (data) => {
        const [cloudDrop, cloudComments, cloudLikes] = await Promise.all([
          loadDropByIdFromFirestore(dropId).catch(() => null),
          loadCommentsFromFirestore(dropId).catch(() => [] as DropComment[]),
          loadLikesFromFirestore(dropId).catch(() => ({ count: 0, likedByMe: false })),
        ]);

        const seenIds = new Set(data.comments.map((c) => c.id));
        const mergedComments = [...data.comments, ...cloudComments.filter((c) => !seenIds.has(c.id))].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );

        const mergedDrop: DropItem = {
          ...data.drop,
          ...(cloudDrop
            ? {
                title: cloudDrop.title || data.drop.title,
                description: cloudDrop.description || data.drop.description,
                games: cloudDrop.games.length > 0 ? cloudDrop.games : data.drop.games,
                gamesCount: cloudDrop.games.length > 0 ? cloudDrop.gamesCount : data.drop.gamesCount,
                pointsCost: cloudDrop.pointsCost,
                unlockRequirement: cloudDrop.unlockRequirement,
                access: cloudDrop.access,
                status: cloudDrop.status,
                pinned: cloudDrop.pinned,
                instructions: cloudDrop.instructions || data.drop.instructions,
              }
            : {}),
          likedByMe: data.drop.likedByMe || cloudLikes.likedByMe,
          likesCount: Math.max(data.drop.likesCount, cloudLikes.count),
          commentsCount: Math.max(data.drop.commentsCount, mergedComments.length),
        };
        setDrop(mergedDrop);
        setComments(mergedComments);

        if (mergedDrop.unlockedByMe && mergedDrop.credentialsAvailable !== false) {
          apiRequest<{ accountUsername: string; accountPassword: string; instructions: string; user: AuthUser }>(
            `/api/drops/${dropId}/unlock`,
            { method: 'POST' }
          )
            .then((u) => {
              setCreds({
                accountUsername: u.accountUsername,
                accountPassword: u.accountPassword,
                instructions: u.instructions,
              });
              void recordUnlockReceiptInFirestore(mergedDrop);
            })
            .catch(async () => {
              const cloudCreds = await checkCloudUnlockCredentials(dropId, mergedDrop.publisherId).catch(() => null);
              if (cloudCreds) setCreds(cloudCreds);
            });
        } else {
          const cloudCreds = await checkCloudUnlockCredentials(dropId, mergedDrop.publisherId).catch(() => null);
          if (cloudCreds) {
            setCreds(cloudCreds);
            setDrop((prev) => (prev ? { ...prev, unlockedByMe: true, credentialsAvailable: true } : prev));
          }
        }
      })
      .catch(async (err) => {
        const [cloudDrop, cloudComments, cloudLikes] = await Promise.all([
          loadDropByIdFromFirestore(dropId).catch(() => null),
          loadCommentsFromFirestore(dropId).catch(() => [] as DropComment[]),
          loadLikesFromFirestore(dropId).catch(() => ({ count: 0, likedByMe: false })),
        ]);
        if (cloudDrop) {
          const cloudCreds = await checkCloudUnlockCredentials(dropId, cloudDrop.publisherId).catch(() => null);
          const isUnlockedForViewer = Boolean(cloudCreds) || isOwnerAdmin || cloudDrop.publisherId === user.id;
          setDrop({
            ...cloudDrop,
            likedByMe: cloudLikes.likedByMe,
            likesCount: cloudLikes.count,
            commentsCount: cloudComments.length,
            unlockedByMe: isUnlockedForViewer,
            credentialsAvailable: Boolean(cloudCreds),
          });
          setComments(cloudComments);
          if (cloudCreds) setCreds(cloudCreds);
        } else {
          setError(err instanceof Error ? err.message : 'Not found');
        }
      })
      .finally(() => setLoading(false));
  }, [dropId, isOwnerAdmin, user.id]);

  const redirectToEarnForDrop = (cost: number) => {
    const missing = Math.max(1, cost - user.points);
    const msg =
      lang === 'ar'
        ? `تحتاج ${missing} نقطة إضافية لشراء هذا الحساب — شاهد إعلان أو أدر عجلة الحظ هنا!`
        : `You need ${missing} more pt${missing > 1 ? 's' : ''} to buy this account — earn points here!`;
    onOpenEarnPoints?.(msg);
  };

  const handleUnlock = async () => {
    if (!drop) return;
    setUnlockError(null);
    if (
      drop.pointsCost > 0 &&
      !drop.unlockedByMe &&
      !isOwnerAdmin &&
      drop.publisherId !== user.id &&
      user.points < drop.pointsCost &&
      onOpenEarnPoints
    ) {
      redirectToEarnForDrop(drop.pointsCost);
      return;
    }
    try {
      const data = await apiRequest<{
        accountUsername: string;
        accountPassword: string;
        instructions: string;
        user: AuthUser;
      }>(`/api/drops/${dropId}/unlock`, { method: 'POST' });
      setCreds({
        accountUsername: data.accountUsername,
        accountPassword: data.accountPassword,
        instructions: data.instructions,
      });
      onUserUpdated(data.user);
      setDrop((prev) =>
        prev
          ? {
              ...prev,
              unlockedByMe: true,
              credentialsAvailable: true,
              salesCount: prev.unlockedByMe ? prev.salesCount : (prev.salesCount ?? 0) + 1,
            }
          : prev
      );
      await recordUnlockReceiptInFirestore(drop);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not unlock.';
      if (/not enough points|insufficient/i.test(msg) && onOpenEarnPoints) {
        redirectToEarnForDrop(drop.pointsCost);
        return;
      }
      if (/like this post|comment below|vip|not enough points|disabled|daily free/i.test(msg)) {
        setUnlockError(msg);
        return;
      }

      if (drop.unlockRequirement === 'like' && !drop.likedByMe) {
        setUnlockError(lang === 'ar' ? 'اضغط إعجاب أولاً قبل فتح الحساب.' : 'Like this post first, then unlock.');
        return;
      }
      if (drop.unlockRequirement === 'comment' && !comments.some((c) => c.uid === user.id)) {
        setUnlockError(lang === 'ar' ? 'أضف تعليقاً أولاً قبل فتح الحساب.' : 'Post a comment below first, then unlock.');
        return;
      }
      if (drop.unlockRequirement === 'vip' && user.plan === 'free' && !isOwnerAdmin && drop.publisherId !== user.id) {
        setUnlockError(lang === 'ar' ? 'هذا الحساب متاح لأعضاء VIP / Pro فقط.' : 'VIP / Pro plan required to unlock this account.');
        return;
      }

      try {
        const cloudCreds = await unlockDropInFirestore(drop);
        if (cloudCreds) {
          setCreds({
            accountUsername: cloudCreds.accountUsername,
            accountPassword: cloudCreds.accountPassword,
            instructions: cloudCreds.instructions,
          });
          if (cloudCreds.pointsDeducted > 0) {
            onUserUpdated({
              ...user,
              points: Math.max(0, user.points - cloudCreds.pointsDeducted),
            });
          }
          setDrop((prev) =>
            prev
              ? {
                  ...prev,
                  unlockedByMe: true,
                  credentialsAvailable: true,
                  salesCount: prev.unlockedByMe ? prev.salesCount : (prev.salesCount ?? 0) + 1,
                }
              : prev
          );
          return;
        }
        setUnlockError(
          lang === 'ar'
            ? 'لم تُرفع كلمة مرور هذا العرض القديم للسحابة بعد. استورد النسخة الاحتياطية من النسخة القديمة أو أعد رفع البيانات.'
            : 'Steam credentials for this older listing are not in cloud storage yet. Import backup from the previous version or re-upload credentials.'
        );
      } catch (cloudErr) {
        setUnlockError(cloudErr instanceof Error ? cloudErr.message : msg);
      }
    }
  };

  const handleLike = async () => {
    if (!drop) return;
    const optimisticNext = !drop.likedByMe;
    try {
      const data = await apiRequest<{ liked: boolean; likesCount: number; user: AuthUser }>(
        `/api/drops/${drop.id}/like`,
        { method: 'POST' }
      );
      setDrop({ ...drop, likedByMe: data.liked, likesCount: data.likesCount });
      onUserUpdated(data.user);
      await toggleLikeInFirestore(drop.id, data.liked);
    } catch {
      await toggleLikeInFirestore(drop.id, optimisticNext);
      setDrop((prev) =>
        prev
          ? {
              ...prev,
              likedByMe: optimisticNext,
              likesCount: Math.max(0, prev.likesCount + (optimisticNext ? 1 : -1)),
            }
          : prev
      );
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drop || commentText.trim().length < 2) return;
    const text = commentText.trim();
    try {
      const data = await apiRequest<{ comment: DropComment; user: AuthUser }>(
        `/api/drops/${drop.id}/comments`,
        { method: 'POST', body: JSON.stringify({ text }) }
      );
      setComments((prev) => [...prev, data.comment]);
      setDrop({ ...drop, commentsCount: drop.commentsCount + 1 });
      onUserUpdated(data.user);
      setCommentText('');
      await saveCommentToFirestore(drop.id, data.comment.id, text, user.username);
    } catch {
      const cid = `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await saveCommentToFirestore(drop.id, cid, text, user.username);
      const localComment: DropComment = {
        id: cid,
        dropId: drop.id,
        uid: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        level: user.level,
        role: user.role,
        nameColor: user.nameColor,
        badge: user.badge,
        text,
        parentId: null,
        likesCount: 0,
        likedByMe: false,
        createdAt: new Date().toISOString(),
      };
      setComments((prev) => [...prev, localComment]);
      setDrop((prev) => (prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev));
      setCommentText('');
    }
  };

  const handleCopy = (field: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <div className="sd-shimmer h-40 rounded-[22px]" />
        <div className="sd-shimmer h-56 rounded-[22px]" />
      </div>
    );
  }

  if (error || !drop) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <p className="text-red-400">{error || 'Account listing not found.'}</p>
        <button type="button" onClick={onBack} className="mt-4 text-sm font-bold text-[#14C8A5] hover:underline">
          ← {t.back}
        </button>
      </div>
    );
  }

  const handleAdminDropPatch = async (patch: Record<string, unknown>) => {
    if (!drop || !isOwnerAdmin) return;
    setAdminBusy(true);
    try {
      let nextDrop: DropItem = { ...drop, ...(patch as Partial<DropItem>) };
      try {
        const res = await apiRequest<{ drop: DropItem }>(`/api/admin/drops/${drop.id}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        nextDrop = { ...nextDrop, ...res.drop };
      } catch {
        // Drop may only exist in Firestore on a cold serverless instance
      }
      await saveDropToFirestore(nextDrop, true);
      setDrop(nextDrop);
    } catch {
      // ignore non-fatal error
    } finally {
      setAdminBusy(false);
    }
  };

  const canManageDrop = Boolean(drop && (isOwnerAdmin || drop.publisherId === user.id));

  const handleAdminDropDelete = async () => {
    if (!drop || !canManageDrop) return;
    setAdminBusy(true);
    try {
      await Promise.allSettled([
        apiRequest(`/api/drops/${drop.id}`, { method: 'DELETE' }).catch(() =>
          apiRequest(`/api/admin/drops/${drop.id}`, { method: 'DELETE' })
        ),
        deleteDropFromFirestore(drop.id),
      ]);
      if (onDeleted) onDeleted();
      else onBack();
    } catch {
      if (onDeleted) onDeleted();
      else onBack();
    } finally {
      setAdminBusy(false);
      setConfirmDelete(false);
    }
  };

  const handleAdminCommentDelete = async (commentId: string) => {
    if (!drop || !isOwnerAdmin) return;
    try {
      await Promise.allSettled([
        apiRequest(`/api/admin/comments/${commentId}`, { method: 'DELETE' }),
        deleteCommentFromFirestore(drop.id, commentId),
      ]);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setDrop((prev) => (prev ? { ...prev, commentsCount: Math.max(0, prev.commentsCount - 1) } : prev));
    } catch {}
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6">
      {/* Main listing card matching screenshot */}
      <article className="space-y-4 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t.back}
          </button>

          {canManageDrop && (
            <div className="flex flex-wrap items-center gap-1.5">
              {isOwnerAdmin && (
                <>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => handleAdminDropPatch({ pinned: !drop.pinned })}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300"
                  >
                    {drop.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    {drop.pinned ? (lang === 'ar' ? 'إلغاء التثبيت' : 'Unpin') : lang === 'ar' ? 'تثبيت' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => handleAdminDropPatch({ status: drop.status === 'active' ? 'disabled' : 'active' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-400"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    {drop.status === 'active' ? (lang === 'ar' ? 'تعطيل' : 'Disable') : lang === 'ar' ? 'تفعيل' : 'Enable'}
                  </button>
                </>
              )}
              {confirmDelete ? (
                <div className="flex items-center gap-1.5 rounded-xl border border-red-500/60 bg-red-500/15 p-1">
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={handleAdminDropDelete}
                    className="sd-press inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {adminBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg border border-slate-600 px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => setConfirmDelete(true)}
                  className="sd-press inline-flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {lang === 'ar' ? 'حذف' : 'Delete'}
                </button>
              )}
            </div>
          )}
        </div>

        <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
          {drop.title}
        </h1>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {drop.access === 'vip' ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5B942]/15 px-2.5 py-1 font-bold text-[#F5B942] ring-1 ring-[#F5B942]/40">
              <Crown className="h-3.5 w-3.5" /> {t.vip}
            </span>
          ) : drop.pointsCost > 0 ? (
            <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-bold text-amber-300 ring-1 ring-amber-500/35">
              {drop.pointsCost} pts
            </span>
          ) : (
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-400 ring-1 ring-emerald-500/35">
              {t.free}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-400 ring-1 ring-emerald-500/25">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {t.available}
          </span>
          {(drop.salesCount ?? 0) > 0 && (
            <span className="rounded-lg bg-sky-500/15 px-2.5 py-1 font-bold text-sky-400">
              {drop.salesCount} {t.sales}
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-slate-400"><Eye className="h-3.5 w-3.5" /> {drop.views}</span>
          <span className="inline-flex items-center gap-1 text-slate-400"><MessageSquare className="h-3.5 w-3.5" /> {drop.commentsCount}</span>
          <span className="inline-flex items-center gap-1 text-slate-400"><Heart className="h-3.5 w-3.5" /> {drop.likesCount}</span>
          <span className="ms-auto text-slate-400">{timeAgo(drop.createdAt)}</span>
        </div>

        {/* Publisher row (clickable to view publisher profile) */}
        <div className="flex items-center justify-between gap-2 border-y border-slate-200 py-3 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => onOpenProfile?.(drop.publisherId)}
            className="sd-press group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-start transition-colors hover:bg-[#14C8A5]/10"
          >
            <UserAvatar
              name={drop.publisherDisplayName || drop.publisherName}
              avatarUrl={drop.publisherAvatarUrl || drop.steamAvatarUrl}
              sizeClass="h-11 w-11 text-sm"
              className="border-2 border-[#14C8A5]/55 ring-2 ring-transparent transition-all group-hover:ring-[#14C8A5]/40"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`truncate font-bold group-hover:underline ${getNameTextClass(drop.publisherColor)}`}
                  style={getNameTextStyle(drop.publisherColor)}
                >
                  {drop.publisherDisplayName || drop.publisherName}
                </span>
                <ProfileBadgeIcon badge={drop.publisherBadge} className="h-4 w-4 shrink-0" />
                <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold dark:bg-slate-800">
                  Lv.{drop.publisherLevel}
                </span>
                {(drop.publisherUploadsCount ?? 0) > 0 && (
                  <span
                    title={lang === 'ar' ? `${drop.publisherUploadsCount} حساب منشور` : `${drop.publisherUploadsCount} published accounts`}
                    className="rounded bg-teal-500/10 px-1.5 py-0.5 text-[10px] font-bold text-[#14C8A5] dark:bg-teal-500/15"
                  >
                    {drop.publisherUploadsCount} {lang === 'ar' ? 'حساب' : 'drops'}
                  </span>
                )}
                {(drop.publisherTotalLikes ?? 0) > 0 && (
                  <span
                    title={lang === 'ar' ? `${drop.publisherTotalLikes} إعجاب` : `${drop.publisherTotalLikes} likes`}
                    className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold text-rose-500 dark:bg-rose-500/15"
                  >
                    {drop.publisherTotalLikes} ❤️
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {drop.publisherDisplayName ? `@${drop.publisherName} · ` : ''}
                {lang === 'ar' ? 'انضم' : 'Joined'} {timeAgo(drop.publisherJoinedAt)} ·{' '}
                <span className="font-semibold text-[#14C8A5]">
                  {lang === 'ar' ? 'عرض البروفايل' : 'View profile'}
                </span>
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onMessagePublisher(drop.publisherName)}
            title={lang === 'ar' ? 'مراسلة الناشر' : 'Message publisher'}
            className="sd-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-300 text-slate-500 hover:border-[#14C8A5] hover:text-[#14C8A5] dark:border-slate-700"
          >
            <MessageSquare className="h-4 w-4" />
          </button>
        </div>

        {/* Real Steam verification summary */}
        {drop.steamVerified ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#14C8A5]/30 bg-[#14C8A5]/10 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2.5">
              {drop.steamAvatarUrl && (
                <img src={drop.steamAvatarUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
              )}
              <div>
                <p className="flex items-center gap-1 font-bold text-[#14C8A5]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Verified on Steam: {drop.steamPersonaName}
                </p>
                <p className="text-[11px] text-slate-400">
                  SteamID64: {drop.steamId64} · VAC: {drop.vacBanned ? 'Banned' : 'Clean'}
                </p>
              </div>
            </div>
            <a
              href={drop.steamProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#14C8A5] hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Login-only listing (private Steam login name, no public profile URL). Use the Report button if credentials fail.
            </span>
          </div>
        )}

        <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">
          {drop.description}
        </p>

        {/* STEAM Account Information card matching screenshot */}
        <div className="space-y-3 rounded-2xl border border-slate-300 bg-slate-100/70 p-4 dark:border-slate-700 dark:bg-[#111827]">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Lock className="h-4 w-4 text-slate-400" />
            {t.accountInfo}
          </div>

          {creds ? (
            <div className="space-y-3">
              <div>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">ACCOUNT</span>
                <div className="flex items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-[#0F172A]">
                  <span className="truncate">{creds.accountUsername}</span>
                  <button type="button" onClick={() => handleCopy('user', creds.accountUsername)} className="text-slate-400 hover:text-[#14C8A5]">
                    {copiedField === 'user' ? <Check className="h-4 w-4 text-[#14C8A5]" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">PASSWORD</span>
                <div className="flex items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-[#0F172A]">
                  <span className="truncate">{creds.accountPassword}</span>
                  <button type="button" onClick={() => handleCopy('pass', creds.accountPassword)} className="text-slate-400 hover:text-[#14C8A5]">
                    {copiedField === 'pass' ? <Check className="h-4 w-4 text-[#14C8A5]" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">{creds.instructions}</p>
            </div>
          ) : drop.credentialsAvailable === false && !unlockError ? (
            <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
              <p className="font-bold">
                {lang === 'ar'
                  ? 'بيانات الدخول غير موجودة محلياً — جرّب السحب من السحابة أو استيراد النسخة الاحتياطية.'
                  : 'Credentials not in local server cache — try cloud unlock or import backup.'}
              </p>
              <button
                type="button"
                onClick={handleUnlock}
                className="sd-press rounded-xl bg-[#14C8A5] px-4 py-2 text-xs font-extrabold text-[#0B1120] hover:bg-[#0EA587]"
              >
                {lang === 'ar' ? 'فتح من السحابة' : 'Unlock from Cloud'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {drop.unlockRequirement === 'vip'
                  ? 'VIP / Pro plan required to unlock this account.'
                  : drop.unlockRequirement === 'like'
                  ? 'Like this post first, then unlock.'
                  : drop.unlockRequirement === 'comment'
                  ? 'Post a comment below first, then unlock.'
                  : drop.pointsCost > 0
                  ? lang === 'ar'
                    ? `السعر ${drop.pointsCost} نقطة (لديك ${user.points} نقطة). تذهب النقاط مع +20 XP لصاحب الحساب.`
                    : `Price: ${drop.pointsCost} pts (you have ${user.points} pts). Points + 20 XP go to the publisher.`
                  : lang === 'ar'
                  ? 'حساب مجاني! اضغط لعرض البيانات المشفّرة (يحصل الناشر على +20 XP).'
                  : 'Free account! Click below to reveal credentials (+20 XP to publisher).'}
              </p>
              <div className="flex flex-wrap gap-2">
                {(() => {
                  const needsPoints =
                    drop.pointsCost > 0 &&
                    !drop.unlockedByMe &&
                    !isOwnerAdmin &&
                    drop.publisherId !== user.id &&
                    user.points < drop.pointsCost;
                  return (
                    <button
                      type="button"
                      onClick={handleUnlock}
                      className={`sd-press inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-extrabold text-[#0B1120] ${
                        needsPoints
                          ? 'bg-[#F5B942] hover:bg-amber-300'
                          : 'bg-[#14C8A5] hover:bg-[#0EA587]'
                      }`}
                    >
                      {needsPoints && <Coins className="h-4 w-4" />}
                      {drop.pointsCost > 0
                        ? needsPoints
                          ? lang === 'ar'
                            ? `ينقصك ${drop.pointsCost - user.points} نقطة — ربح نقاط`
                            : `Need ${drop.pointsCost - user.points} pts — Earn Points`
                          : lang === 'ar'
                          ? `شراء (${drop.pointsCost} نقطة)`
                          : `Buy (${drop.pointsCost} pts)`
                        : lang === 'ar'
                        ? 'فتح الحساب'
                        : 'Unlock Credentials'}
                    </button>
                  );
                })()}
                {drop.unlockRequirement === 'vip' && user.plan === 'free' && (
                  <button
                    type="button"
                    onClick={onOpenPremium}
                    className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-[#F5B942] px-4 py-2.5 text-sm font-extrabold text-[#0B1120]"
                  >
                    <Crown className="h-4 w-4" /> Get Pro via Telegram
                  </button>
                )}
              </div>
              {unlockError && <p className="text-xs font-semibold text-red-400">{unlockError}</p>}
            </div>
          )}

          {/* Expandable Games List */}
          <div className="rounded-xl border border-slate-300 bg-white dark:border-slate-700 dark:bg-[#0F172A]">
            <button
              type="button"
              onClick={() => setGamesOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100"
            >
              <span>
                {t.gamesList} ({drop.gamesCount})
              </span>
              {gamesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {gamesOpen && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-200 p-3 dark:border-slate-700">
                {drop.games.map((g) => (
                  <span
                    key={g}
                    className="rounded-lg bg-[#14C8A5]/15 px-2.5 py-1 text-xs font-semibold text-[#14C8A5]"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Liked & Report buttons matching screenshot */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleLike}
            className={`sd-press inline-flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-bold ${
              drop.likedByMe
                ? 'bg-[#14C8A5] text-white'
                : 'border border-[#14C8A5]/50 bg-[#14C8A5]/10 text-[#14C8A5]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Heart className={`h-4 w-4 ${drop.likedByMe ? 'fill-current' : ''}`} />
              {drop.likedByMe ? t.liked : t.like}
            </span>
            <span>{drop.likesCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="sd-press inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/60 bg-red-500/5 px-4 py-2.5 text-sm font-bold text-red-500 hover:bg-red-500/15"
          >
            <Flag className="h-4 w-4" />
            {t.report}
          </button>
        </div>
      </article>

      {/* Discussion section matching screenshot */}
      <section className="space-y-4 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#14C8A5]" />
          <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
            {t.discussion} ({comments.length})
          </h2>
        </div>

        <form onSubmit={handleAddComment} className="flex gap-2">
          <input
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={lang === 'ar' ? 'اكتب تعليقاً...' : 'Write a comment...'}
            className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
          <button
            type="submit"
            className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-[#14C8A5] px-4 py-2.5 text-sm font-extrabold text-[#0B1120]"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>

        <div className="space-y-2.5">
          {comments.map((c) => {
            const cName = c.displayName || c.username;
            return (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/60 dark:bg-[#111827]">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(c.uid)}
                    className="group/c flex min-w-0 items-center gap-2 text-start"
                  >
                    <UserAvatar
                      name={cName}
                      avatarUrl={c.avatarUrl}
                      sizeClass="h-6 w-6 text-[10px]"
                      className="border border-slate-600/60"
                    />
                    <span
                      className={`truncate font-bold group-hover/c:underline ${getNameTextClass(c.nameColor)}`}
                      style={getNameTextStyle(c.nameColor)}
                    >
                      {cName}
                    </span>
                    <ProfileBadgeIcon badge={c.badge} className="h-3.5 w-3.5 shrink-0" />
                    <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold dark:bg-slate-800">
                      Lv.{c.level}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-slate-400">{timeAgo(c.createdAt)}</span>
                    {isOwnerAdmin && (
                      <button
                        type="button"
                        onClick={() => handleAdminCommentDelete(c.id)}
                        title={lang === 'ar' ? 'حذف التعليق' : 'Delete comment'}
                        className="rounded p-1 text-red-400 hover:bg-red-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">{c.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {reportOpen && (
        <ReportModal
          dropTitle={drop.title}
          onClose={() => setReportOpen(false)}
          onSubmit={async (reason) => {
            await apiRequest(`/api/drops/${drop.id}/report`, {
              method: 'POST',
              body: JSON.stringify({ reason }),
            }).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
