import { useEffect, useRef, useState } from 'react';
import { Check, CloudOff } from 'lucide-react';

/* ---------- Toasts: short confirmation after saving or deleting ---------- */

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'queued';
}
let toastListener: ((t: Toast) => void) | undefined;
let nextId = 1;

/** Show a short message above the bottom menu. kind "queued" is for writes saved while offline. */
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  toastListener?.({ id: nextId++, text, kind });
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    toastListener = (t) => {
      setItems((cur) => [...cur.slice(-1), t]);
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), 2600);
    };
    return () => {
      toastListener = undefined;
    };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-5">
      {items.map((t) => (
        <div key={t.id} className="toast-in flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-50 shadow-lg">
          {t.kind === 'queued' ? <CloudOff className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ---------- Confirm / name dialogs (instead of the browser's own pop-ups) ---------- */

interface DialogRequest {
  title: string;
  body?: string;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the dialog asks for a line of text. */
  input?: { label: string; initial?: string; placeholder?: string };
  resolve: (value: string | boolean | null) => void;
}
let dialogListener: ((d: DialogRequest) => void) | undefined;

/** Ask "are you sure?". Resolves true when confirmed. */
export function confirmDialog(opts: { title: string; body?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    if (!dialogListener) return resolve(window.confirm(opts.title));
    dialogListener({ confirmLabel: 'OK', ...opts, resolve: (v) => resolve(v === true) });
  });
}

/** Ask for a short text (for example a meal name). Resolves null when cancelled. */
export function promptDialog(opts: { title: string; label: string; initial?: string; placeholder?: string; confirmLabel?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    if (!dialogListener) return resolve(window.prompt(opts.title, opts.initial));
    dialogListener({
      title: opts.title,
      confirmLabel: opts.confirmLabel ?? 'Save',
      input: { label: opts.label, initial: opts.initial, placeholder: opts.placeholder },
      resolve: (v) => resolve(typeof v === 'string' ? v : null),
    });
  });
}

export function DialogHost() {
  const [req, setReq] = useState<DialogRequest>();
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dialogListener = (d) => {
      setValue(d.input?.initial ?? '');
      setReq(d);
    };
    return () => {
      dialogListener = undefined;
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req]);

  const close = (v: string | boolean | null) => {
    req?.resolve(v);
    setReq(undefined);
  };

  if (!req) return null;
  const canConfirm = !req.input || value.trim().length > 0;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-6" role="alertdialog" aria-modal="true" aria-label={req.title}>
      <button type="button" aria-label="Dismiss" className="absolute inset-0 bg-black/50" onClick={() => close(null)} />
      <form
        className="relative w-full max-w-sm rounded-3xl bg-surface p-5 shadow-xl ring-1 ring-slate-200"
        onSubmit={(e) => {
          e.preventDefault();
          if (canConfirm) close(req.input ? value.trim() : true);
        }}
      >
        <h2 className="text-lg font-bold">{req.title}</h2>
        {req.body && <p className="mt-1 text-sm text-slate-600">{req.body}</p>}
        {req.input && (
          <label className="label mt-3 flex flex-col gap-1.5">
            {req.input.label}
            <input ref={inputRef} className="input" value={value} placeholder={req.input.placeholder} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={() => close(null)}>
            Cancel
          </button>
          <button type="submit" disabled={!canConfirm} className={req.danger ? 'btn bg-[#dc2626] text-white hover:brightness-110' : 'btn-primary'}>
            {req.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
