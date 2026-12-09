import { useEffect, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, X } from 'lucide-react';
import type { Allergen } from '@mbft/shared';
import { allergenLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

export function PageHeader({ title, back, right }: { title: string; back?: string | true; right?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="flex items-center gap-2 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
      {back &&
        (typeof back === 'string' ? (
          <Link to={back} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl text-slate-900 hover:bg-slate-100">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        ) : (
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl text-slate-900 hover:bg-slate-100">
            <ChevronLeft className="h-6 w-6" />
          </button>
        ))}
      <h1 className="flex-1 text-xl font-bold">{title}</h1>
      {right}
    </header>
  );
}

export function AllergenChips({ allergens, className }: { allergens: Allergen[]; className?: string }) {
  if (!allergens?.length) return null;
  return (
    <span className={cn('inline-flex flex-wrap gap-1', className)}>
      {allergens.map((a) => (
        <span key={a} className="chip bg-mom-100 text-mom-700">
          {allergenLabel(a)}
        </span>
      ))}
    </span>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    // Stop the page behind from scrolling while the sheet is open
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  cols,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  cols?: number;
}) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={o.value === value ? 'seg-on' : 'seg'}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{children}</p>;
}

export function Spinner() {
  return <div className="mx-auto my-10 h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" aria-label="Loading" />;
}

/** Keeps the main action in reach: sticks just above the bottom menu while the form scrolls. */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(3.5rem+1px+max(0.25rem,calc(env(safe-area-inset-bottom)-1rem)))] z-30 -mx-5 flex gap-2 border-t border-slate-200 bg-slate-50/95 px-5 py-3 backdrop-blur">
      {children}
    </div>
  );
}
