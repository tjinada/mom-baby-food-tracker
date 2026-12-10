import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModal } from './modal';
import { AlertCircle, Check, CloudOff } from 'lucide-react';

/* ---------- Toasts: short confirmation after saving or deleting ---------- */

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'queued' | 'error';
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
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), t.kind === 'error' ? 5000 : 2600);
    };
    return () => {
      toastListener = undefined;
    };
  }, []);
  // Rendered outside the app root so it is still announced while a sheet makes the page behind it inert
  return createPortal(
    <div role="status" aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[80] flex flex-col items-center gap-2 px-5">
      {items.map((t) => (
        <div key={t.id} className="toast-in flex max-w-sm items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-50 shadow-lg">
          {t.kind === 'queued' ? <CloudOff className="h-4 w-4 shrink-0" aria-hidden /> : t.kind === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> : <Check className="h-4 w-4 shrink-0" aria-hidden />}
          {t.text}
        </div>
      ))}
    </div>,
    document.body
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

  const boxRef = useRef<HTMLDivElement>(null);
  useModal(!!req, boxRef, () => close(null));

  const close = (v: string | boolean | null) => {
    req?.resolve(v);
    setReq(undefined);
  };

  if (!req) return null;
  const canConfirm = !req.input || value.trim().length > 0;
  return createPortal(
    <div ref={boxRef} style={{ top: 'var(--vvt, 0px)', height: 'var(--vvh, 100dvh)' }} className="fixed inset-x-0 z-[70] flex items-center justify-center px-6" role="alertdialog" aria-modal="true" aria-label={req.title}>
      <div aria-hidden className="fade-in fixed inset-0 bg-black/60" onClick={() => close(null)} />
      <form
        className="sheet-in relative w-full max-w-sm rounded-3xl bg-surface p-5 shadow-xl ring-1 ring-slate-200"
        onSubmit={(e) => {
          e.preventDefault();
          if (canConfirm) close(req.input ? value.trim() : true);
        }}
      >
        <h2 data-modal-title tabIndex={-1} className="text-lg font-bold outline-none">{req.title}</h2>
        {req.body && <p className="mt-1 text-sm text-slate-600">{req.body}</p>}
        {req.input && (
          <label className="label mt-3 flex flex-col gap-1.5">
            {req.input.label}
            <input ref={inputRef} data-autofocus className="input" value={value} placeholder={req.input.placeholder} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={() => close(null)}>
            Cancel
          </button>
          <button type="submit" disabled={!canConfirm} className={req.danger ? 'btn bg-[#b91c1c] text-white hover:brightness-110' : 'btn-primary'}>
            {req.confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
