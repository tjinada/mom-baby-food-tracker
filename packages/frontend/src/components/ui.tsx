import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Check, ChevronDown, ChevronLeft, HelpCircle, X } from 'lucide-react';
import { allergenCertainty, type Allergen } from '@mbft/shared';
import { allergenLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useModal } from './modal';

export function PageHeader({ title, subtitle, back, right }: { title: string; subtitle?: ReactNode; back?: string | true; right?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="flex items-center gap-1 pt-[max(1rem,env(safe-area-inset-top))] pb-1">
      {back &&
        (typeof back === 'string' ? (
          <Link to={back} aria-label="Back" className="icon-btn -ml-2.5 text-slate-900">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        ) : (
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="icon-btn -ml-2.5 text-slate-900">
            <ChevronLeft className="h-6 w-6" />
          </button>
        ))}
      <div className="min-w-0 flex-1">
        <h1 className="text-[22px] font-bold leading-tight tracking-tight">{title}</h1>
        {subtitle && <p className="text-[13px] text-slate-600">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}

/**
 * Allergen tags. `tone` separates a suggestion from something a person checked. The border, the tick and the words
 * all say which, so it never rests on colour. `detail` writes the word out next to each tag.
 */
export function AllergenChips({ allergens, className, tone = 'plain', detail }: { allergens: Allergen[]; className?: string; tone?: 'plain' | 'inferred' | 'confirmed'; detail?: boolean }) {
  if (!allergens?.length) return null;
  const word = tone === 'inferred' ? 'suggested' : tone === 'confirmed' ? 'checked' : undefined;
  return (
    <span className={cn('inline-flex flex-wrap gap-1', className)}>
      {allergens.map((a) => (
        <span key={a} className={cn('chip', tone === 'inferred' ? 'border border-dashed border-momc/70 text-mom-700' : 'bg-mom-100 text-mom-700')}>
          {tone === 'confirmed' && <Check className="h-3 w-3" aria-hidden />}
          {allergenLabel(a)}
          {word && (detail ? <span className="font-normal"> · {word}</span> : <span className="sr-only"> ({word})</span>)}
        </span>
      ))}
    </span>
  );
}

type CertaintyItem = Parameters<typeof allergenCertainty>[0][number];

/**
 * The allergen tags recorded on a meal, split by how sure they were when it was logged.
 * "Checked" means a person reviewed the tags. It does not mean an allergy, and a tag that is missing does not mean the food is free of it.
 */
export function AllergenSummary({ items, inline, className }: { items: CertaintyItem[]; /** One wrapped line for timeline rows. */ inline?: boolean; className?: string }) {
  const c = allergenCertainty(items);
  const none = !c.checked.length && !c.suggested.length;
  if (none && !c.unsureLines && (inline || !c.lines)) return null;
  const unsure = c.unsureLines ? (
    <Badge tone="warn" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>{c.unsureLines} not sure</Badge>
  ) : null;
  if (inline) {
    return (
      <span data-allergen-summary className={cn('inline-flex flex-wrap items-center gap-1', className)}>
        <AllergenChips allergens={c.checked} tone="confirmed" detail />
        <AllergenChips allergens={c.suggested} tone="inferred" detail />
        {unsure}
      </span>
    );
  }
  return (
    <div data-allergen-summary className={cn('flex flex-col gap-1.5 text-[13px] text-slate-700', className)}>
      {c.checked.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">Checked</span> <AllergenChips allergens={c.checked} tone="confirmed" />
        </p>
      )}
      {c.suggested.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">Suggested, not checked</span> <AllergenChips allergens={c.suggested} tone="inferred" />
        </p>
      )}
      {unsure && <p className="flex flex-wrap items-center gap-1.5">{unsure}</p>}
      {none && !c.unsureLines && <p>{c.checkedEmptyLines === c.lines ? 'No allergens, checked.' : 'None found, not checked.'}</p>}
    </div>
  );
}

