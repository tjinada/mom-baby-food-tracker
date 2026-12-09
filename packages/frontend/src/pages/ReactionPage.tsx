import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { REACTION_LABELS, REACTION_TYPES, type ReactionType } from '@mbft/shared';
import { useLookback, useWrite } from '@/api/hooks';
import { getErrorMessage } from '@/api/client';
import { formatTime, fromLocalInput, hoursAgo, toLocalInput } from '@/lib/dates';
import { AllergenChips, ErrorText, PageHeader } from '@/components/ui';

export function ReactionPage() {
  const navigate = useNavigate();
  const [types, setTypes] = useState<ReactionType[]>([]);
  const [severity, setSeverity] = useState(2);
  const [time, setTime] = useState(toLocalInput());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const save = useWrite('post', '/reactions');
  const at = fromLocalInput(time);
  const { data: lookback } = useLookback(at);

  const submit = async () => {
    if (!types.length) return setError('Pick at least one symptom');
    try {
      await save.mutateAsync({ time: at, types, severity, notes: notes.trim() || undefined });
      navigate('/');
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Log a reaction" back />
      <div className="flex flex-col gap-2">
        <span className="label">What happened? (pick any)</span>
        <div className="flex flex-wrap gap-2">
          {REACTION_TYPES.map((t) => {
            const on = types.includes(t);
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => setTypes(on ? types.filter((x) => x !== t) : [...types, t])}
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
        <div className="flex justify-between text-xs text-slate-600"><span>Mild</span><span>Severe</span></div>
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
      <button type="button" className="btn-primary" disabled={save.isPending} onClick={submit}>Save reaction</button>
    </div>
  );
}
