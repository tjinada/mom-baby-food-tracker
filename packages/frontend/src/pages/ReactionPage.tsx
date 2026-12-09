import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { REACTION_LABELS, REACTION_TYPES, type ReactionType } from '@mbft/shared';
import { useLookback, useReaction, useWrite } from '@/api/hooks';
import { getErrorMessage } from '@/api/client';
import { defaultEntryTime, formatTime, fromLocalInput, hoursAgo, toLocalInput } from '@/lib/dates';
import { AllergenChips, ErrorText, PageHeader, Spinner, StickyActions } from '@/components/ui';
import { toast } from '@/components/feedback';

export function ReactionPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get('id') ?? undefined;
  const { data: editing } = useReaction(editId);
  const [types, setTypes] = useState<ReactionType[]>([]);
  const [severity, setSeverity] = useState(2);
  const [time, setTime] = useState(() => defaultEntryTime(params.get('date')));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const save = useWrite(editId ? 'put' : 'post', editId ? `/reactions/${editId}` : '/reactions');

  useEffect(() => {
    if (!editing) return;
    setTypes(editing.types);
    setSeverity(editing.severity);
    setTime(toLocalInput(editing.time));
    setNotes(editing.notes ?? '');
  }, [editing]);
  const at = fromLocalInput(time);
  const { data: lookback } = useLookback(at);

  const submit = async () => {
    if (!types.length) return setError('Pick at least one symptom');
    try {
      const res = (await save.mutateAsync({ time: at, types, severity, notes: notes.trim() || undefined })) as { queued?: boolean };
      toast(res?.queued ? 'Saved on this phone. Will sync when online.' : editId ? 'Reaction updated' : 'Reaction saved', res?.queued ? 'queued' : 'ok');
      navigate('/');
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  if (editId && !editing) return <Spinner />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={editId ? 'Edit reaction' : 'Log a reaction'} back />
      <div className="flex flex-col gap-2">
        <span className="label">What happened? (pick any)</span>
        <div className="flex flex-wrap gap-2">
          {REACTION_TYPES.map((t) => {
            const on = types.includes(t);
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => { setError(undefined); setTypes(on ? types.filter((x) => x !== t) : [...types, t]); }}
                className={`h-10 rounded-full px-3.5 text-sm ${on ? 'bg-primary-600 font-semibold text-white' : 'bg-surface ring-1 ring-slate-300'}`}>
                {REACTION_LABELS[t]}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="label">How bad?</span>
        <div className="grid grid-cols-5 gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-pressed={severity === n} onClick={() => setSeverity(n)}
              className={severity === n ? 'h-11 rounded-xl bg-mom-600 font-bold text-white' : 'seg'}>{n}</button>
          ))}
        </div>
        <div className="flex justify-between text-xs text-slate-600"><span>1 = mild</span><span>5 = severe</span></div>
      </div>
      <label className="label flex flex-col gap-1.5">
        When
        <input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <label className="label flex flex-col gap-1.5">
        Notes
        <textarea className="input h-20 resize-none py-2.5" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Red patches on cheeks, rubbing face…" />
      </label>

      {lookback && (
        <section className="rounded-2xl bg-mom-50 p-4">
          <h2 className="text-[13px] font-semibold text-mom-700">
            Eaten {lookback.window.min} to {lookback.window.max} hours before
          </h2>
          {lookback.entries.length === 0 ? (
            <p className="mt-1 text-sm text-slate-700">Nothing logged in that window.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {lookback.entries.map((e) => (
                <li key={e._id} className="text-sm text-slate-800">
                  <span className="font-medium">{e.who === 'mom' ? 'Mom' : 'Baby'}</span>, {formatTime(e.time)} ({hoursAgo(e.time, new Date(at))}):{' '}
                  {e.label || e.items.map((i) => i.foodName).join(', ')} <AllergenChips allergens={e.allergens} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ErrorText>{error}</ErrorText>
      <StickyActions>
        <button type="button" className="btn-primary flex-1" disabled={save.isPending} onClick={submit}>
          {save.isPending ? 'Saving…' : editId ? 'Save changes' : 'Save reaction'}
        </button>
      </StickyActions>
    </div>
  );
}
