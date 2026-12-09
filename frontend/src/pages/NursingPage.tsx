import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSettings, useWrite } from '@/api/hooks';
import { getErrorMessage } from '@/api/client';
import { fromLocalInput, toLocalInput } from '@/lib/dates';
import { ErrorText, PageHeader, Segmented } from '@/components/ui';

export function NursingPage() {
  const navigate = useNavigate();
  const { data: settings } = useSettings();
  const [side, setSide] = useState<'left' | 'right' | 'both'>('left');
  const [minutes, setMinutes] = useState('10');
  const [time, setTime] = useState(toLocalInput());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const save = useWrite('post', '/entries');

  const mins = parseFloat(minutes) || 0;
  const est = Math.round(mins * (settings?.nursingKcalPerMinute ?? 5));

  const submit = async () => {
    try {
      await save.mutateAsync({ who: 'baby', kind: 'nursing', time: fromLocalInput(time), nursing: { side, minutes: mins }, notes: notes.trim() || undefined });
      navigate('/');
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Nursing" back />
      <div className="flex flex-col gap-2">
        <span className="label">Side</span>
        <Segmented options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'both', label: 'Both' }]} value={side} onChange={setSide} />
      </div>
      <div className="flex flex-col gap-2">
        <label className="label" htmlFor="mins">Minutes</label>
        <div className="flex gap-2">
          {[5, 10, 15, 20].map((m) => (
            <button key={m} type="button" className={mins === m ? 'seg-on flex-1' : 'seg flex-1'} onClick={() => setMinutes(String(m))}>{m}</button>
          ))}
          <input id="mins" className="input w-20 text-center" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </div>
      </div>
      <label className="label flex flex-col gap-1.5">
        Time
        <input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <label className="label flex flex-col gap-1.5">
        Notes
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="optional" />
      </label>
      <p className="rounded-2xl bg-primary-50 px-4 py-3 text-sm text-primary-900">
        About <b>{est} kcal</b>, estimated at {settings?.nursingKcalPerMinute ?? 5} kcal per minute. Change the rate in Settings.
      </p>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn-primary" disabled={!mins || save.isPending} onClick={submit}>Log nursing</button>
    </div>
  );
}