/** Bottom sheet on a phone, centred dialog on a wide screen. Focus handling comes from useModal. */
export function Sheet({ open, onClose, title, subtitle, children, full }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; /** Fill the visible screen and let the content manage its own scrolling (search with a list and a fixed footer). */ full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModal(open, ref, onClose);
  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className="fixed inset-x-0 z-50 flex items-end justify-center sm:items-center"
      // Sized to the visible part of the screen, so the panel sits on top of the on-screen keyboard instead of behind it
      style={{ top: 'var(--vvt, 0px)', height: 'var(--vvh, 100dvh)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div aria-hidden className="fade-in fixed inset-0 bg-black/60" onClick={onClose} />
      <div data-sheet-panel className={cn('sheet-in relative w-full max-w-lg overscroll-contain rounded-t-3xl bg-surface px-5 pt-2 ring-1 ring-slate-200 sm:rounded-3xl', full ? 'flex h-[min(94dvh,var(--vvh,100dvh))] flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'max-h-[min(92dvh,var(--vvh,100dvh))] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]')}>
        <div aria-hidden className="mx-auto mb-1 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />
        <div className="sticky top-0 z-10 -mx-5 mb-2 flex items-start justify-between gap-2 bg-surface px-5 pt-1">
          <div className="min-w-0 py-2">
            <h2 id={titleId} data-modal-title tabIndex={-1} className="text-lg font-bold leading-snug outline-none">
              {title}
            </h2>
            {subtitle && <p className="text-[13px] text-slate-600">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-btn -mr-2.5">
            <X className="h-5 w-5" />
          </button>
        </div>
        {full ? <div className="flex min-h-0 flex-1 flex-col">{children}</div> : children}
      </div>
    </div>,
    document.body
  );
}

/**
 * One choice out of a few. A radio group to assistive technology: arrow keys move, one option is checked.
 * `value` may be undefined for "nothing chosen yet".
 */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  cols,
  label,
  invalid,
}: {
  options: Array<{ value: T; label: ReactNode; hint?: string; ariaLabel?: string }>;
  value: T | undefined;
  onChange: (v: T) => void;
  cols?: number;
  label: string;
  invalid?: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = options.findIndex((o) => o.value === value);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (i + d + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} aria-invalid={invalid || undefined} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            ref={(el) => (refs.current[i] = el)}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            tabIndex={on || (current < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(on ? 'seg-on' : 'seg', o.hint && 'flex flex-col items-center justify-center py-1.5 leading-tight', invalid && !on && 'ring-red-500')}
          >
            <span>{o.label}</span>
            {o.hint && <span className={cn('text-xs font-normal', on ? 'text-white/90' : 'text-slate-600')}>{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Underlined tab bar inside a pill, as in the mockups. Same radio semantics as Segmented. */
export function Tabs<T extends string>({ options, value, onChange, label }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="rounded-2xl bg-surface p-1 ring-1 ring-slate-200">
      <Segmented options={options} value={value} onChange={onChange} label={label} />
    </div>
  );
}

export function ErrorText({ children, id }: { children?: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** Small inline message under a field. */
export function FieldError({ children, id }: { children?: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <span id={id} role="alert" className="text-[13px] font-medium text-red-700">
      {children}
    </span>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="my-8 flex flex-col items-center gap-2 text-[13px] text-slate-600">
      <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-slate-200 border-t-primary-400" aria-hidden />
      <span>{label}…</span>
    </div>
  );
}

/** Grey blocks the size of the content that is loading, so the page does not jump when it arrives. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton', className)} />;
}

export function EmptyState({ icon, title, children, actions }: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-5 py-6 text-center">
      {icon && <span className="tile text-slate-500">{icon}</span>}
      <p className="text-[15px] font-semibold">{title}</p>
      {children && <p className="hint max-w-xs">{children}</p>}
      {actions && <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Keeps the main action in reach: sticks above the bottom menu, or at the bottom edge on a focused logging form. */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="no-print sticky bottom-[var(--sticky-bottom,0px)] z-30 -mx-5 mt-auto flex gap-2 border-t border-slate-200 bg-slate-50/95 px-5 pb-[var(--sticky-pad,0.75rem)] pt-3 backdrop-blur">
      {children}
    </div>
  );
}

/** A section that opens on tap ("How calculated", "Advanced"). Native details: works with a keyboard and a screen reader. */
export function Disclosure({ summary, children, className, defaultOpen }: { summary: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  return (
    <details className={cn('group', className)} open={defaultOpen}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-medium text-primary-700 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">{summary}</span>
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {children}
    </details>
  );
}

/** "Estimate", "Incomplete" and similar: a word in a pill, never colour alone. */
export function Badge({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: 'neutral' | 'warn' | 'ok' | 'info'; icon?: ReactNode }) {
  const tones = { neutral: 'bg-elevated text-slate-700', warn: 'bg-amber-100 text-amber-900', ok: 'bg-ok/15 text-ok', info: 'bg-primary-100 text-primary-800' };
  return (
    <span className={cn('chip shrink-0', tones[tone])}>
      {icon}
      {children}
    </span>
  );
}
export const UnknownBadge = ({ count }: { count?: number }) => (
  <Badge tone="warn" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>
    {count && count > 1 ? `${count} unknown` : 'Incomplete'}
  </Badge>
);

export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('label flex flex-col gap-1.5', className)}>
      <span>{label}</span>
      {children}
      {hint && !error && <span className="text-[13px] font-normal text-slate-600">{hint}</span>}
      <FieldError>{error}</FieldError>
    </label>
  );
}
