import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { REACTION_LABELS, REACTION_TYPES, SEVERITY_LABELS, type ReactionType } from '@mbft/shared';
import { useReaction, useWrite } from '@/api/hooks';
import { getErrorMessage } from '@/api/client';
import { defaultEntryTime, formatDate, fromLocalInput, localDate, toLocalInput } from '@/lib/dates';
import { clearDraft, loadDraft, newClientId, saveDraft } from '@/lib/drafts';
import { cn } from '@/lib/utils';
import { ErrorText, Field, FieldError, PageHeader, Segmented, Spinner, StickyActions } from '@/components/ui';
import { ExposureTimeline } from '@/components/ExposureTimeline';
import { toast } from '@/components/feedback';

interface Draft {
  types: ReactionType[];
  severity?: number;
  otherText: string;
  time: string;
  endTime: string;
  notes: string;
  clientId: string;
}
const DRAFT = 'reaction';

export function ReactionPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get('id') ?? undefined;
  const { data: editing } = useReaction(editId);
  const [types, setTypes] = useState<ReactionType[]>([]);
  // No default: a severity is only ever saved when somebody chose it
  const [severity, setSeverity] = useState<number>();
  const [otherText, setOtherText] = useState('');
  const [time, setTime] = useState(() => defaultEntryTime(params.get('date')));
  const [endTime, setEndTime] = useState('');
  const [notes, setNotes] = useState('');
  const [clientId, setClientId] = useState(newClientId);
  const [errors, setErrors] = useState<{ types?: string; severity?: string; other?: string; end?: string }>({});
  const [error, setError] = useState<string>();
  const save = useWrite(editId ? 'put' : 'post', editId ? `/reactions/${editId}` : '/reactions');
  const typesRef = useRef<HTMLDivElement>(null);
  const sevRef = useRef<HTMLDivElement>(null);
  const otherRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  const touched = useRef(false);
  const [restored, setRestored] = useState(false);

  // A reaction half entered and interrupted comes back as it was
  useEffect(() => {
    if (editId) return;
    const d = loadDraft<Draft>(DRAFT)?.data;
    if (!d || params.get('date')) return;
    setTypes(d.types ?? []);
    setSeverity(d.severity);
    setOtherText(d.otherText ?? '');
    setTime(d.time || time);
    setEndTime(d.endTime ?? '');
    setNotes(d.notes ?? '');
    setClientId(d.clientId ?? clientId);
    touched.current = true;
    setRestored(d.types?.length > 0 || !!d.notes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (editId || !touched.current) return;
    saveDraft<Draft>(DRAFT, { types, severity, otherText, time, endTime, notes, clientId });
  }, [editId, types, severity, otherText, time, endTime, notes, clientId]);
  const touch = () => (touched.current = true);

  useEffect(() => {
    if (!editing) return;
    setTypes(editing.types);
    setSeverity(editing.severity);
    setOtherText(editing.otherText ?? '');
    setTime(toLocalInput(editing.time));
    setEndTime(editing.endTime ? toLocalInput(editing.endTime) : '');
    setNotes(editing.notes ?? '');
  }, [editing]);

  let at: string | undefined;
  try {
    at = fromLocalInput(time);
  } catch {
    at = undefined;
  }

  const submit = async () => {
    if (save.isPending) return;
    setError(undefined);
    const errs: typeof errors = {};
    if (!types.length) errs.types = 'Pick at least one symptom.';
    if (types.includes('other') && !otherText.trim()) errs.other = 'Describe what "Other" was.';
    if (!severity) errs.severity = 'Choose how severe it was.';
    if (endTime && at && new Date(endTime) < new Date(time)) errs.end = 'The end time is before the start.';
    setErrors(errs);
    // Take the person to the first thing that needs fixing
    if (errs.types) return typesRef.current?.querySelector('button')?.focus();
    if (errs.other) return otherRef.current?.focus();
    if (errs.severity) return sevRef.current?.querySelector<HTMLElement>('[role=radio]')?.focus();
    if (errs.end) return endRef.current?.focus();
    if (!at) return setError('Enter when the symptoms started.');
    try {
      const res = (await save.mutateAsync({
        time: at,
        types,
        severity,
        otherText: types.includes('other') ? otherText.trim() : undefined,
        endTime: endTime ? fromLocalInput(endTime) : undefined,
        notes: notes.trim() || undefined,
        ...(editId ? {} : { clientId }),
      })) as { queued?: boolean };
      clearDraft(DRAFT);
      toast(res?.queued ? 'Saved on this phone. Will sync when online.' : editId ? 'Reaction updated' : 'Reaction saved', res?.queued ? 'queued' : 'ok');
      navigate('/');
    } catch (e) {
      setError(`${getErrorMessage(e)} Nothing was lost: check and try again.`);
    }
  };

  if (editId && !editing) return <Spinner label="Loading reaction" />;
  const dateNote = !editId && params.get('date') && params.get('date') !== localDate() ? `For ${formatDate(params.get('date')!, { weekday: 'short', month: 'short', day: 'numeric' })}` : undefined;

  return (
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col gap-4">
      <PageHeader title={editId ? 'Edit reaction' : 'Log a reaction'} subtitle={dateNote ?? 'Record symptoms and review what was logged before'} back />

      {restored && (
        <div role="status" className="card flex items-center justify-between gap-3 p-3">
          <p className="text-sm"><span className="font-semibold">Restored your unsaved reaction.</span> Check the time before saving.</p>
          <button
            type="button"
            className="btn-secondary shrink-0"
            onClick={() => {
              clearDraft(DRAFT);
              touched.current = false;
              setTypes([]); setSeverity(undefined); setOtherText(''); setEndTime(''); setNotes(''); setTime(defaultEntryTime(null)); setClientId(newClientId()); setRestored(false);
            }}
          >
            Start over
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="label" id="sym-label">Symptoms (pick any)</span>
        <div ref={typesRef} role="group" aria-labelledby="sym-label" aria-describedby={errors.types ? 'sym-err' : undefined} className="grid grid-cols-2 gap-2">
          {REACTION_TYPES.map((t) => {
            const on = types.includes(t);
            return (
              <button
                key={t}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => { touch(); setErrors((e) => ({ ...e, types: undefined })); setTypes(on ? types.filter((x) => x !== t) : [...types, t]); }}
                className={cn('flex min-h-[48px] items-center gap-2 rounded-xl px-3 text-left text-sm ring-1 transition-colors', on ? 'bg-rx/15 font-semibold ring-rx' : 'bg-elevated ring-slate-200')}
              >
                <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md ring-1', on ? 'bg-rx text-slate-50 ring-rx' : 'ring-slate-300')} aria-hidden>
                  {on && <Check className="h-3.5 w-3.5" />}
                </span>
                {REACTION_LABELS[t]}
              </button>
            );
          })}
        </div>
        <FieldError id="sym-err">{errors.types}</FieldError>
      </div>

      {types.includes('other') && (
        <Field label='What was "Other"?' error={errors.other}>
          <input ref={otherRef} className="input" value={otherText} aria-invalid={!!errors.other || undefined} onChange={(e) => { touch(); setErrors((x) => ({ ...x, other: undefined })); setOtherText(e.target.value); }} placeholder="Swollen lips, hiccups for an hour…" maxLength={200} />
        </Field>
      )}

      <div className="flex flex-col gap-2" ref={sevRef}>
        <span className="label">How severe?</span>
        <Segmented
          label="How severe"
          invalid={!!errors.severity}
          options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: <span className="num text-base font-semibold">{n}</span>, ariaLabel: `${n}, ${SEVERITY_LABELS[n]}` }))}
          value={severity}
          onChange={(n) => { touch(); setErrors((e) => ({ ...e, severity: undefined })); setSeverity(n); }}
        />
        <div className="flex justify-between text-[13px] text-slate-600">
          <span>1 {SEVERITY_LABELS[1]}</span>
          <span aria-live="polite" className="font-semibold text-slate-900">{severity ? `${severity} · ${SEVERITY_LABELS[severity]}` : 'Not chosen yet'}</span>
          <span>5 {SEVERITY_LABELS[5]}</span>
        </div>
        <p className="hint">Your own description of how it looked. It is a note for comparing days, not a medical grading.</p>
        <FieldError>{errors.severity}</FieldError>
      </div>

      <div className="grid grid-cols-1 gap-4 min-[380px]:grid-cols-2">
        <Field label="Symptoms started">
          <input type="datetime-local" className="input" value={time} onChange={(e) => { touch(); setTime(e.target.value); }} />
        </Field>
        <Field label="Settled at (optional)" error={errors.end}>
          <input ref={endRef} type="datetime-local" className="input" value={endTime} aria-invalid={!!errors.end || undefined} onChange={(e) => { touch(); setErrors((x) => ({ ...x, end: undefined })); setEndTime(e.target.value); }} />
        </Field>
      </div>
      <Field label="Notes (optional)">
        <textarea className="input h-20 resize-none py-2.5" value={notes} onChange={(e) => { touch(); setNotes(e.target.value); }} placeholder="Red patches on cheeks, rubbing face…" />
      </Field>
      {types.includes('vomiting') && !editId && <p className="hint -mt-2">After saving, use + Vomit on Today to record each one as it happens.</p>}

      {at && <ExposureTimeline at={at} />}

      <ErrorText>{error}</ErrorText>
      <StickyActions>
        <button type="button" className="btn-primary flex-1" disabled={save.isPending} aria-busy={save.isPending} onClick={submit}>
          {save.isPending ? 'Saving…' : editId ? 'Save changes' : 'Save reaction'}
        </button>
      </StickyActions>
    </div>
  );
}
