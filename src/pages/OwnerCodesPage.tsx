import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  BadgeCheck,
} from 'lucide-react';
import { Lang } from '../types/steamdrop';
import { apiRequest } from '../lib/api';

interface AdminCodeSummary {
  id: string;
  preview: string;
  label: string;
  rewardPlan: 'pro' | 'premium' | 'points';
  pointsBonus: number;
  durationDays: number;
  maxUses: number;
  usedCount: number;
  used: boolean;
  usedAt: string | null;
  usedByName: string | null;
  createdAt: string | null;
  canDelete: boolean;
}

interface GeneratedCodeItem {
  id: string;
  code: string;
  preview: string;
  rewardPlan: 'pro' | 'premium' | 'points';
  pointsBonus: number;
  durationDays: number;
  label: string;
}

interface OwnerCodesPageProps {
  lang: Lang;
}

export function OwnerCodesPage({ lang }: OwnerCodesPageProps) {
  const [rewardPlan, setRewardPlan] = useState<'pro' | 'premium' | 'points'>('pro');
  const [count, setCount] = useState('5');
  const [durationDays, setDurationDays] = useState('30');
  const [pointsBonus, setPointsBonus] = useState('1000');
  const [label, setLabel] = useState('');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freshCodes, setFreshCodes] = useState<GeneratedCodeItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [codes, setCodes] = useState<AdminCodeSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [filter, setFilter] = useState<'all' | 'available' | 'used'>('all');

  const loadCodes = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await apiRequest<{ codes: AdminCodeSummary[] }>('/api/admin/codes');
      setCodes(data.codes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load codes.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadCodes();
  }, [loadCodes]);

  const handlePlanChange = (next: 'pro' | 'premium' | 'points') => {
    setRewardPlan(next);
    if (next === 'pro') {
      setDurationDays('30');
      setPointsBonus('1000');
    } else if (next === 'premium') {
      setDurationDays('30');
      setPointsBonus('0');
    } else {
      setDurationDays('0');
      setPointsBonus('100');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedCount = Math.min(100, Math.max(1, Number(count) || 1));
    const parsedDays = rewardPlan === 'points' ? 0 : Math.min(3650, Math.max(1, Number(durationDays) || 30));
    const parsedPts = Math.min(100000, Math.max(0, Number(pointsBonus) || 0));

    setGenerating(true);
    try {
      const res = await apiRequest<{ generated: GeneratedCodeItem[] }>('/api/admin/codes', {
        method: 'POST',
        body: JSON.stringify({
          rewardPlan,
          count: parsedCount,
          durationDays: parsedDays,
          pointsBonus: parsedPts,
          label: label.trim(),
        }),
      });
      setFreshCodes(res.generated);
      setLabel('');
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate codes.');
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/codes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setCodes((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete code.');
    }
  };

  const totalCount = codes.length;
  const usedCount = codes.filter((c) => c.used).length;
  const availableCount = totalCount - usedCount;
  const filteredCodes = codes.filter((c) => {
    if (filter === 'available') return !c.used;
    if (filter === 'used') return c.used;
    return true;
  });

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5B942]/15 text-[#F5B942] ring-1 ring-[#F5B942]/35">
            <KeyRound className="h-6 w-6" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'صانع أكواد الاشتراكات' : 'Code Generator'}
            </h1>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-[#14C8A5]" />
              {lang === 'ar'
                ? 'خاص بالمالك — إنشاء غير محدود، كل كود يُستعمل مرة واحدة فقط'
                : 'Owner only — unlimited batches, strictly single-use codes'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadCodes}
          disabled={loadingList}
          className="sd-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-500 hover:text-[#14C8A5] dark:border-slate-700 dark:bg-[#1E293B]"
          aria-label="Refresh"
        >
          <RefreshCw className={`h-4 w-4 ${loadingList ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-center dark:border-slate-700/70 dark:bg-[#1E293B]">
          <p className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {totalCount}
          </p>
          <p className="text-[11px] font-semibold text-slate-400">
            {lang === 'ar' ? 'الإجمالي' : 'Total'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#14C8A5]/35 bg-[#14C8A5]/10 p-3.5 text-center">
          <p className="font-display text-2xl font-extrabold text-[#14C8A5] tabular-nums">
            {availableCount}
          </p>
          <p className="text-[11px] font-semibold text-slate-300">
            {lang === 'ar' ? 'متاح' : 'Available'}
          </p>
        </div>
        <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-3.5 text-center">
          <p className="font-display text-2xl font-extrabold text-red-400 tabular-nums">
            {usedCount}
          </p>
          <p className="text-[11px] font-semibold text-slate-300">
            {lang === 'ar' ? 'مستخدم' : 'Used'}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-bold text-red-400">
          {error}
        </div>
      )}

      {/* Generator form */}
      <form
        onSubmit={handleGenerate}
        className="space-y-4 rounded-[22px] border border-[#F5B942]/35 bg-white p-5 dark:bg-[#1E293B]"
      >
        <p className="text-xs font-extrabold uppercase tracking-wider text-[#F5B942]">
          {lang === 'ar' ? 'إنشاء دفعة أكواد جديدة' : 'Generate New Codes'}
        </p>

        {/* Plan type selector */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handlePlanChange('pro')}
            className={`sd-press flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-extrabold ${
              rewardPlan === 'pro'
                ? 'border-[#F5B942] bg-[#F5B942]/15 text-[#F5B942]'
                : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <Crown className="h-3.5 w-3.5" /> Pro VIP
          </button>
          <button
            type="button"
            onClick={() => handlePlanChange('premium')}
            className={`sd-press flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-extrabold ${
              rewardPlan === 'premium'
                ? 'border-amber-400 bg-amber-400/15 text-amber-400'
                : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <BadgeCheck className="h-3.5 w-3.5" /> Premium
          </button>
          <button
            type="button"
            onClick={() => handlePlanChange('points')}
            className={`sd-press flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-extrabold ${
              rewardPlan === 'points'
                ? 'border-[#14C8A5] bg-[#14C8A5]/15 text-[#14C8A5]'
                : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <Coins className="h-3.5 w-3.5" /> {lang === 'ar' ? 'نقاط' : 'Points'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">
              {lang === 'ar' ? 'عدد الأكواد (1–100 للدفعة)' : 'Quantity (1–100 per batch)'}
            </span>
            <input
              type="number"
              min={1}
              max={100}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">
              {lang === 'ar' ? 'المدة (بالأيام)' : 'Duration (days)'}
            </span>
            <input
              type="number"
              min={0}
              max={3650}
              disabled={rewardPlan === 'points'}
              value={rewardPlan === 'points' ? '0' : durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold outline-none focus:border-[#14C8A5] disabled:opacity-45 dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-400">
              {lang === 'ar' ? 'نقاط إضافية' : 'Bonus Points'}
            </span>
            <input
              type="number"
              min={0}
              max={100000}
              value={pointsBonus}
              onChange={(e) => setPointsBonus(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-400">
            {lang === 'ar' ? 'ملاحظة اختيارية (مثلاً: تيليجرام / سحب)' : 'Optional Note (e.g. Telegram buyer / Giveaway)'}
          </span>
          <input
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={lang === 'ar' ? 'مثال: مشتري تيليجرام' : 'e.g. Telegram batch'}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-[#14C8A5] dark:border-slate-700 dark:bg-[#0F172A]"
          />
        </label>

        <button
          type="submit"
          disabled={generating}
          className="sd-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14C8A5] py-3 text-sm font-extrabold text-[#0B1120] hover:bg-[#0EA587] disabled:opacity-60"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {lang === 'ar' ? 'توليد الأكواد الآن' : 'Generate Single-Use Codes'}
        </button>
      </form>

      {/* Newly generated codes */}
      {freshCodes.length > 0 && (
        <div className="space-y-3 rounded-[22px] border border-[#14C8A5]/50 bg-[#14C8A5]/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#14C8A5]">
                {lang === 'ar'
                  ? `تم توليد ${freshCodes.length} كود جديد — انسخها الآن!`
                  : `Generated ${freshCodes.length} new code${freshCodes.length > 1 ? 's' : ''} — copy them now!`}
              </h2>
              <p className="text-[11px] text-slate-300">
                {lang === 'ar'
                  ? 'لأسباب أمنية لا يحفظ الخادم إلا البصمة المشفرة للأكواد.'
                  : 'For security, only SHA-256 hashes are stored on the server after this screen.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(freshCodes.map((c) => c.code).join('\n'), 'all')}
              className="sd-press inline-flex items-center gap-1.5 rounded-xl bg-[#14C8A5] px-3.5 py-2 text-xs font-extrabold text-[#0B1120] hover:bg-[#0EA587]"
            >
              {copiedKey === 'all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'all'
                ? lang === 'ar'
                  ? 'تم نسخ الكل'
                  : 'Copied All'
                : lang === 'ar'
                ? 'نسخ الكل'
                : 'Copy All'}
            </button>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pe-1">
            {freshCodes.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/70 bg-[#0F172A] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-bold text-white sm:text-sm">
                    {item.code}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {item.rewardPlan.toUpperCase()}
                    {item.durationDays > 0 ? ` · ${item.durationDays}d` : ''}
                    {item.pointsBonus > 0 ? ` · +${item.pointsBonus} pts` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(item.code, item.id)}
                  className="sd-press inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#14C8A5]/40 bg-[#14C8A5]/15 px-2.5 py-1.5 text-xs font-bold text-[#14C8A5]"
                >
                  {copiedKey === item.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === item.id
                    ? lang === 'ar'
                      ? 'تم'
                      : 'Copied'
                    : lang === 'ar'
                    ? 'نسخ'
                    : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Existing codes list */}
      <div className="space-y-3 rounded-[22px] border border-slate-200 bg-white p-5 dark:border-slate-700/70 dark:bg-[#1E293B]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'سجل الأكواد' : 'Code History'}
          </h2>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'all', label: lang === 'ar' ? 'الكل' : 'All' },
                { id: 'available', label: lang === 'ar' ? 'متاح' : 'Available' },
                { id: 'used', label: lang === 'ar' ? 'مستخدم' : 'Used' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                  filter === f.id
                    ? 'bg-[#14C8A5] text-[#0B1120]'
                    : 'bg-slate-100 text-slate-500 dark:bg-[#0F172A] dark:text-slate-400'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loadingList ? (
          <div className="flex justify-center py-8 text-[#14C8A5]">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : filteredCodes.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            {lang === 'ar' ? 'لا توجد أكواد في هذا القسم.' : 'No codes in this category yet.'}
          </p>
        ) : (
          <div className="space-y-2">
            {filteredCodes.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-700/70 dark:bg-[#0F172A]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {c.preview}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                        c.rewardPlan === 'pro'
                          ? 'bg-[#F5B942]/15 text-[#F5B942]'
                          : c.rewardPlan === 'premium'
                          ? 'bg-amber-400/15 text-amber-400'
                          : 'bg-[#14C8A5]/15 text-[#14C8A5]'
                      }`}
                    >
                      {c.rewardPlan}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                        c.used
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {c.used
                        ? lang === 'ar'
                          ? 'مستخدم'
                          : 'Used'
                        : lang === 'ar'
                        ? 'متاح'
                        : 'Available'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {c.durationDays > 0 ? `${c.durationDays}d` : ''}
                    {c.durationDays > 0 && c.pointsBonus > 0 ? ' · ' : ''}
                    {c.pointsBonus > 0 ? `+${c.pointsBonus} pts` : ''}
                    {c.label ? ` · ${c.label}` : ''}
                    {c.usedByName ? ` · @${c.usedByName}` : ''}
                    {c.maxUses > 1 ? ` · ${c.usedCount}/${c.maxUses}` : ''}
                  </p>
                </div>
                {c.canDelete && (
                  <button
                    type="button"
                    onClick={() => handleDelete(c.id)}
                    aria-label={lang === 'ar' ? 'حذف الكود' : 'Revoke code'}
                    className="sd-press shrink-0 rounded-lg border border-red-500/35 bg-red-500/10 p-2 text-red-400 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
