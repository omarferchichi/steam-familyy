import { useEffect, useState } from 'react';
import { Gift, Users, Clock, Zap, Trophy, ExternalLink } from 'lucide-react';
import { GiveawayItem } from '../types/steamdrop';
import { apiRequest } from '../lib/api';
import { loadGiveawaysFromFirestore } from '../lib/firebase';

export function GiveawaysPage() {
  const [items, setItems] = useState<GiveawayItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ giveaways: GiveawayItem[] }>('/api/giveaways').catch(() => ({ giveaways: [] as GiveawayItem[] })),
      loadGiveawaysFromFirestore().catch(() => []),
    ]).then(([srv, cloud]) => {
      const map = new Map<string, GiveawayItem>();
      for (const g of srv.giveaways || []) {
        map.set(g.id, g);
      }
      for (const cg of cloud) {
        const prev = map.get(cg.id);
        map.set(cg.id, {
          id: cg.id,
          title: cg.title,
          description: cg.description || prev?.description || '',
          prize: cg.prize,
          status: cg.status === 'ended' ? 'ended' : 'active',
          entriesCount: prev?.entriesCount ?? 0,
          maxEntries: Number(cg.maxEntries) || prev?.maxEntries || 500,
          enteredByMe: prev?.enteredByMe ?? false,
          endsAt: cg.endsAt || prev?.endsAt || '',
          taskLabel: cg.taskLabel || prev?.taskLabel || '',
          taskUrl: cg.taskUrl || prev?.taskUrl || 'https://t.me/omarr_rr1',
          requiresCode: prev?.requiresCode ?? false,
          winner: cg.winner ?? prev?.winner ?? null,
          imageUrl: cg.imageUrl || prev?.imageUrl || '',
        });
      }
      setItems(Array.from(map.values()));
    });
  }, []);

  const handleEnter = async (id: string) => {
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; entriesCount: number }>(`/api/giveaways/${id}/enter`, {
        method: 'POST',
      });
      setItems((prev) =>
        prev.map((g) => (g.id === id ? { ...g, enteredByMe: true, entriesCount: res.entriesCount } : g))
      );
      setNotice('You are entered in the giveaway! Good luck.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to enter.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 lg:max-w-5xl">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/30">
          <Gift className="h-6 w-6" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">Giveaways</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Complete tasks to enter and win prizes.</p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#14C8A5]/40 bg-[#14C8A5]/10 px-4 py-2.5 text-xs font-bold text-[#14C8A5]">
          {notice}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((g, idx) => (
          <div
            key={g.id}
            style={{ animationDelay: `${idx * 50}ms` }}
            className="sd-fade-up sd-glass relative overflow-hidden rounded-[22px] border border-slate-200 bg-white p-5 dark:border-[#243B55]"
          >
            {g.imageUrl && (
              <>
                <img
                  src={g.imageUrl}
                  alt={g.title}
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#0F172A]/70 via-[#0F172A]/82 to-[#0F172A]/95" />
              </>
            )}

            <div className="relative z-10 space-y-4">
              <div>
                <h2
                  className={`font-display text-xl font-extrabold ${
                    g.imageUrl ? 'text-white drop-shadow-sm' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {g.title}
                </h2>
                <span
                  className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    g.status === 'active'
                      ? 'bg-[#14C8A5]/20 text-[#14C8A5] ring-1 ring-[#14C8A5]/45'
                      : g.imageUrl
                      ? 'bg-slate-800/80 text-slate-200'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {g.status === 'active' ? 'Active' : 'Ended'}
                </span>
                <p
                  className={`mt-2.5 text-sm ${
                    g.imageUrl ? 'text-slate-200' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {g.description}
                </p>
              </div>

              <div
                className={`grid grid-cols-3 gap-2 rounded-2xl border p-3 text-center ${
                  g.imageUrl
                    ? 'border-slate-700/80 bg-[#111827]/85 backdrop-blur-sm'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700/70 dark:bg-[#111827]'
                }`}
              >
                <div>
                  <Gift className="mx-auto mb-1 h-4 w-4 text-[#14C8A5]" />
                  <p className="text-[10px] font-bold uppercase text-slate-400">PRIZE</p>
                  <p className={`truncate text-xs font-bold ${g.imageUrl ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                    {g.prize}
                  </p>
                </div>
                <div className={g.imageUrl ? 'border-x border-slate-700/80' : 'border-x border-slate-200 dark:border-slate-700/70'}>
                  <Users className="mx-auto mb-1 h-4 w-4 text-sky-400" />
                  <p className="text-[10px] font-bold uppercase text-slate-400">ENTRIES</p>
                  <p className={`text-xs font-bold ${g.imageUrl ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                    {g.entriesCount}/{g.maxEntries}
                  </p>
                </div>
                <div>
                  <Clock className="mx-auto mb-1 h-4 w-4 text-amber-400" />
                  <p className="text-[10px] font-bold uppercase text-slate-400">ENDS</p>
                  <p className={`text-xs font-bold ${g.imageUrl ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                    {g.endsAt}
                  </p>
                </div>
              </div>

              <div
                className={`rounded-2xl border p-4 ${
                  g.imageUrl
                    ? 'border-slate-700/80 bg-[#111827]/85 backdrop-blur-sm'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700/70 dark:bg-[#111827]'
                }`}
              >
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <Zap className="h-3.5 w-3.5 text-[#14C8A5]" /> TASK TO ENTER
                </p>
                <p className={`mt-1.5 text-sm font-semibold ${g.imageUrl ? 'text-slate-100' : 'text-slate-800 dark:text-slate-100'}`}>
                  {g.taskLabel}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <a
                    href={g.taskUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#14C8A5] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Go to task →
                  </a>
                  {g.status === 'active' && (
                    <button
                      type="button"
                      disabled={g.enteredByMe}
                      onClick={() => handleEnter(g.id)}
                      className="sd-press ms-auto rounded-xl bg-[#14C8A5] px-4 py-1.5 text-xs font-extrabold text-[#0B1120] disabled:opacity-50"
                    >
                      {g.enteredByMe ? 'Entered' : 'Enter Giveaway'}
                    </button>
                  )}
                </div>
                {g.requiresCode && (
                  <p className="mt-2 text-[11px] italic text-slate-400">A secret code is required to enter.</p>
                )}
              </div>

              {g.winner && (
                <div className="flex items-center gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/15 p-3.5 backdrop-blur-sm">
                  <Trophy className="h-5 w-5 text-amber-400" />
                  <div>
                    <p className="text-sm font-extrabold text-amber-300">Winner: {g.winner}</p>
                    <p className="text-[11px] text-amber-200/70">Congratulations!</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
