import { Home, LayoutGrid, ShoppingBag, Trophy, User } from 'lucide-react';
import { AppPage, Lang } from '../types/steamdrop';
import { TRANSLATIONS } from '../i18n/translations';

interface BottomNavProps {
  page: AppPage;
  lang: Lang;
  onNavigate: (page: AppPage) => void;
}

export function BottomNav({ page, lang, onNavigate }: BottomNavProps) {
  const t = TRANSLATIONS[lang];

  const items: Array<{ id: AppPage; label: string; icon: typeof Home; match: AppPage[] }> = [
    { id: 'home', label: t.home, icon: Home, match: ['home'] },
    { id: 'browse', label: t.browse, icon: LayoutGrid, match: ['browse', 'detail'] },
    { id: 'store', label: t.store, icon: ShoppingBag, match: ['store'] },
    { id: 'leaderboard', label: t.leaderboard, icon: Trophy, match: ['leaderboard'] },
    { id: 'profile', label: lang === 'ar' ? 'ملفي' : 'Profile', icon: User, match: ['profile', 'edit-profile'] },
  ];

  return (
    <nav
      aria-label="Bottom Navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-lg dark:border-[#1E334D]/80 dark:bg-[#08111E]/95 md:hidden"
    >
      <div className="mx-auto grid h-14 max-w-lg grid-cols-5 items-center px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.match.includes(page);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`sd-press relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors ${
                active
                  ? 'text-[#14C8A5]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#14C8A5] shadow-[0_0_10px_rgba(20,200,165,0.9)]" />
              )}
              <Icon className={`h-[19px] w-[19px] ${active ? 'drop-shadow-[0_0_8px_rgba(20,200,165,0.55)]' : ''}`} />
              <span className="max-w-full truncate text-[10px] font-bold tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
