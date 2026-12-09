import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Calculator, Minus, Plus } from 'lucide-react';
import { VOLUME_ML, computeEntry, entryFeedKind, explainKcal, foodCategory, foodPrep, type EntryBody, type Unit } from '@mbft/shared';
import { getErrorMessage } from '@/api/client';
import { useEntry, useFoods, useRecentEntries, useWrite } from '@/api/hooks';
import { defaultEntryTime, formatDate, fromLocalInput, localDate, toLocalInput } from '@/lib/dates';
import { newClientId } from '@/lib/drafts';
import { kcal, num, parseAmount } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge, Disclosure, ErrorText, Field, FieldError, PageHeader, Segmented, Skeleton, Spinner, StickyActions, Tabs } from '@/components/ui';
import { toast } from '@/components/feedback';

type Mode = 'breast_milk' | 'formula' | 'nursing';
type VolUnit = 'ml' | 'oz';
const OZ = VOLUME_ML.oz as number;
const PRESETS: Record<VolUnit, number[]> = { ml: [60, 90, 120, 150, 180], oz: [2, 3, 4, 5, 6] };
const MINUTES = [5, 10, 15, 20, 30];

const toUnit = (ml: number, unit: VolUnit) => (unit === 'ml' ? Math.round(ml * 10) / 10 : Math.round((ml / OZ) * 100) / 100);
const toMl = (qty: number, unit: VolUnit) => (unit === 'ml' ? qty : qty * OZ);

