import { Eye, Heart, MessageSquare, CheckCircle2, Crown, Coins } from 'lucide-react';
import { DropItem } from '../types/steamdrop';
import { timeAgo } from '../lib/api';
import { ProfileBadgeIcon, UserAvatar, getNameTextClass, getNameTextStyle } from '../lib/nameStyles';

interface DropCardProps {
  drop: DropItem;
  onOpen: (id: string) => void;
  onOpenProfile?: (userId: string) => void;
}

export function DropCard({ drop, onOpen, onOpenProfile }: DropCardProps) {
  const shown = drop.games.slice(0, 2).join(' · ');
  const extra = Math.max(0, drop.gamesCount - 2);
  const publisherShownName = drop.publisherDisplayName || drop.publisherName;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(drop.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(drop.id);
        }
      }}
      className="sd-press sd-glass group flex h-full w-full min-w-0 cursor-pointer flex-col gap-3 rounded-[20px] border border-slate-200 bg-white p-5 text-start shadow-sm hover:border-[#14C8A5]/50 dark:border-[#243B55]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {drop.access === 'vip' ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5B942]/15 px-2 py-0.5 text-[11px] font-bold text-[#F5B942] ring-1 ring-[#F5B942]/40">
              <Crown className="h-3 w-3" /> VIP
            </span>
          ) : drop.pointsCost > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/35">
              <Coins className="h-3 w-3" /> {drop.pointsCost} pts
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-400 ring-1 ring-emerald-500/35">
              Free
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Available
          </span>
          {drop.steamVerified ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#14C8A5]/15 px-2 py-0.5 text-[11px] font-bold text-[#14C8A5]">
              <CheckCircle2 className="h-3 w-3" /> Steam Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-400">
              Login Only
            </span>
          )}
          {(drop.salesCount ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-400">
              {drop.salesCount} sold
            </span>
          )}
        </div>
        <span className="shrink-0 whitespace-nowrap pt-0.5 text-[11px] text-slate-400">{timeAgo(drop.createdAt)}</span>
      </div>

      <div className="min-w-0">
        <h3
          title={drop.title}
          className="truncate font-display text-lg font-extrabold text-slate-900 group-hover:text-[#14C8A5] dark:text-white"
        >
          {drop.title}
        </h3>
        <p
          title={drop.description}
          className="mt-1 min-h-[1.25rem] truncate text-sm text-slate-600 dark:text-slate-400"
        >
          {drop.description}
        </p>
      </div>

      <p
        title={`${shown}${extra > 0 ? ` · +${extra} more` : ''}`}
        className="min-h-[1rem] truncate text-xs font-semibold text-[#0EA587] dark:text-[#14C8A5]"
      >
        {shown}
        {extra > 0 ? ` · +${extra} more` : ''}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-700/60 dark:text-slate-400">
        <button
          type="button"
          onClick={(e) => {
            if (!onOpenProfile) return;
            e.stopPropagation();
            onOpenProfile(drop.publisherId);
          }}
          className="group/pub flex min-w-0 items-center gap-2 rounded-lg px-1 py-0.5 text-start transition-colors hover:bg-[#14C8A5]/10"
        >
          <UserAvatar
            name={publisherShownName}
            avatarUrl={drop.publisherAvatarUrl || drop.steamAvatarUrl}
            sizeClass="h-6 w-6 text-[10px]"
            className="border border-[#14C8A5]/45"
          />
          <span
            className={`truncate font-semibold group-hover/pub:underline ${getNameTextClass(drop.publisherColor)}`}
            style={getNameTextStyle(drop.publisherColor)}
          >
            {publisherShownName}
          </span>
          <ProfileBadgeIcon badge={drop.publisherBadge} className="h-3.5 w-3.5 shrink-0" />
          <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold dark:bg-slate-800">
            Lv.{drop.publisherLevel}
          </span>
          {(drop.publisherUploadsCount ?? 0) > 0 && (
            <span
              title={`${drop.publisherUploadsCount} published`}
              className="shrink-0 rounded bg-teal-500/10 px-1.5 py-0.5 text-[10px] font-bold text-[#14C8A5] dark:bg-teal-500/15"
            >
              {drop.publisherUploadsCount} 🎮
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" /> {drop.views}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="h-3.5 w-3.5" /> {drop.commentsCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <Heart className={`h-3.5 w-3.5 ${drop.likedByMe ? 'fill-red-400 text-red-400' : ''}`} /> {drop.likesCount}
          </span>
        </div>
      </div>
    </div>
  );
}
