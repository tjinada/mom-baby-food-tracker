import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FileText, LineChart } from 'lucide-react';
import { ageText, type Settings } from '@mbft/shared';
import { apiClient, getErrorMessage } from '@/api/client';
import { useSettings } from '@/api/hooks';
import { localDate } from '@/lib/dates';
import { MEASURE_NOTE, parseAmount } from '@/lib/format';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { GrokSignIn } from '@/components/GrokSignIn';
import { EmptyState, ErrorText, Field, PageHeader, Segmented, Skeleton, StickyActions } from '@/components/ui';
import { toast } from '@/components/feedback';

/** What the form holds: numbers stay as typed text until Save, so a half-typed value is never coerced. */
interface Form {
  babyName: string;
  birthDate: string;
  target: string;
  showTarget: boolean;
  spoonsPrepared: boolean;
  min: string;
  max: string;
}
const toForm = (s: Settings): Form => ({
  babyName: s.babyName,
  birthDate: s.birthDate ?? '',
  target: String(s.dailyKcalTarget),
  showTarget: s.showKcalTarget !== false,
  spoonsPrepared: s.formulaSpoons === 'prepared',
  min: String(s.reactionWindowHours.min),
  max: String(s.reactionWindowHours.max),
});

export function SettingsPage() {
  const qc = useQueryClient();
  const { data: settings, isLoading, isError, refetch } = useSettings();
  const [form, setForm] = useState<Form>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    if (settings) setForm(toForm(settings));
  }, [settings]);

  // Jump to a section when linked with a # (the reaction screen links to #look-back)
  useEffect(() => {
    if (form && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [!!form]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isError) return <div className="pt-6"><EmptyState title="Settings could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState></div>;
  if (isLoading || !form || !settings)
    return (
      <div className="flex flex-col gap-4" role="status" aria-label="Loading settings">
        <PageHeader title="Settings" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(settings));

  const save = async () => {
    if (saving) return;
    setError(undefined);
    const target = parseAmount(form.target);
    const min = parseAmount(form.min);
    const max = parseAmount(form.max);
    if (!form.babyName.trim()) return setError("Enter the baby's name.");
    if (form.showTarget && !(target !== undefined && target > 0 && target <= 5000)) return setError('Enter a daily calorie target between 1 and 5000, or switch the target off.');
    if (!form.showTarget && form.target.trim() && !(target !== undefined && target >= 0 && target <= 5000)) return setError('The calorie target must be a number up to 5000.');
    if (!(min !== undefined && min >= 0 && min <= 72)) return setError('"From" must be between 0 and 72 hours.');
    if (!(max !== undefined && max >= 1 && max <= 168)) return setError('"To" must be between 1 and 168 hours.');
    if (max <= min) return setError('"To" must be more hours than "From".');
    setSaving(true);
    try {
      await apiClient.put('/settings', {
        babyName: form.babyName.trim(),
        birthDate: form.birthDate,
        dailyKcalTarget: target ?? settings.dailyKcalTarget,
        showKcalTarget: form.showTarget,
        formulaSpoons: form.spoonsPrepared ? 'prepared' : 'ask',
        reactionWindowHours: { min, max },
      });
      await qc.invalidateQueries();
      toast('Settings saved');
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const age = form.birthDate ? ageText(form.birthDate) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Settings" />

      <section className="card flex flex-col gap-4 p-4" aria-labelledby="set-baby">
        <h2 id="set-baby" className="section-title">Baby</h2>
        <Field label="Name">
          <input className="input" value={form.babyName} maxLength={60} onChange={(e) => set('babyName', e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Birth date" hint={age ? `${age} old today` : 'Used only to show age.'}>
          <input type="date" className="input" max={localDate()} value={form.birthDate} onChange={(e) => set('birthDate', e.target.value)} />
        </Field>
      </section>

      <section className="card flex flex-col gap-4 p-4" aria-labelledby="set-target">
        <h2 id="set-target" className="section-title">Daily calorie target</h2>
        <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Show progress against a target</span>
          <input type="checkbox" role="switch" className="h-6 w-6 shrink-0 accent-primary-600" checked={form.showTarget} onChange={(e) => set('showTarget', e.target.checked)} />
        </label>
        {form.showTarget && (
          <Field label="Target (kcal per day)">
            <input className="input num" inputMode="numeric" value={form.target} onChange={(e) => set('target', e.target.value)} />
          </Field>
        )}
        <p className="hint">
          This is a number you choose, ideally with your pediatrician or dietitian. The app never works out a target from age or weight.
          {form.showTarget ? ' Days with nothing logged, or with unknown calories, are shown as incomplete rather than as missing the target.' : ' With it off, Today and Insights show logged calories only.'}
        </p>
      </section>

      <section className="card flex flex-col gap-3 p-4" aria-labelledby="set-formula">
        <h2 id="set-formula" className="section-title">Formula in meals</h2>
        <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Spoons of formula are already mixed</span>
          <input type="checkbox" role="switch" className="h-6 w-6 shrink-0 accent-primary-600" checked={form.spoonsPrepared} onChange={(e) => set('spoonsPrepared', e.target.checked)} />
        </label>
        <p className="hint">
          {form.spoonsPrepared
            ? 'A line such as "4 tbsp formula" is read as formula already mixed with water, and the meal shows a "Prepared" tag on it. Write "formula powder", or use scoops, when you mean dry powder.'
            : 'A line such as "4 tbsp formula" asks each time whether it is mixed formula or dry powder, because powder has about eight times the calories. Turn this on if your spoons are always mixed formula.'}
        </p>
      </section>

      <section id="look-back" className="card flex scroll-mt-4 flex-col gap-3 p-4" aria-labelledby="set-window">
        <h2 id="set-window" className="section-title">Reaction look-back window</h2>
        <p className="hint">When you log a reaction, foods eaten this many hours before it are listed first. It only decides what is listed: it does not say what caused a reaction. Use 0 for "From" to include food eaten just before.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From (hours before)">
            <input className="input num" inputMode="decimal" value={form.min} onChange={(e) => set('min', e.target.value)} />
          </Field>
          <Field label="To (hours before)">
            <input className="input num" inputMode="decimal" value={form.max} onChange={(e) => set('max', e.target.value)} />
          </Field>
        </div>
      </section>

      <ErrorText>{error}</ErrorText>
      {dirty ? (
        <StickyActions>
          <button type="button" className="btn-secondary flex-1" onClick={() => { setForm(toForm(settings)); setError(undefined); }}>
            Undo
          </button>
          <button type="button" className="btn-primary flex-[1.6]" disabled={saving} aria-busy={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </StickyActions>
      ) : (
        <p className="text-center text-[13px] text-slate-600">The three sections above save together when you press Save. Everything below saves right away.</p>
      )}

      <section className="flex flex-col gap-2" aria-labelledby="set-records">
        <h2 id="set-records" className="section-title">Records</h2>
        <div className="card divide-y divide-slate-100 overflow-hidden">
          <Link to="/insights?tab=growth" className="flex min-h-[60px] items-center gap-3 px-3 py-2 hover:bg-slate-100">
            <span className="tile"><LineChart className="h-5 w-5 text-milk" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Growth</span>
              <span className="block text-[13px] text-slate-600">Weights and lengths now live under Insights</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
          </Link>
          <Link to="/insights/report" className="flex min-h-[60px] items-center gap-3 px-3 py-2 hover:bg-slate-100">
            <span className="tile"><FileText className="h-5 w-5 text-milk" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Visit summary</span>
              <span className="block text-[13px] text-slate-600">Print or download for an appointment</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
          </Link>
        </div>
      </section>

      <section className="card flex flex-col gap-2 p-4" aria-labelledby="set-measures">
        <h2 id="set-measures" className="section-title">Measuring spoons</h2>
        <p className="text-sm text-slate-700" data-measure-note>{MEASURE_NOTE}</p>
        <p className="hint">This is fixed, so that old and new meals are worked out the same way. A label that gives its serving in ml or grams is used as printed.</p>
      </section>

      <section className="card flex flex-col gap-3 p-4" aria-labelledby="set-look">
        <h2 id="set-look" className="section-title">Appearance</h2>
        <Segmented<ThemeChoice>
          label="Theme"
          options={[
            { value: 'system', label: 'Phone setting' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={theme}
          onChange={setTheme}
        />
        <p className="hint">Only changes this phone.</p>
      </section>

      <GrokSignIn />

      <p className="hint px-1 pb-2">Your records are kept on your own server. This app is a logbook: it does not diagnose, and it is not a substitute for advice from your baby's doctor.</p>
    </div>
  );
}
