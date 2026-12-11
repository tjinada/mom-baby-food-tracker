import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Info as InfoIcon } from 'lucide-react';
import type { RangeChoice } from '@/api/hooks';
import { addDays, formatDate, localDate } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { Sheet } from '@/components/ui';

export type Tab = 'nutrition' | 'reactions' | 'growth';

const RANGE_KEY = 'mbft.insights.range';
const TODAY_KEY = 'mbft.insights.includeToday';
const PRESETS = [7, 14, 30, 90] as const;

function loadChoice(): RangeChoice {
  try {
    const v = JSON.parse(localStorage.getItem(RANGE_KEY) ?? 'null') as RangeChoice | null;
    if (v?.kind === 'days' && PRESETS.includes(v.days as (typeof PRESETS)[number])) return v;
    if (v?.kind === 'all') return v;
    if (v?.kind === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(v.start) && /^\d{4}-\d{2}-\d{2}$/.test(v.end) && v.start <= v.end) return v;
  } catch {
    /* fall through */
  }
  return { kind: 'days', days: 7 };
}

/** A small piece of view state kept in browser storage, so a reload or coming back from another screen keeps it. It never touches food or health records. */
export function useStored<T>(key: string, initial: T, valid: (v: unknown) => v is T, store: 'local' | 'session' = 'local'): [T, (v: T) => void] {
  const area = () => (store === 'local' ? localStorage : sessionStorage);
  const [value, setValue] = useState<T>(() => {
    try {
      const v = JSON.parse(area().getItem(key) ?? 'null') as unknown;
      return valid(v) ? v : initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (v: T) => {
      setValue(v);
      try {
        area().setItem(key, JSON.stringify(v));
      } catch {
        /* private mode */
      }
    },
  ];
}
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/** The period and the "include today" choice, remembered on this device so a reload or a retry keeps them. */
export function useInsightsScope() {
  const [choice, setChoiceRaw] = useState<RangeChoice>(loadChoice);
  const [includeToday, setIncludeRaw] = useState(() => localStorage.getItem(TODAY_KEY) === '1');
  const setChoice = (c: RangeChoice) => {
    setChoiceRaw(c);
    try {
      localStorage.setItem(RANGE_KEY, JSON.stringify(c));
    } catch {
      /* private mode */
    }
  };
  const setIncludeToday = (v: boolean) => {
    setIncludeRaw(v);
    try {
      localStorage.setItem(TODAY_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
  };
  return { choice, setChoice, includeToday, setIncludeToday };
}

export const shortDate = (d: string) => formatDate(d, { month: 'short', day: 'numeric' });
export const spanText = (from: string, to: string) => (from === to ? shortDate(from) : `${shortDate(from)} to ${shortDate(to)}`);
export const choiceLabel = (c: RangeChoice) => (c.kind === 'all' ? 'All time' : c.kind === 'custom' ? 'Custom dates' : `${c.days} days`);

/** The first and last local date a choice covers when it ends today. */
export function choiceDates(c: RangeChoice, today = localDate()): { from?: string; to: string } {
  if (c.kind === 'custom') return { from: c.start, to: c.end };
  if (c.kind === 'all') return { to: today };
  return { from: addDays(today, -(c.days - 1)), to: today };
}

/** Compact period dropdown. "Custom dates" opens a small sheet with two date boxes. */
export function RangeControl({ choice, onChange, allowAll = true }: { choice: RangeChoice; onChange: (c: RangeChoice) => void; allowAll?: boolean }) {
  const [custom, setCustom] = useState(false);
  const today = localDate();
  const [start, setStart] = useState(choice.kind === 'custom' ? choice.start : addDays(today, -6));
  const [end, setEnd] = useState(choice.kind === 'custom' ? choice.end : today);
  const value = choice.kind === 'days' ? String(choice.days) : choice.kind;
  const bad = !start || !end ? 'Choose both dates.' : start > end ? 'The first date must not be after the last date.' : end > today ? 'The last date cannot be in the future.' : undefined;
  return (
    <>
      <select
        aria-label="Date range"
        className="input num h-11 min-h-0 w-auto shrink-0 rounded-full py-0 pl-4 pr-8 text-sm font-semibold"
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'custom') setCustom(true);
          else if (v === 'all') onChange({ kind: 'all' });
          else onChange({ kind: 'days', days: Number(v) });
        }}
      >
        {PRESETS.map((d) => (
          <option key={d} value={d}>
            {d} days
          </option>
        ))}
        {allowAll && <option value="all">All time</option>}
        <option value="custom">{choice.kind === 'custom' ? `${spanText(choice.start, choice.end)} (change)` : 'Custom dates'}</option>
      </select>
      <Sheet open={custom} onClose={() => setCustom(false)} title="Custom dates" subtitle="Both dates are included">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="label flex flex-col gap-1.5">
              <span>First date</span>
              <input type="date" className="input" max={today} value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="label flex flex-col gap-1.5">
              <span>Last date</span>
              <input type="date" className="input" max={today} value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {bad && <p role="alert" className="text-[13px] font-medium text-red-700">{bad}</p>}
          <button
            type="button"
            className="btn-primary"
            disabled={!!bad}
            onClick={() => {
              onChange({ kind: 'custom', start, end });
              setCustom(false);
            }}
          >
            Use these dates
          </button>
        </div>
      </Sheet>
    </>
  );
}

/** Underline tabs with real tab semantics: arrow keys move between them, the panel is linked by id. */
export function UnderlineTabs<T extends string>({ options, value, onChange, label, panelId }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void; label: string; panelId: string }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : d ? (i + d + options.length) % options.length : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-slate-200">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => (refs.current[i] = el)}
            type="button"
            role="tab"
            id={`${panelId}-tab-${o.value}`}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn('-mb-px min-h-[44px] min-w-0 flex-1 border-b-2 px-1 text-[15px] font-semibold transition-colors motion-reduce:transition-none', on ? 'border-primary-600 text-primary-700' : 'border-transparent text-slate-600 hover:text-slate-900')}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A small "i" button that opens an explanation right below it. Works by touch, keyboard and screen reader; Escape closes it. */
export function Info({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  return (
    <span ref={ref} className={cn('contents', className)}>
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="-m-2.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:text-slate-900">
        <InfoIcon className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <span id={id} role="note" className="col-span-full mt-1 block basis-full rounded-xl bg-slate-100 px-3 py-2 text-[13px] font-normal leading-snug text-slate-700">
          {children}
        </span>
      )}
    </span>
  );
}

export function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-slate-600">{label}</dt>
      <dd className="num text-[17px] font-bold leading-tight">{value}</dd>
      {note && <dd className="text-[13px] leading-snug text-slate-600">{note}</dd>}
    </div>
  );
}

/** A whole number with the locale's digit grouping: 1,111. */
export const grp = (n: number) => Math.round(n).toLocaleString();

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
