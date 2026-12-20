import { Crown, Search, Plus, ShoppingBag, Gift, Trophy, Send, HelpCircle, ShieldCheck } from 'lucide-react';
import { AppPage } from '../types/steamdrop';
import { TELEGRAM_URL, TELEGRAM_HANDLE } from '../lib/api';

export function Footer({ onNavigate }: { onNavigate: (page: AppPage) => void }) {
  return (
    <footer className="mt-12 border-t border-slate-200 bg-white/60 pb-16 dark:border-[#1E334D]/70 dark:bg-[#070E19] md:pb-0">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="space-y-2.5">
            <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
              Steam <span className="text-[#14C8A5]">Family</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('browse')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <Search className="h-3.5 w-3.5 text-sky-400" /> Explore Accounts
            </button>
            <button
              type="button"
              onClick={() => onNavigate('submit')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#14C8A5]" /> Verified Steam Check
            </button>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Features</p>
            <button
              type="button"
              onClick={() => onNavigate('premium')}
              className="flex items-center gap-2 text-xs font-semibold text-[#F5B942] hover:underline"
            >
              <Crown className="h-3.5 w-3.5" /> Buy Pro
            </button>
            <button
              type="button"
              onClick={() => onNavigate('submit')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <Plus className="h-3.5 w-3.5" /> Submit Account
            </button>
            <button
              type="button"
              onClick={() => onNavigate('store')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <ShoppingBag className="h-3.5 w-3.5" /> Digital Store
            </button>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Help & Support</p>
            <a
              href={TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <HelpCircle className="h-3.5 w-3.5 text-teal-400" /> Telegram Support
            </a>
            <a
              href={TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-xs font-semibold text-[#14C8A5] hover:underline"
            >
              <Send className="h-3.5 w-3.5" /> {TELEGRAM_HANDLE}
            </a>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Community</p>
            <a
              href={TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#38BDF8] dark:text-slate-400"
            >
              <Send className="h-3.5 w-3.5 text-sky-400" /> Telegram
            </a>
            <button
              type="button"
              onClick={() => onNavigate('giveaways')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#14C8A5] dark:text-slate-400"
            >
              <Gift className="h-3.5 w-3.5 text-emerald-400" /> Giveaways
            </button>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="flex items-center gap-2 text-xs text-slate-500 hover:text-[#F5B942] dark:text-slate-400"
            >
              <Trophy className="h-3.5 w-3.5 text-amber-400" /> Leaderboard
            </button>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-slate-800">
          <span>Steam Family — Watch. Unlock. Play.</span>
          <a
            href={TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#F5B942]/40 bg-[#F5B942]/10 px-3 font-bold text-[#F5B942] hover:bg-[#F5B942]/20"
          >
            <Crown className="h-3.5 w-3.5" /> Payments: {TELEGRAM_HANDLE}
          </a>
        </div>
      </div>
    </footer>
  );
}
