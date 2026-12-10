import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { consecutiveChanges, growthPoints, isFutureDated, periodChange, splitGrowth, type Growth as GrowthRow, type GrowthMeasure } from '@mbft/shared';
import { apiClient, getErrorMessage } from '@/api/client';
import { keys, useGrowth } from '@/api/hooks';
import { addDays, formatDate, localDate } from '@/lib/dates';
import { num, parseAmount } from '@/lib/format';
import { LineTrend } from '@/components/insightCharts';
import { Disclosure, EmptyState, ErrorText, Field, Segmented, Sheet, Skeleton } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';
import { Info, plural, shortDate } from './shared';

const dayNum = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 864e5;
const RANGES = [
  { value: 'all', label: 'All time' },
  { value: '90', label: '90 days' },
  { value: '30', label: '30 days' },
  { value: '7', label: '7 days' },
] as const;
type RangeValue = (typeof RANGES)[number]['value'];
const signed = (v: number, text: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
const rowText = (g: GrowthRow) => `${formatDate(g.date)}${g.weightKg ? ` · ${g.weightKg} kg` : ''}${g.lengthCm ? ` · ${g.lengthCm} cm` : ''}`;

export function Growth({ openAdd }: { openAdd: boolean }) {
  const qc = useQueryClient();
  const { data: growth, isLoading, isError, refetch } = useGrowth();
  const today = localDate();
  const [form, setForm] = useState<{ row?: GrowthRow } | null>(openAdd ? {} : null);
  useEffect(() => {
    if (openAdd) setForm({});
  }, [openAdd]);
  const [measure, setMeasure] = useState<GrowthMeasure>('weight');
  const [range, setRange] = useState<RangeValue>('all');
  const [picked, setPicked] = useState<string>();
  const [menu, setMenu] = useState<GrowthRow | null>(null);
  const [viewAll, setViewAll] = useState(false);

  const { eligible, future } = useMemo(() => splitGrowth(growth ?? [], today), [growth, today]);
  const weights = useMemo(() => growthPoints(eligible, 'weight'), [eligible]);
  const lengths = useMemo(() => growthPoints(eligible, 'length'), [eligible]);

  if (isLoading)
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-44 rounded-2xl" />
      </div>
    );
  if (isError || !growth)
    return (
      <EmptyState title="Growth could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>
        Check the connection to your server.
      </EmptyState>
    );

  const lastW = weights[weights.length - 1];
  const lastL = lengths[lengths.length - 1];
  const unit = measure === 'weight' ? 'kg' : 'cm';
  const allPoints = measure === 'weight' ? weights : lengths;
  const since = range === 'all' ? undefined : addDays(today, -(Number(range) - 1));
  const points = since ? allPoints.filter((p) => p.date >= since) : allPoints;
  const change = periodChange(points);
  const intervals = consecutiveChanges(points);
  const sel = points.find((p) => p._id === picked) ?? points[points.length - 1];
  const selIdx = sel ? points.indexOf(sel) : -1;
  const sameDayOnly = points.length > 1 && !change;
  const changeText = (c: { change: number }) => (measure === 'weight' ? signed(c.change, `${Math.abs(Math.round(c.change * 1000))} g`) : signed(c.change, `${num(Math.abs(c.change), 1)} cm`));
  const rateText = (c: { perDay: number }) => (measure === 'weight' ? signed(c.perDay, `${num(Math.abs(c.perDay * 1000), 1)} g/day`) : signed(c.perDay, `${num(Math.abs(c.perDay * 7), 2)} cm/week`));
  const newestFirst = [...growth].sort((a, b) => b.date.localeCompare(a.date));

  const remove = async (g: GrowthRow) => {
    setMenu(null);
    if (!(await confirmDialog({ title: 'Delete this measurement?', body: `${rowText(g)}. This cannot be undone.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await apiClient.delete(`/growth/${g._id}`);
      qc.invalidateQueries({ queryKey: keys.growth });
      toast('Measurement deleted');
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  const Row = ({ g }: { g: GrowthRow }) => {
    const late = isFutureDated(g, today);
    return (
      <li className="flex min-h-[56px] items-center gap-2 py-1 pl-4 pr-1.5" data-growth-row={g._id}>
        <div className="min-w-0 flex-1">
          <p className="num text-[15px] font-semibold">
            {formatDate(g.date)}
            {late && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-mom-100 px-2 py-0.5 text-xs font-semibold text-mom-700"><AlertTriangle className="h-3 w-3" aria-hidden /> Needs review</span>}
          </p>
          <p className="num text-[13px] text-slate-600">
            {g.lengthCm ? `${g.lengthCm} cm` : 'Length not recorded'}
            {g.weightKg ? '' : ' · weight not recorded'}
            {late ? ' · future date, left out of statistics' : ''}
          </p>
        </div>
        {g.weightKg && <p className="num shrink-0 text-[15px] font-semibold">{g.weightKg} kg</p>}
        <button type="button" aria-label={`Actions for the measurement from ${formatDate(g.date)}`} aria-haspopup="dialog" className="icon-btn" onClick={() => setMenu(g)}>
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </li>
    );
  };

  return (
    <>
      <section className="card p-4" aria-label="Latest measurements">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title">Latest measurements</h2>
          <button type="button" className="-my-2 inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary-700" aria-label="Add measurement" onClick={() => setForm({})}>
            <Plus className="h-4 w-4" aria-hidden /> Add
          </button>
        </div>
        <dl className="mt-1 grid grid-cols-2 gap-x-4">
          <div className="min-w-0">
            <dt className="text-[13px] text-slate-600">Weight</dt>
            <dd className="num text-[28px] font-bold leading-tight text-primary-700">{lastW ? <>{lastW.value} <span className="text-base font-medium text-slate-600">kg</span></> : <span className="text-[17px] text-slate-900">Not recorded</span>}</dd>
            {lastW && <dd className="num text-[13px] text-slate-600">{formatDate(lastW.date)}</dd>}
          </div>
          <div className="min-w-0">
            <dt className="text-[13px] text-slate-600">Length</dt>
            <dd className="num text-[28px] font-bold leading-tight">{lastL ? <>{lastL.value} <span className="text-base font-medium text-slate-600">cm</span></> : <span className="text-[17px]">Not recorded</span>}</dd>
            {lastL && <dd className="num text-[13px] text-slate-600">{formatDate(lastL.date)}</dd>}
          </div>
        </dl>
        <p className="mt-2 text-[13px] text-slate-600">
          {plural(eligible.length, 'eligible record')} as of {shortDate(today)}
          {lastW && lastL && lastW.date !== lastL.date ? '. Weight and length were measured on different dates.' : ''}
        </p>
      </section>

      {future.map((g) => (
        <div key={g._id} role="status" className="flex items-start gap-3 rounded-2xl bg-mom-50 p-3 ring-1 ring-mom-100" data-growth-review>
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-mom-700" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="num text-[15px] font-semibold text-mom-700">{rowText(g)} · Needs review</p>
            <p className="text-[13px] leading-snug text-slate-700">This date is after today ({shortDate(today)}), so the record is kept but left out of the latest values, the chart and every calculation until the date is corrected or arrives.</p>
          </div>
          <button type="button" className="min-h-[44px] shrink-0 rounded-lg px-2 text-sm font-semibold text-primary-700" onClick={() => setForm({ row: g })}>
            Review
          </button>
        </div>
      ))}

      {eligible.length > 0 && (
        <section className="card p-4" aria-label="Growth trend">
          <div className="flex items-center justify-between gap-2">
            <h2 className="section-title">Growth trend</h2>
            <select aria-label="Growth period" className="input num -my-1 h-11 min-h-0 w-auto rounded-full py-0 pl-4 pr-8 text-sm font-semibold" value={range} onChange={(e) => setRange(e.target.value as RangeValue)}>
              {RANGES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2 max-w-[15rem]">
            <Segmented label="Measure" value={measure} onChange={(m) => { setMeasure(m); setPicked(undefined); }} options={[{ value: 'weight', label: 'Weight' }, { value: 'length', label: 'Length' }]} />
          </div>

          {points.length === 0 ? (
            <p className="py-6 text-center text-[15px] text-slate-600" data-growth-empty>
              No {measure} recorded {since ? `from ${shortDate(since)} to ${shortDate(today)}` : 'yet'}.
              {since && allPoints.length > 0 ? ` The latest is from ${formatDate(allPoints[allPoints.length - 1].date)}, outside this period.` : ''}
            </p>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-x-4" data-growth-change>
                {change ? (
                  <>
                    <div>
                      <p className="num text-[22px] font-bold leading-tight">{changeText(change)}</p>
                      <p className="num text-[13px] text-slate-600">{plural(change.days, 'day')}, {shortDate(change.from)} to {shortDate(change.to)}</p>
                    </div>
                    <div>
                      <p className="num text-[22px] font-bold leading-tight">{rateText(change)}</p>
                      <p className="text-[13px] text-slate-600">average between those two measurements</p>
                    </div>
                  </>
                ) : (
                  <p className="col-span-2 text-[13px] leading-snug text-slate-600">
                    {sameDayOnly
                      ? `The ${measure} measurements in this period are all from the same date, so no change over time can be worked out.`
                      : `One ${measure} measurement in this period. A single measurement says nothing about direction or rate.`}
                  </p>
                )}
              </div>
              <LineTrend
                points={points.map((p) => ({ key: p._id, x: dayNum(p.date), value: p.value }))}
                joined={() => true}
                color="rgb(var(--c-milk))"
                zero={false}
                selected={sel?._id}
                onSelect={setPicked}
                format={(v) => v.toFixed(measure === 'weight' ? 2 : 1)}
                ticks={[shortDate(points[0].date), shortDate(points[points.length - 1].date)]}
                label={`${measure === 'weight' ? 'Weight in kilograms' : 'Length in centimetres'}: ${plural(points.length, 'measurement')}${points.length > 1 ? ` from ${formatDate(points[0].date)} to ${formatDate(points[points.length - 1].date)}` : ''}, placed by date. Straight lines join measurements and are not measurements themselves. Use the previous and next buttons or the list for the values.`}
              />
              <div className="flex items-center gap-1" data-growth-detail>
                <button type="button" aria-label="Previous measurement in the chart" className="icon-btn -ml-2 disabled:text-slate-300" disabled={selIdx <= 0} onClick={() => setPicked(points[selIdx - 1]._id)}>
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <p className="num min-w-0 flex-1 text-[13px] font-semibold" aria-live="polite">
                  {sel && `${formatDate(sel.date)}: ${sel.value} ${unit}`}
                </p>
                <button type="button" aria-label="Next measurement in the chart" className="icon-btn -mr-2 disabled:text-slate-300" disabled={selIdx < 0 || selIdx >= points.length - 1} onClick={() => setPicked(points[selIdx + 1]._id)}>
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600">
                <span>Measurements vary</span>
                <Info label="About variability in measurements">
                  Scales, clothing, a full or empty tummy and the time of day all move a weight, and length is hard to measure on a wriggling baby. Changes over a few days are mostly noise. These figures describe the gap between two of your own measurements on the dates shown, not growth at the edges of the chosen period, and they are not a clinical growth rate.
                </Info>
              </div>
              {intervals.length > 0 && (
                <Disclosure summary={`Intervals between measurements (${intervals.length})`}>
                  <ul className="flex flex-col divide-y divide-slate-100 text-[13px]">
                    {[...intervals].reverse().map((c) => (
                      <li key={c.from + c.to} className="num flex justify-between gap-3 py-2">
                        <span className="text-slate-700">{shortDate(c.from)} to {shortDate(c.to)}, {plural(c.days, 'day')}</span>
                        <span className="shrink-0 font-semibold">{changeText(c)} · {rateText(c)}</span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2" aria-label="Recent measurements">
        <div className="flex items-center justify-between">
          <h2 className="section-title">Recent measurements</h2>
          {newestFirst.length > 5 && (
            <button type="button" className="-my-2 min-h-[44px] rounded-lg px-2 text-sm font-semibold text-primary-700" onClick={() => setViewAll(true)}>
              View all ({newestFirst.length})
            </button>
          )}
        </div>
        {newestFirst.length === 0 ? (
          <EmptyState title="No measurements yet" actions={<button type="button" className="btn-primary" onClick={() => setForm({})}>Add measurement</button>}>
            Add a weight, a length, or both. Each one is saved as soon as you add it.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-slate-100">
            {newestFirst.slice(0, 5).map((g) => (
              <Row key={g._id} g={g} />
            ))}
          </ul>
        )}
      </section>

      <p className="hint">WHO reference curves and percentiles are not shown. They will only be added once the official tables and calculation can be verified. Your clinician can plot these measurements on the right chart for your baby.</p>

      <Sheet open={viewAll} onClose={() => setViewAll(false)} title="All measurements" subtitle={`${plural(newestFirst.length, 'record')}, newest first`}>
        <ul className="-mx-4 divide-y divide-slate-100 pb-2">
          {newestFirst.map((g) => (
            <Row key={g._id} g={g} />
          ))}
        </ul>
      </Sheet>

      <Sheet open={!!menu} onClose={() => setMenu(null)} title="Measurement actions" subtitle={menu ? rowText(menu) : undefined}>
        {menu && (
          <div className="flex flex-col pb-2">
            <button type="button" className="flex min-h-[52px] items-center gap-3 text-left text-[15px] font-semibold text-primary-700" onClick={() => { setForm({ row: menu }); setMenu(null); setViewAll(false); }}>
              <Pencil className="h-5 w-5" aria-hidden /> Edit measurement
            </button>
            <button type="button" className="flex min-h-[52px] items-center gap-3 border-t border-slate-200 text-left text-[15px] font-semibold text-red-700" onClick={() => remove(menu)}>
              <Trash2 className="h-5 w-5" aria-hidden /> Delete measurement
            </button>
            <p className="hint mt-1">Deleting asks for confirmation first.</p>
          </div>
        )}
      </Sheet>

      <MeasurementSheet state={form} onClose={() => setForm(null)} today={today} />
    </>
  );
}

function MeasurementSheet({ state, onClose, today }: { state: { row?: GrowthRow } | null; onClose: () => void; today: string }) {
  const qc = useQueryClient();
  const row = state?.row;
  const [date, setDate] = useState(today);
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!state) return;
    setDate(row?.date.slice(0, 10) ?? today);
    setWeight(row?.weightKg !== undefined ? String(row.weightKg) : '');
    setLength(row?.lengthCm !== undefined ? String(row.lengthCm) : '');
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const future = !!date && date > today;

  const save = async () => {
    if (busy) return;
    const w = weight.trim() ? parseAmount(weight) : undefined;
    const l = length.trim() ? parseAmount(length) : undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Choose the date of the measurement.');
    if (future) return setError(`A measurement cannot be dated after today (${formatDate(today)}). Choose the day it was taken.`);
    if (weight.trim() && !(w !== undefined && w > 0 && w <= 50)) return setError('Enter the weight in kilograms, for example 6.9.');
    if (length.trim() && !(l !== undefined && l > 0 && l <= 150)) return setError('Enter the length in centimetres, for example 68.');
    if (w === undefined && l === undefined) return setError('Enter a weight, a length, or both.');
    setBusy(true);
    setError(undefined);
    try {
      const body = { date, weightKg: w, lengthCm: l, ...(row?.notes ? { notes: row.notes } : {}), tzOffset: new Date().getTimezoneOffset() };
      if (row) await apiClient.put(`/growth/${row._id}`, body);
      else await apiClient.post('/growth', body);
      qc.invalidateQueries({ queryKey: keys.growth });
      toast(row ? 'Measurement updated' : 'Measurement added');
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!state} onClose={onClose} title={row ? 'Edit measurement' : 'Add a measurement'} subtitle={row ? 'The record is corrected in place' : undefined}>
      <div className="flex flex-col gap-4">
        <Field label="Date measured" error={future ? `This is after today (${formatDate(today)}). Choose the day it was taken.` : undefined}>
          <input type="date" className="input" max={today} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={future || undefined} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weight (kg)">
            <input data-autofocus className="input num" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="6.9" />
          </Field>
          <Field label="Length (cm, optional)">
            <input className="input num" inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} placeholder="68" />
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <button type="button" className="btn-primary" disabled={busy} aria-busy={busy} onClick={save}>
          {busy ? 'Saving…' : row ? 'Save changes' : 'Save measurement'}
        </button>
      </div>
    </Sheet>
  );
}
