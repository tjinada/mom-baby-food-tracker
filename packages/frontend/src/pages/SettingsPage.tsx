import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { ageInMonths, type Settings } from '@mbft/shared';
import { apiClient, getErrorMessage } from '@/api/client';
import { keys, useGrowth, useSettings } from '@/api/hooks';
import { formatDate, localDate } from '@/lib/dates';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { GrokSignIn } from '@/components/GrokSignIn';
import { ErrorText, PageHeader, Segmented, Spinner, StickyActions } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

export function SettingsPage() {
  const qc = useQueryClient();
  const { data: settings, isLoading } = useSettings();
  const [form, setForm] = useState<Settings>();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  // Jump to a section when linked with #weigh-ins from the Today page
  useEffect(() => {
    if (form && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [!!form]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !form) return <Spinner />;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setForm({ ...form, [k]: v });
    setSaved(false);
  };

  const pick = (x?: Settings) =>
    x && JSON.stringify([x.babyName, x.birthDate || '', x.sex ?? '', Number(x.dailyKcalTarget), Number(x.reactionWindowHours.min), Number(x.reactionWindowHours.max)]);
  const dirty = pick(form) !== pick(settings);

  const save = async () => {
    setError(undefined);
    const w = { min: Number(form.reactionWindowHours.min), max: Number(form.reactionWindowHours.max) };
    if (!(Number(form.dailyKcalTarget) > 0)) return setError('Enter a daily calorie target above 0.');
    if (!(w.min >= 0) || !(w.max > w.min)) return setError('The look-back window needs "To" to be larger than "From".');
    setSaving(true);
    try {
      await apiClient.put('/settings', {
        babyName: form.babyName,
        birthDate: form.birthDate || undefined,
        sex: form.sex,
        dailyKcalTarget: Number(form.dailyKcalTarget),
        nursingKcalPerMinute: Number(form.nursingKcalPerMinute),
        reactionWindowHours: { min: Number(form.reactionWindowHours.min), max: Number(form.reactionWindowHours.max) },
      });
      await qc.invalidateQueries();
      setSaved(true);
      toast('Settings saved');
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const age = form.birthDate ? ageInMonths(form.birthDate) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Settings" />
      <section className="card flex flex-col gap-4 p-4">
        <h2 className="font-semibold">Baby</h2>
        <label className="label flex flex-col gap-1.5">
          Name
          <input className="input" value={form.babyName} onChange={(e) => set('babyName', e.target.value)} />
        </label>
        <label className="label flex flex-col gap-1.5">
          Birth date {age !== undefined && <span className="font-normal text-slate-500">({age.toFixed(1)} months)</span>}
          <input type="date" className="input" max={localDate()} value={form.birthDate ?? ''} onChange={(e) => set('birthDate', e.target.value)} />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="label">Sex (for WHO growth curves)</span>
          <Segmented options={[{ value: 'male', label: 'Boy' }, { value: 'female', label: 'Girl' }]} value={form.sex ?? ('' as 'male')} onChange={(v) => set('sex', v)} />
        </div>
      </section>

      <section className="card flex flex-col gap-4 p-4">
        <h2 className="font-semibold">Calories</h2>
        <label className="label flex flex-col gap-1.5">
          Daily target (kcal)
          <input className="input" inputMode="numeric" value={form.dailyKcalTarget} onChange={(e) => set('dailyKcalTarget', e.target.value as unknown as number)} />
        </label>
        <p className="text-xs text-slate-600">Log breast milk as part of a baby meal, for example "120 ml breast milk" or "breast milk 4 oz".</p>
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">Reaction look-back window</h2>
        <p className="text-xs text-slate-600">Foods eaten this many hours before a reaction are shown as possible causes. Use 0 for "From" to include food eaten just before, since hives and vomiting can start within minutes.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="label flex flex-col gap-1.5">
            From (hours)
            <input className="input" inputMode="numeric" value={form.reactionWindowHours.min} onChange={(e) => set('reactionWindowHours', { ...form.reactionWindowHours, min: e.target.value as unknown as number })} />
          </label>
          <label className="label flex flex-col gap-1.5">
            To (hours)
            <input className="input" inputMode="numeric" value={form.reactionWindowHours.max} onChange={(e) => set('reactionWindowHours', { ...form.reactionWindowHours, max: e.target.value as unknown as number })} />
          </label>
        </div>
      </section>

      <ErrorText>{error}</ErrorText>
      {dirty ? (
        <StickyActions>
          <button type="button" className="btn-secondary flex-1" onClick={() => { setForm(settings); setError(undefined); }}>
            Undo
          </button>
          <button type="button" className="btn-primary flex-[1.6]" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </StickyActions>
      ) : (
        <p className="text-center text-xs text-slate-500">{saved ? 'Saved.' : 'Changes to baby, calories and look-back need Save. Everything below saves right away.'}</p>
      )}

      <GrowthSection />
      <GrokSignIn />
      <section className="card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">Appearance</h2>
        <p className="-mt-1 text-xs text-slate-600">Only changes this phone.</p>
        <Segmented<ThemeChoice>
          options={[
            { value: 'system', label: 'Phone setting' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={theme}
          onChange={setTheme}
        />
      </section>

    </div>
  );
}

function GrowthSection() {
  const qc = useQueryClient();
  const { data: growth = [] } = useGrowth();
  const [date, setDate] = useState(localDate());
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [error, setError] = useState<string>();

  const add = async () => {
    setError(undefined);
    try {
      await apiClient.post('/growth', {
        date,
        weightKg: parseFloat(weight) || undefined,
        lengthCm: parseFloat(length) || undefined,
      });
      setWeight('');
      setLength('');
      qc.invalidateQueries({ queryKey: keys.growth });
      toast('Weigh-in added');
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  const remove = async (id: string) => {
    if (!(await confirmDialog({ title: 'Delete this weigh-in?', confirmLabel: 'Delete', danger: true }))) return;
    await apiClient.delete(`/growth/${id}`);
    qc.invalidateQueries({ queryKey: keys.growth });
    toast('Weigh-in deleted');
  };

  return (
    <section id="weigh-ins" className="card mt-2 flex scroll-mt-4 flex-col gap-3 p-4">
      <h2 className="font-semibold">Weigh-ins</h2>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs text-slate-600">Date<input type="date" className="input h-11 px-3" max={localDate()} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">Weight kg<input className="input h-11" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">Length cm<input className="input h-11" inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} /></label>
      </div>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn-secondary" disabled={!weight && !length} onClick={add}>Add weigh-in</button>
      {growth.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {[...growth].sort((a, b) => b.date.localeCompare(a.date)).map((g) => (
            <li key={g._id} className="flex items-center justify-between py-2 text-sm">
              <span>{formatDate(g.date)}</span>
              <span className="text-slate-700">{g.weightKg ? `${g.weightKg} kg` : ''}{g.weightKg && g.lengthCm ? ' · ' : ''}{g.lengthCm ? `${g.lengthCm} cm` : ''}</span>
              <button type="button" aria-label="Delete measurement" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => remove(g._id)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