export function LogMilkPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const editId = params.get('id') ?? undefined;
  const { data: editing } = useEntry(editId);
  const { data: foods = [], isLoading: foodsLoading } = useFoods();
  const { data: recent = [] } = useRecentEntries(14);

  const [mode, setMode] = useState<Mode>((params.get('type') as Mode) || 'breast_milk');
  const [unit, setUnit] = useState<VolUnit>(params.get('unit') === 'oz' ? 'oz' : 'ml');
  // What is in the box, in the chosen unit. Switching unit converts it, so the same amount of milk stays entered.
  const [amountText, setAmountText] = useState(params.get('amount') ?? '');
  const [offeredText, setOfferedText] = useState('');
  const [showOffered, setShowOffered] = useState(false);
  const [foodId, setFoodId] = useState(params.get('food') ?? '');
  const [time, setTime] = useState(() => defaultEntryTime(params.get('date')));
  const [notes, setNotes] = useState('');
  const [minutesText, setMinutesText] = useState('');
  const [side, setSide] = useState<'left' | 'right' | 'both'>();
  const [volumeText, setVolumeText] = useState('');
  const [showVolume, setShowVolume] = useState(false);
  const [clientId] = useState(newClientId);
  const [error, setError] = useState<string>();
  const [tried, setTried] = useState(false);

  const milkFood = useMemo(() => foods.find((f) => foodCategory(f) === 'breast_milk'), [foods]);
  const formulas = useMemo(() => foods.filter((f) => foodCategory(f) === 'formula' && foodPrep(f) === 'prepared'), [foods]);
  const food = mode === 'breast_milk' ? milkFood : mode === 'formula' ? (formulas.find((f) => f._id === foodId) ?? (formulas.length === 1 ? formulas[0] : undefined)) : undefined;

  // Editing an existing bottle or nursing session
  useEffect(() => {
    if (!editing) return;
    const kind = entryFeedKind(editing);
    setTime(toLocalInput(editing.time));
    setNotes(editing.notes ?? '');
    if (editing.kind === 'nursing') {
      setMode('nursing');
      setMinutesText(editing.nursing?.minutes ? String(editing.nursing.minutes) : '');
      setSide(editing.nursing?.side);
      if (editing.nursing?.volumeMl) {
        setVolumeText(String(editing.nursing.volumeMl));
        setShowVolume(true);
      }
      return;
    }
    const it = editing.items[0];
    setMode(kind === 'formula' ? 'formula' : 'breast_milk');
    if (it) {
      const u: VolUnit = it.unit === 'oz' ? 'oz' : 'ml';
      setUnit(u);
      setAmountText(String(u === 'oz' ? it.qty : toUnit((VOLUME_ML[it.unit] ?? 1) * it.qty, 'ml')));
      setFoodId(it.foodId ?? '');
    }
    if (editing.feed?.offered !== undefined) {
      setOfferedText(String(editing.feed.offered));
      setShowOffered(true);
    }
  }, [editing]);


  const minutes = minutesText.trim() ? parseAmount(minutesText) : undefined;
  const volume = showVolume && volumeText.trim() ? parseAmount(volumeText) : undefined;

  // Switching units shows a rounded number, so remember what it stood for: going there and back, or saving
  // without retyping, uses the exact quantity instead of the rounded display.
  const exact = useRef<Record<string, { text: string; value: number }>>({});
  const precise = (field: 'amount' | 'offered', text: string): number | undefined => {
    const e = exact.current[field];
    return e && e.text === text ? e.value : parseAmount(text);
  };
  const switchUnit = (next: VolUnit) => {
    if (next === unit) return;
    const conv = (field: 'amount' | 'offered', t: string) => {
      const v = precise(field, t);
      if (v === undefined) return t;
      const value = next === 'oz' ? toMl(v, unit) / OZ : toMl(v, unit);
      const text = String(toUnit(toMl(v, unit), next));
      exact.current[field] = { text, value };
      return text;
    };
    setAmountText(conv('amount', amountText));
    if (offeredText.trim()) setOfferedText(conv('offered', offeredText));
    setUnit(next);
  };
  const amount = precise('amount', amountText);
  const offered = offeredText.trim() ? precise('offered', offeredText) : undefined;
  const step = unit === 'ml' ? 10 : 0.5;
  const bump = (d: number) => setAmountText(String(Math.max(0, Math.round(((amount ?? 0) + d) * 100) / 100)));

  // Amounts actually used recently for this kind of bottle, most recent first
  const recentAmounts = useMemo(() => {
    if (mode === 'nursing') return [];
    const seen = new Set<number>();
    const out: number[] = [];
    for (const e of recent) {
      if (e.who !== 'baby' || e.kind !== 'meal' || e.items.length !== 1 || entryFeedKind(e) !== mode) continue;
      const it = e.items[0];
      const ml = VOLUME_ML[it.unit];
      if (ml === undefined) continue;
      const v = toUnit(it.qty * ml, unit);
      if (!seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
      if (out.length >= 4) break;
    }
    return out;
  }, [recent, mode, unit]);
  const chips = recentAmounts.length ? recentAmounts : PRESETS[unit];

  const body: EntryBody | undefined = useMemo(() => {
    let iso: string;
    try {
      iso = fromLocalInput(time);
    } catch {
      return undefined;
    }
    const common = { who: 'baby' as const, time: iso, notes: notes.trim() || undefined, ...(editId ? {} : { clientId }) };
    if (mode === 'nursing') {
      return { ...common, kind: 'nursing', items: [], nursing: { ...(side ? { side } : {}), ...(minutes !== undefined ? { minutes } : {}), ...(volume !== undefined ? { volumeMl: volume } : {}) } };
    }
    return {
      ...common,
      kind: 'meal',
      feed: { type: mode, unit: unit as Unit, ...(showOffered && offered !== undefined ? { offered } : {}) },
      groups: [{ kind: 'separate', fraction: 1 }],
      items: [{ raw: '', foodId: food?._id, foodName: food?.name ?? (mode === 'breast_milk' ? 'Breast milk' : 'Formula'), qty: amount ?? 0, unit: unit as Unit }],
    };
  }, [mode, time, notes, side, minutes, volume, unit, amount, offered, showOffered, food, clientId, editId]);

  const preview = useMemo(() => (body ? computeEntry({ ...body, acknowledgeUnknown: true }, foods, editing) : undefined), [body, foods, editing]);
  const entry = preview?.entry;
  const item = entry?.items[0];
  const known = entry?.kcalStatus === 'complete';
  const offeredProblem = preview?.problems.find((p) => p.code === 'offered_under_consumed')?.message;

  const save = useWrite<EntryBody>(editId ? 'put' : 'post', editId ? `/entries/${editId}` : '/entries');

  const amountError = mode !== 'nursing' && tried && !(amount !== undefined && amount > 0) ? 'Enter how much was drunk.' : undefined;
  const nursingError = mode === 'nursing' && tried && !((minutes ?? 0) > 0) && !((volume ?? 0) > 0) ? 'Enter how many minutes the feed lasted.' : undefined;
  const formulaError = mode === 'formula' && tried && !food ? 'Choose which formula this was.' : undefined;

  const submit = async () => {
    if (save.isPending) return;
    setTried(true);
    setError(undefined);
    if (!body) return setError('Enter the time of the feed.');
    if (mode !== 'nursing' && !(amount !== undefined && amount > 0)) return;
    if (mode === 'nursing' && !((minutes ?? 0) > 0) && !((volume ?? 0) > 0)) return;
    if (mode === 'formula' && !food) return;
    if (offeredProblem) return;
    try {
      const res = (await save.mutateAsync({ ...body, acknowledgeUnknown: true })) as { queued?: boolean };
      toast(
        res?.queued
          ? 'Saved on this phone. Will sync when online.'
          : editId
            ? 'Feed updated'
            : mode === 'nursing'
              ? 'Nursing logged'
              : known
                ? `Logged ${num(amount!)} ${unit === 'oz' ? 'fl oz' : 'ml'} · ${kcal(entry!.totalKcal)} kcal`
                : `Logged ${num(amount!)} ${unit === 'oz' ? 'fl oz' : 'ml'}`,
        res?.queued ? 'queued' : 'ok'
      );
      navigate('/');
    } catch (e) {
      setError(`${getErrorMessage(e)} Nothing was lost: check and try again.`);
    }
  };

  if (editId && !editing) return <Spinner label="Loading feed" />;
  const unitText = unit === 'oz' ? 'fl oz' : 'ml';
  const dateNote = !editId && params.get('date') && params.get('date') !== localDate() ? `For ${formatDate(params.get('date')!, { weekday: 'short', month: 'short', day: 'numeric' })}` : undefined;
  const title = editId ? 'Edit feed' : mode === 'nursing' ? 'Log nursing' : mode === 'formula' ? 'Log formula' : 'Log breast milk';

  return (
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col gap-4">
      <PageHeader title={title} subtitle={dateNote} back />

      <Tabs
        label="Kind of feed"
        value={mode}
        onChange={(m) => { setMode(m); setTried(false); setError(undefined); }}
        options={[
          { value: 'breast_milk', label: 'Breast milk' },
          { value: 'formula', label: 'Formula' },
          { value: 'nursing', label: 'Nursing' },
        ]}
      />

      {mode !== 'nursing' ? (
        <>
          {mode === 'formula' && (
            foodsLoading ? (
              <Skeleton className="h-12" />
            ) : formulas.length === 0 ? (
              <div className="card flex flex-col gap-2 p-4">
                <p className="text-sm">There is no prepared formula in your foods yet. Add yours from the tin so the calories match your product.</p>
                <Link to="/foods?new=formula" className="btn-secondary self-start">Add your formula</Link>
              </div>
            ) : formulas.length > 1 ? (
              <Field label="Which formula" error={formulaError}>
                <select className="input px-3" value={food?._id ?? ''} onChange={(e) => setFoodId(e.target.value)}>
                  <option value="">Choose…</option>
                  {formulas.map((f) => (
                    <option key={f._id} value={f._id}>{f.name}</option>
                  ))}
                </select>
              </Field>
            ) : (
              <p className="hint">Prepared formula: <span className="font-semibold text-slate-900">{formulas[0].name}</span>. For dry powder stirred into food, log a solid meal instead.</p>
            )
          )}

          <section className="card flex flex-col items-center gap-3 p-4">
            <div className="flex w-full items-center justify-between">
              <label htmlFor="milk-amount" className="eyebrow">Amount drunk</label>
              <div className="w-32">
                <Segmented label="Unit" value={unit} onChange={switchUnit} options={[{ value: 'ml', label: 'ml' }, { value: 'oz', label: 'fl oz' }]} />
              </div>
            </div>
            <div className="flex w-full items-center justify-between gap-3">
              <button type="button" aria-label={`Less, by ${step} ${unitText}`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-elevated ring-1 ring-slate-200 active:scale-95" onClick={() => bump(-step)}>
                <Minus className="h-5 w-5" aria-hidden />
              </button>
              <div className="flex min-w-0 items-baseline justify-center gap-1.5">
                <input
                  id="milk-amount"
                  className="num w-32 min-w-0 bg-transparent text-center text-[44px] font-bold leading-none text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  inputMode="decimal"
                  placeholder="0"
                  value={amountText}
                  aria-invalid={!!amountError || undefined}
                  onChange={(e) => setAmountText(e.target.value)}
                />
                <span className="text-base text-slate-600">{unitText}</span>
              </div>
              <button type="button" aria-label={`More, by ${step} ${unitText}`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-elevated ring-1 ring-slate-200 active:scale-95" onClick={() => bump(step)}>
                <Plus className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <FieldError>{amountError}</FieldError>
            <div className="flex w-full flex-col gap-1.5">
              <span className="text-[13px] text-slate-600">{recentAmounts.length ? 'Recent amounts' : 'Common amounts'}</span>
              <div className="flex flex-wrap gap-2">
                {chips.map((v) => (
                  <button key={v} type="button" aria-pressed={amount === v} onClick={() => setAmountText(String(v))} className={cn('num min-h-[44px] min-w-[3.25rem] rounded-xl px-3 text-sm ring-1', amount === v ? 'bg-primary-600 font-semibold text-white ring-primary-600' : 'bg-elevated ring-slate-200')}>
                    {num(v, 2)}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {showOffered ? (
            <Field
              label={`Amount offered (${unitText}, optional)`}
              error={offeredProblem}
              hint={offered !== undefined && amount !== undefined && offered >= amount ? `${num(offered - amount, 2)} ${unitText} left over. Only the amount drunk is counted.` : 'Only the amount drunk is counted.'}
            >
              <input className="input num" inputMode="decimal" value={offeredText} aria-invalid={!!offeredProblem || undefined} onChange={(e) => setOfferedText(e.target.value)} placeholder={unit === 'ml' ? '150' : '5'} />
            </Field>
          ) : (
            <button type="button" className="btn-ghost -my-1 self-start text-sm" onClick={() => setShowOffered(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Add the amount offered
            </button>
          )}

          <section className="card p-4" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow">{known ? (entry?.kcalEstimated ? 'Estimated calories' : 'Calories') : 'Calories'}</p>
                <p className="num text-[28px] font-bold leading-tight text-primary-700">{amount && known ? `${kcal(entry!.totalKcal)} kcal` : amount && !food ? 'Unknown' : '–'}</p>
              </div>
              {known && entry?.kcalEstimated && <Badge>Estimate</Badge>}
            </div>
            {amount && item?.basis ? (
              <Disclosure summary={<><Calculator className="h-4 w-4" aria-hidden /> How calculated</>}>
                <div className="flex flex-col gap-1 pb-1 text-[13px] text-slate-700">
                  {explainKcal(item.basis, item.qty, item.unit).steps.map((s, i) => (
                    <p key={i} className="num">{s}</p>
                  ))}
                  <p className="mt-1">
                    {mode === 'breast_milk'
                      ? 'Breast milk varies from feed to feed. This uses the typical value saved under Foods, so treat it as an estimate.'
                      : `Uses the values saved for ${item.foodName} under Foods. Check them against your tin.`}
                  </p>
                </div>
              </Disclosure>
            ) : amount && !food && !foodsLoading ? (
              <p className="hint mt-1">{mode === 'breast_milk' ? 'There is no breast milk food in your list, so the volume is saved without calories.' : 'Choose a formula above to work out calories.'}</p>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <section className="card flex flex-col gap-3 p-4">
            <Field label="How long, in minutes" error={nursingError}>
              <input className="input num" inputMode="decimal" value={minutesText} aria-invalid={!!nursingError || undefined} onChange={(e) => setMinutesText(e.target.value)} placeholder="15" />
            </Field>
            <div className="flex flex-wrap gap-2">
              {MINUTES.map((m) => (
                <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutesText(String(m))} className={cn('num min-h-[44px] min-w-[3.25rem] rounded-xl px-3 text-sm ring-1', minutes === m ? 'bg-primary-600 font-semibold text-white ring-primary-600' : 'bg-elevated ring-slate-200')}>
                  {m} min
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="label">Side (optional)</span>
              <Segmented label="Side" value={side} onChange={(s) => setSide(s)} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'both', label: 'Both' }]} />
            </div>
          </section>

          <section className="card flex flex-col gap-2 p-4">
            <p className="text-[15px] font-semibold">Calories are not estimated from time</p>
            <p className="hint">How much milk a baby takes at the breast cannot be worked out from minutes, so a nursing session is recorded as a feed with unknown calories. It shows on the timeline and is marked as unknown in the day's total.</p>
            {showVolume ? (
              <Field label="Measured volume in ml (optional)" hint="Only if it was really measured, for example by weighing your baby before and after the feed.">
                <input className="input num" inputMode="decimal" value={volumeText} onChange={(e) => setVolumeText(e.target.value)} placeholder="60" />
              </Field>
            ) : (
              <button type="button" className="btn-ghost self-start text-sm" onClick={() => setShowVolume(true)}>
                <Plus className="h-4 w-4" aria-hidden /> I measured the volume
              </button>
            )}
            {volume !== undefined && volume > 0 && known && <p className="num text-sm font-semibold text-primary-700" aria-live="polite">{kcal(entry!.totalKcal)} kcal, estimated from the measured {num(volume)} ml</p>}
          </section>
        </>
      )}

      <div className="flex flex-col gap-4">
        <Field label={mode === 'nursing' ? 'Started' : 'Time'}>
          <input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label="Notes (optional)">
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add a note…" />
        </Field>
      </div>

      <ErrorText>{error}</ErrorText>
      <StickyActions>
        <button type="button" className="btn-primary flex-1" disabled={save.isPending} aria-busy={save.isPending} onClick={submit}>
          {save.isPending
            ? 'Saving…'
            : editId
              ? 'Save changes'
              : mode === 'nursing'
                ? 'Log nursing'
                : amount && known
                  ? `Log feeding · ${kcal(entry!.totalKcal)} kcal`
                  : 'Log feeding'}
        </button>
      </StickyActions>
    </div>
  );
}
