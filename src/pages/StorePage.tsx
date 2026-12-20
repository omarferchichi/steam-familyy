import { useEffect, useState } from 'react';
import { Coins, Disc3, PlayCircle, Search, ShoppingBag, Star } from 'lucide-react';
import { AuthUser, Lang, StoreProduct } from '../types/steamdrop';
import { ApiError, apiRequest } from '../lib/api';
import { loadProductsFromFirestore } from '../lib/firebase';

interface StorePageProps {
  lang?: Lang;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onOpenWheel?: (reason?: string) => void;
}

export function StorePage({ lang = 'en', user, onUserUpdated, onOpenWheel }: StorePageProps) {
  const ar = lang === 'ar';
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errNotice, setErrNotice] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ products: StoreProduct[] }>('/api/store').catch(() => ({ products: [] as StoreProduct[] })),
      loadProductsFromFirestore().catch(() => []),
    ]).then(([srv, cloud]) => {
      const map = new Map<string, StoreProduct>();
      for (const p of srv.products || []) {
        map.set(p.id, p);
      }
      for (const cp of cloud) {
        map.set(cp.id, {
          id: cp.id,
          title: cp.title,
          category: cp.category || 'Item',
          pricePoints: Number(cp.pricePoints) || 0,
          inStock: Boolean(cp.inStock),
          stockCount: Number(cp.stockCount) || 0,
          rating: Number(cp.rating) || 5,
          gradient: cp.gradient || 'from-teal-500/40 via-slate-800 to-indigo-900',
          tag: cp.tag || 'ITEM',
          description: cp.description || '',
          imageUrl: cp.imageUrl || '',
        });
      }
      setProducts(Array.from(map.values()));
    });
  }, []);

  const filtered = products.filter((p) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      p.title.toLowerCase().includes(term) ||
      p.tag.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term)
    );
  });

  const redirectToEarn = (needed: number, itemTitle?: string) => {
    const missing = Math.max(1, needed - user.points);
    const msg = itemTitle
      ? ar
        ? `تحتاج ${missing} نقطة إضافية لشراء "${itemTitle}" — شاهد إعلان أو أدر عجلة الحظ هنا!`
        : `You need ${missing} more pt${missing > 1 ? 's' : ''} to buy "${itemTitle}" — earn points here!`
      : ar
      ? 'اجمع النقاط من مشاهدة الإعلانات أو عجلة الحظ هنا!'
      : 'Earn points by watching ads or spinning the Lucky Wheel here!';
    onOpenWheel?.(msg);
  };

  const handleBuy = async (p: StoreProduct) => {
    setNotice(null);
    setErrNotice(null);
    if (user.points < p.pricePoints) {
      redirectToEarn(p.pricePoints, p.title);
      return;
    }
    try {
      const res = await apiRequest<{ ok: boolean; user: AuthUser; product: StoreProduct }>(
        `/api/store/${p.id}/buy`,
        { method: 'POST' }
      );
      onUserUpdated(res.user);
      setProducts((prev) => prev.map((x) => (x.id === p.id ? res.product : x)));
      setNotice(
        ar
          ? `تم شراء "${p.title}"! تحقق من الإشعارات.`
          : `Redeemed "${p.title}"! Check Notifications.`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      const msg = err instanceof Error ? err.message : 'Purchase failed.';
      if (/not enough points|insufficient/i.test(msg)) {
        redirectToEarn(p.pricePoints, p.title);
        return;
      }
      setErrNotice(msg);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 lg:max-w-6xl xl:max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14C8A5]/15 text-[#14C8A5] ring-1 ring-[#14C8A5]/30">
            <ShoppingBag className="h-6 w-6" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {ar ? 'المتجر' : 'Store'}
            </h1>
            <button
              type="button"
              onClick={() => redirectToEarn(0)}
              className="text-xs font-semibold text-slate-500 transition-colors hover:text-[#14C8A5]"
            >
              <span className="font-extrabold text-[#14C8A5]">{user.points} pts</span>{' '}
              {ar ? 'متاحة — اضغط لربح نقاط' : 'available — tap to earn points'}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => redirectToEarn(0)}
          className="sd-press inline-flex items-center gap-2 rounded-xl border border-[#F5B942]/45 bg-[#F5B942]/12 px-4 py-2.5 text-xs font-extrabold text-[#F5B942] hover:bg-[#F5B942]/20"
        >
          <Coins className="h-4 w-4" />
          <span>{ar ? 'ربح نقاط' : 'Earn Points'}</span>
        </button>
      </div>

      {/* Unified Earn Points CTA */}
      <button
        type="button"
        onClick={() => redirectToEarn(0)}
        className="sd-fade-up sd-press sd-glass-teal flex w-full flex-wrap items-center justify-between gap-4 rounded-[20px] border border-[#14C8A5]/35 bg-[#14C8A5]/10 p-5 text-start hover:border-[#14C8A5]/65"
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#14C8A5]/20 text-[#14C8A5] ring-1 ring-[#14C8A5]/35">
            <Coins className="h-5 w-5 text-[#F5B942]" />
          </div>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#14C8A5]">
              {ar ? 'شاهد إعلان + عجلة الحظ' : 'Watch Ads + Lucky Wheel'}
            </p>
            <h2 className="mt-0.5 font-display text-base font-extrabold text-slate-900 dark:text-white sm:text-lg">
              {ar ? 'قسم ربح نقاط' : 'Earn Points Hub'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {ar
                ? 'ينقصك نقاط؟ شاهد إعلاناً أو أدر عجلة الحظ في مكان واحد.'
                : 'Need more points? Watch rewarded ads and spin the Lucky Wheel in one place.'}
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl bg-[#14C8A5] px-4 py-2.5 text-xs font-extrabold text-[#07101C]">
          <PlayCircle className="h-4 w-4" />
          <Disc3 className="h-4 w-4" />
          <span>{ar ? 'ادخل ربح نقاط' : 'Open Earn Points'}</span>
        </div>
      </button>

      <div className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-[#1E293B]">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={ar ? 'ابحث في المتجر...' : 'Search products...'}
          className="w-full bg-transparent text-sm outline-none"
        />
      </div>

      {notice && (
        <div className="rounded-xl border border-[#14C8A5]/40 bg-[#14C8A5]/10 px-4 py-2.5 text-xs font-bold text-[#14C8A5]">
          {notice}
        </div>
      )}
      {errNotice && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-bold text-red-400">
          {errNotice}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="sd-glass rounded-[20px] border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-500 dark:border-[#243B55] dark:text-slate-400">
          {ar ? 'لا توجد منتجات مطابقة لبحثك.' : 'No matching store products found.'}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p, idx) => {
            const notEnough = user.points < p.pricePoints;
            return (
              <div
                key={p.id}
                style={{ animationDelay: `${idx * 45}ms` }}
                className="sd-fade-up sd-glass flex flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white dark:border-[#243B55]"
              >
                <div className={`relative flex h-40 items-center justify-center overflow-hidden bg-gradient-to-br ${p.gradient}`}>
                  {p.imageUrl && (
                    <>
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/20" />
                    </>
                  )}
                  <span className="relative z-10 font-display text-3xl font-black tracking-wider text-white/90 drop-shadow">
                    {p.tag}
                  </span>
                  {!p.inStock && (
                    <div className="absolute inset-x-0 bottom-0 z-10 bg-black/75 py-2 text-center text-xs font-extrabold tracking-widest text-white">
                      OUT OF STOCK
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{p.title}</h2>
                  <button
                    type="button"
                    onClick={() => (notEnough ? redirectToEarn(p.pricePoints, p.title) : undefined)}
                    className={`mt-1 w-fit font-mono text-sm font-extrabold ${
                      notEnough ? 'text-[#F5B942] hover:underline' : 'text-[#14C8A5]'
                    }`}
                  >
                    {p.pricePoints} pts
                  </button>
                  <p className={`mt-1 text-xs font-semibold ${p.inStock ? 'text-emerald-400' : 'text-red-400'}`}>
                    {p.inStock
                      ? ar
                        ? `${p.stockCount} متوفر`
                        : `${p.stockCount} in stock`
                      : ar
                      ? 'نفذت الكمية'
                      : 'Out of stock'}
                  </p>
                  <div className="mt-1.5 flex items-center gap-0.5 text-amber-400">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} className={`h-3.5 w-3.5 ${i <= Math.round(p.rating) ? 'fill-current' : 'text-slate-600'}`} />
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!p.inStock}
                    onClick={() => handleBuy(p)}
                    className={`sd-press mt-auto inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 ${
                      p.inStock && notEnough
                        ? 'bg-[#F5B942] text-[#0B1120] hover:bg-amber-300'
                        : 'bg-[#14C8A5] text-[#0B1120]'
                    }`}
                  >
                    {!p.inStock ? (
                      ar ? 'غير متوفر' : 'Out of Stock'
                    ) : notEnough ? (
                      <>
                        <Coins className="h-3.5 w-3.5" />
                        {ar ? 'اربح نقاط للشراء' : 'Earn Points to Buy'}
                      </>
                    ) : ar ? (
                      'شراء بالنقاط'
                    ) : (
                      'Redeem with Points'
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
