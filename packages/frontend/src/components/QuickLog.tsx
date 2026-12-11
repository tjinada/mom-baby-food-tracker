import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Baby, Bookmark, ChevronRight, Milk, CookingPot, Scale, Soup, Utensils, type LucideIcon } from 'lucide-react';
import { entryFeedKind } from '@mbft/shared';
import { useRecentEntries, useSavedMeals } from '@/api/hooks';
import { dateQuery, useSelectedDate } from '@/lib/appState';
import { formatDate, localDate } from '@/lib/dates';
import { num, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Sheet } from './ui';
import { KindIcon } from './feed';

interface Option {
  label: string;
  icon: LucideIcon;
  tone: string;
  to: string;
}

/**
 * The centre Log button: every kind of entry one tap away, from any tab.
 * Each option opens its form for the day selected on Today. Nothing is saved from this sheet.
 */
export function QuickLogSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const date = useSelectedDate();
  const { data: recent = [] } = useRecentEntries(14);
  const { data: saved = [] } = useSavedMeals();
  const dq = dateQuery('&', date);
  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  // A bottle is breast milk or formula, chosen on its own screen; it opens on the kind given last
  const lastBottle = recent.map((x) => (x.who === 'baby' && x.kind === 'meal' && x.items.length === 1 ? entryFeedKind(x) : undefined)).find((k) => k === 'breast_milk' || k === 'formula') ?? 'breast_milk';

  const feeding: Option[] = [
    { label: 'Bottle', icon: Milk, tone: 'text-milk', to: `/log/milk?type=${lastBottle}${dq}` },
    { label: 'Nursing', icon: Baby, tone: 'text-milk', to: `/log/milk?type=nursing${dq}` },
    { label: 'Solid meal', icon: Soup, tone: 'text-solid', to: `/log/meal?who=baby${dq}` },
    { label: 'Saved meal', icon: Bookmark, tone: 'text-solid', to: '/foods?tab=meals' },
    { label: 'Mom meal', icon: Utensils, tone: 'text-momc', to: `/log/meal?who=mom${dq}` },
    { label: 'Reaction', icon: AlertTriangle, tone: 'text-rx', to: `/log/reaction${dateQuery('?', date)}` },
  ];

  // The most recent bottle of each kind, and the saved meals used most recently
  const shortcuts = useMemo(() => {
    const out: Array<{ key: string; kind: 'breast_milk' | 'formula' | 'solid'; title: string; sub: string; to: string }> = [];
    for (const type of ['breast_milk', 'formula'] as const) {
      const e = recent.find((x) => x.who === 'baby' && x.kind === 'meal' && entryFeedKind(x) === type && x.items.length === 1);
      const it = e?.items[0];
      if (it) {
        out.push({
          key: type,
          kind: type,
          title: `${type === 'breast_milk' ? 'Breast milk' : it.foodName} · ${num(it.qty)} ${unitLabel(it.unit)}`,
          sub: 'Same as your last bottle. Check, then save.',
          to: `/log/milk?type=${type}&amount=${it.qty}&unit=${it.unit}${it.foodId ? `&food=${it.foodId}` : ''}${dq}`,
        });
      }
    }
    const byUse = [...saved].filter((s) => s.who === 'baby').sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));
    for (const m of byUse.slice(0, 2)) {
      out.push({ key: m._id, kind: 'solid', title: m.name, sub: `Saved meal · ${m.lastUsedAt ? `last used ${formatDate(localDate(new Date(m.lastUsedAt)), { month: 'short', day: 'numeric' })}` : 'not used yet'} · opens a draft`, to: `/log/meal?saved=${m._id}${dq}` });
    }
    return out;
  }, [recent, saved, dq]);

  return (
    <Sheet open={open} onClose={onClose} title="Quick log" subtitle={date === localDate() ? undefined : `For ${formatDate(date, { weekday: 'long', month: 'short', day: 'numeric' })}`}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2">
          {feeding.map((o) => (
            <button key={o.label} type="button" onClick={() => go(o.to)} className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-elevated px-1 text-center text-[13px] font-semibold leading-tight ring-1 ring-slate-200 transition active:scale-[0.97]">
              <o.icon className={cn('h-6 w-6', o.tone)} strokeWidth={1.9} aria-hidden />
              {o.label}
            </button>
          ))}
        </div>

        {shortcuts.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="section-title" data-shortcuts-title>
                {shortcuts.every((x) => x.kind === 'solid') ? 'Saved meals, last used first' : shortcuts.some((x) => x.kind === 'solid') ? 'Last bottle and saved meals' : 'Same as your last bottle'}
              </h3>
              {saved.length > 0 && (
                <button type="button" className="min-h-[44px] px-1 text-sm font-semibold text-primary-700" onClick={() => go('/foods?tab=meals')}>
                  View all saved meals
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl ring-1 ring-slate-200">
              {shortcuts.map((s) => (
                <li key={s.key}>
                  <button type="button" onClick={() => go(s.to)} className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-100">
                    <KindIcon kind={s.kind} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{s.title}</span>
                      <span className="block text-[13px] text-slate-600">{s.sub}</span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <button type="button" onClick={() => go('/insights?tab=growth&add=1')} className="flex min-h-[52px] items-center gap-3 border-t border-slate-200 pt-1 text-left text-[15px] font-medium">
          <Scale className="h-5 w-5 shrink-0 text-milk" aria-hidden />
          <span className="flex-1">Log weight or length</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
        </button>
        <button type="button" onClick={() => go('/batches')} className="flex min-h-[52px] items-center gap-3 border-t border-slate-200 pt-1 text-left text-[15px] font-medium">
          <CookingPot className="h-5 w-5 shrink-0 text-milk" aria-hidden />
          <span className="flex-1">Prepared batches</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
        </button>
      </div>
    </Sheet>
  );
}
