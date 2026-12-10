import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, FileText, LineChart, Plus, Trash2 } from 'lucide-react';
import { REACTION_LABELS, REACTION_TYPES, SEVERITY_LABELS, rangeStats, weightChanges, type RangeDay, type Reaction, type ReactionType } from '@mbft/shared';
import { apiClient, getErrorMessage } from '@/api/client';
import { keys, useGrowth, useRange, useReactions, useSettings } from '@/api/hooks';
import { addDays, dayRange, formatDate, formatTime, localDate } from '@/lib/dates';
import { setSelectedDate } from '@/lib/appState';
import { kcal, num, parseAmount } from '@/lib/format';
import { DailyKcalChart, INTAKE, WeightChart } from '@/components/charts';
import { ExposureTimeline } from '@/components/ExposureTimeline';
import { KindIcon } from '@/components/feed';
import { Disclosure, EmptyState, ErrorText, Field, PageHeader, Segmented, Sheet, Skeleton, Tabs } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

type Tab = 'nutrition' | 'reactions' | 'growth';
const RANGES = [7, 30, 90] as const;

const rangeLabel = (days: number) => {
  const end = localDate();
  const start = addDays(end, -(days - 1));
  return `${formatDate(start, { month: 'short', day: 'numeric' })} to ${formatDate(end, { month: 'short', day: 'numeric' })}`;
};

export function InsightsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['nutrition', 'reactions', 'growth'].includes(params.get('tab') ?? '') ? params.get('tab') : 'nutrition') as Tab;
  const [days, setDays] = useState<number>(Number(params.get('days')) || 7);
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Insights" subtitle={tab === 'growth' ? 'Weight and length over time' : `${rangeLabel(days)} · what was logged`} />
      <Tabs
        label="Section"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'nutrition', label: 'Nutrition' },
          { value: 'reactions', label: 'Reactions' },
          { value: 'growth', label: 'Growth' },
        ]}
      />
      {tab !== 'growth' && (
        <Segmented label="Period" value={days} onChange={setDays} options={RANGES.map((d) => ({ value: d, label: `${d} days` }))} />
      )}
      {tab === 'nutrition' && <Nutrition days={days} onTab={setTab} />}
      {tab === 'reactions' && <Reactions days={days} />}
      {tab === 'growth' && <Growth openAdd={params.get('add') === '1'} />}
    </div>
  );
}

function Stat({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div className="card min-w-0 p-3.5">
      <p className="eyebrow">{label}</p>
      <p className="num text-2xl font-bold leading-tight">
        {value} {unit && <span className="text-sm font-medium text-slate-600">{unit}</span>}
      </p>
      {note && <p className="text-[13px] leading-snug text-slate-600">{note}</p>}
    </div>
  );
}

function Nutrition({ days, onTab }: { days: number; onTab: (t: Tab) => void }) {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useRange(days);
  const stats = useMemo(() => (data ? rangeStats(data.days) : undefined), [data]);

  if (isLoading) return <div className="flex flex-col gap-3"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-32 rounded-2xl" /></div>;
  if (isError || !data || !stats)
    return <EmptyState title="Insights could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>;

  const target = data.showTarget ? data.target : undefined;
  const total = stats.by.breast_milk + stats.by.formula + stats.by.solid;
  const denominator = `Mean of the ${stats.loggedDays} day${stats.loggedDays === 1 ? '' : 's'} with logs, out of ${stats.days}`;

  if (stats.loggedDays === 0)
    return (
      <>
        <EmptyState title={`Nothing logged in the last ${days} days`}>Days without logs are shown as gaps, never as zero intake. Log a feed or a meal and it will appear here.</EmptyState>
        <Explore onTab={onTab} />
      </>
    );

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="Avg. logged intake"
          value={kcal(stats.avgKcal)}
          unit="kcal / day"
          note={target && stats.avgKcal !== undefined ? `${Math.round((stats.avgKcal / target) * 100)}% of your set target` : undefined}
        />
        <Stat label="Avg. solids" value={kcal(stats.avgSolidKcal)} unit="kcal / day" note={stats.avgKcalPerSolidMeal !== undefined ? `${kcal(stats.avgKcalPerSolidMeal)} kcal per solid meal` : 'No solid meals logged'} />
      </div>
      <p className="hint -mt-2">
        {denominator}. {stats.missingDays > 0 ? `${stats.missingDays} day${stats.missingDays === 1 ? ' has' : 's have'} no logs and ${stats.missingDays === 1 ? 'is' : 'are'} left out, not counted as zero.` : ''}{' '}
        {stats.partialDays > 0 ? `${stats.partialDays} logged day${stats.partialDays === 1 ? ' is' : 's are'} incomplete, so the true average is higher.` : ''}
      </p>

      <section className="card p-4">
        <h2 className="section-title">Daily logged calories</h2>
        <DailyKcalChart days={data.days} target={target} onPick={(d) => { setSelectedDate(d); navigate('/'); }} />
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-600">
          <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-3 rounded-sm bg-milk" /> Logged</li>
          <li className="flex items-center gap-1.5">
            <svg aria-hidden width="12" height="12"><rect width="12" height="12" rx="2" fill="url(#hatch)" /></svg> Incomplete (known part only)
          </li>
          <li className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-3 rounded bg-slate-400" /> Nothing logged</li>
        </ul>
        <Disclosure summary="Show the numbers as a table">
          <DayTable days={data.days} />
        </Disclosure>
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <h2 className="section-title">Where the logged calories came from</h2>
        {INTAKE.map((s) => {
          const share = total > 0 ? stats.by[s.key] / total : 0;
          return (
            <div key={s.key}>
              <div className="flex items-baseline justify-between text-sm">
                <span>{s.label}</span>
                <span className="num font-semibold">{Math.round(share * 100)}% <span className="font-normal text-slate-600">· {kcal(stats.by[s.key])} kcal</span></span>
              </div>
              <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className={`h-full rounded-full ${s.cls}`} style={{ width: `${share * 100}%` }} />
              </div>
            </div>
          );
        })}
        {stats.nursingSessions > 0 && <p className="hint">Nursing at the breast is not in these shares: {stats.nursingSessions} session{stats.nursingSessions === 1 ? ' was' : 's were'} logged without a measured volume.</p>}
        {stats.estimatedDays > 0 && <p className="hint">Breast milk and starter-food values are typical estimates, not measurements of your own milk or products.</p>}
      </section>

      <DaySummaryCard days={data.days} />

      <section className="card p-4">
        <h2 className="section-title">Feeding</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
          <Metric label="Expressed milk" value={stats.avgMilkMl ? `${Math.round(stats.avgMilkMl)} ml` : 'None logged'} note="per logged day" />
          <Metric label="Prepared formula" value={stats.avgFormulaMl ? `${Math.round(stats.avgFormulaMl)} ml` : 'None logged'} note="per logged day" />
          <Metric label="Feeds and meals" value={stats.avgFeeds !== undefined ? num(stats.avgFeeds) : '–'} note="per logged day" />
          <Metric label="Nursing sessions" value={String(stats.nursingSessions)} note="intake not measured" />
          <Metric label="Days with logs" value={`${stats.loggedDays} of ${stats.days}`} note={`${stats.completeDays} complete, ${stats.partialDays} incomplete`} />
          <Metric label="Unknown items" value={String(stats.unknownItems)} note="calories not known" />
        </dl>
      </section>

      <Explore onTab={onTab} />
    </>
  );
}

/** One day's recorded feeding at a glance. Counts and measured amounts only: nothing is worked out for nursing. */
function DaySummaryCard({ days }: { days: RangeDay[] }) {
  const lastLogged = [...days].reverse().find((d) => d.status !== 'none' || d.reactions > 0) ?? days[days.length - 1];
  const [date, setDate] = useState(lastLogged?.date);
  const at = Math.max(0, days.findIndex((d) => d.date === date));
  const d = days[at] ?? lastLogged;
  if (!d) return null;
  const nothing = d.status === 'none';
  return (
    <section className="card p-4" aria-label="Daily summary">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="section-title">Daily summary</h2>
          <p className="text-[13px] text-slate-600">{formatDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
        </div>
        <div className="flex shrink-0 items-center">
          <button type="button" aria-label="Previous day" className="icon-btn disabled:text-slate-300" disabled={at <= 0} onClick={() => setDate(days[at - 1].date)}>
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button type="button" aria-label="Next day" className="icon-btn disabled:text-slate-300" disabled={at >= days.length - 1} onClick={() => setDate(days[at + 1].date)}>
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
        <Metric label="Expressed milk" value={d.milkMl > 0 ? `${Math.round(d.milkMl)} ml` : 'None logged'} note={d.milkMl > 0 ? 'recorded as drunk' : undefined} />
        <Metric label="Prepared formula" value={d.formulaMl > 0 ? `${Math.round(d.formulaMl)} ml` : 'None logged'} note={d.formulaMl > 0 ? 'bottles and bowls together' : undefined} />
        <Metric label="Bottles" value={nothing ? 'None logged' : String(d.bottles)} />
        <Metric label="Solid meals" value={d.solidMeals > 0 ? `${d.solidMeals} meal${d.solidMeals === 1 ? '' : 's'}` : 'None logged'} note={d.solidMeals > 0 ? `${d.estimated ? 'about ' : ''}${kcal(d.solidKcal)} kcal from solids${d.status === 'partial' ? ', some unknown' : ''}` : undefined} />
        <Metric label="Direct nursing" value={d.nursingSessions > 0 ? (d.nursingMinutes > 0 ? `${num(d.nursingMinutes)} min` : `${d.nursingSessions} session${d.nursingSessions === 1 ? '' : 's'}`) : 'None logged'} note={d.nursingSessions > 0 ? `${d.nursingSessions} session${d.nursingSessions === 1 ? '' : 's'}, intake not measured` : undefined} />
        <Metric label="Reactions" value={d.reactions > 0 ? `${d.reactions} logged` : 'None logged'} note={d.reactions > 0 ? undefined : 'not proof there were none'} />
      </dl>
      <p className="hint mt-3">
        {nothing ? 'Nothing was logged on this day. That is a gap in the record, not a day without feeds.' : 'Recorded amounts only. Estimated values, unknown calories and nursing at the breast stay separate, and nothing is filled in for them.'}
      </p>
    </section>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-slate-600">{label}</dt>
      <dd className="num text-[17px] font-bold leading-tight">{value}</dd>
      {note && <dd className="text-[13px] text-slate-600">{note}</dd>}
    </div>
  );
}

function DayTable({ days }: { days: RangeDay[] }) {
  return (
    <div className="-mx-1 overflow-x-auto pb-1">
      <table className="num w-full min-w-[20rem] text-left text-[13px]">
        <caption className="sr-only">Logged calories per day. Blank days had nothing logged.</caption>
        <thead className="text-slate-600">
          <tr>
            <th scope="col" className="px-1 py-1.5 font-medium">Day</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">kcal</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Milk</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Solids</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Formula</th>
            <th scope="col" className="px-1 py-1.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {[...days].reverse().map((d) => (
            <tr key={d.date} className="border-t border-slate-100">
              <th scope="row" className="whitespace-nowrap px-1 py-1.5 font-medium">{formatDate(d.date, { month: 'short', day: 'numeric' })}</th>
              {d.status === 'none' ? (
                <td colSpan={4} className="px-1 py-1.5 text-right text-slate-600">–</td>
              ) : (
                <>
                  <td className="px-1 py-1.5 text-right font-semibold">{kcal(d.kcal)}</td>
                  <td className="px-1 py-1.5 text-right">{kcal(d.by.breast_milk)}</td>
                  <td className="px-1 py-1.5 text-right">{kcal(d.by.solid)}</td>
                  <td className="px-1 py-1.5 text-right">{kcal(d.by.formula)}</td>
                </>
              )}
              <td className="whitespace-nowrap px-1 py-1.5 text-slate-600">{d.status === 'none' ? 'Nothing logged' : d.status === 'partial' ? `Incomplete, ${d.unknownItems} unknown` : 'Complete'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Explore({ onTab }: { onTab: (t: Tab) => void }) {
  const rows = [
    { icon: <LineChart className="h-5 w-5 text-milk" aria-hidden />, title: 'Growth', sub: 'Weight and length history', onClick: () => onTab('growth') },
    { icon: <AlertTriangle className="h-5 w-5 text-rx" aria-hidden />, title: 'Reaction history', sub: 'Symptoms and the foods logged before them', onClick: () => onTab('reactions') },
  ];
  return (
    <section className="flex flex-col gap-2">
      <h2 className="section-title">Explore and share</h2>
      <div className="card divide-y divide-slate-100 overflow-hidden">
        {rows.map((r) => (
          <button key={r.title} type="button" onClick={r.onClick} className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-100">
            <span className="tile">{r.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">{r.title}</span>
              <span className="block text-[13px] text-slate-600">{r.sub}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
          </button>
        ))}
        <Link to="/insights/report" className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2 hover:bg-slate-100">
          <span className="tile"><FileText className="h-5 w-5 text-milk" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Visit summary</span>
            <span className="block text-[13px] text-slate-600">Preview and download for a pediatrician or dietitian</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

function Reactions({ days }: { days: number }) {
  const navigate = useNavigate();
  const range = useMemo(() => ({ from: dayRange(addDays(localDate(), -(days - 1))).from, to: dayRange(localDate()).to }), [days]);
  const { data, isLoading, isError, refetch } = useReactions(range.from, range.to);
  const [symptom, setSymptom] = useState<ReactionType | 'all'>('all');
  const [minSeverity, setMinSeverity] = useState(1);
  const [open, setOpen] = useState<string>();

  if (isLoading) return <div className="flex flex-col gap-2"><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-20 rounded-2xl" /></div>;
  if (isError || !data)
    return <EmptyState title="Reactions could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>;

  const shown = data.filter((r) => (symptom === 'all' || r.types.includes(symptom)) && r.severity >= minSeverity);
  const label = (r: Reaction) => r.types.map((t) => (t === 'other' && r.otherText ? r.otherText : REACTION_LABELS[t])).join(', ');

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Symptom">
          <select className="input px-3" value={symptom} onChange={(e) => setSymptom(e.target.value as ReactionType | 'all')}>
            <option value="all">All symptoms</option>
            {REACTION_TYPES.map((t) => (
              <option key={t} value={t}>{REACTION_LABELS[t]}</option>
            ))}
          </select>
        </Field>
        <Field label="Severity">
          <select className="input px-3" value={minSeverity} onChange={(e) => setMinSeverity(Number(e.target.value))}>
            <option value={1}>Any severity</option>
            {[2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n === 5 ? '5 only' : `${n} and above`} ({SEVERITY_LABELS[n]})</option>
            ))}
          </select>
        </Field>
      </div>

      {data.length === 0 ? (
        <EmptyState icon={<AlertTriangle className="h-5 w-5" aria-hidden />} title={`No reactions logged in the last ${days} days`}>
          When you log one, it is listed here with the foods recorded before it.
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState title="No reactions match these filters" actions={<button type="button" className="btn-secondary" onClick={() => { setSymptom('all'); setMinSeverity(1); }}>Clear filters</button>}>
          {data.length} reaction{data.length === 1 ? ' is' : 's are'} hidden by the filters.
        </EmptyState>
      ) : (
        <>
          <p className="hint -mb-1">{shown.length} of {data.length} reaction{data.length === 1 ? '' : 's'}. This is a record of what was logged, in time order. It does not show what caused a reaction.</p>
          <ul className="flex flex-col gap-2">
            {shown.map((r) => (
              <li key={r._id} className="card p-3">
                <div className="flex items-start gap-3">
                  <KindIcon kind="reaction" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[15px] font-semibold leading-snug">{label(r)}</p>
                    <p className="num text-[13px] text-slate-600">
                      {formatDate(r.time.slice(0, 10) === localDate(new Date(r.time)) ? r.time : localDate(new Date(r.time)), { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(r.time)}
                    </p>
                    <p className="text-[13px] font-medium text-rx">Severity {r.severity} of 5, {SEVERITY_LABELS[r.severity]?.toLowerCase()}{(r.episodes?.length ?? 0) > 1 ? ` · ${r.episodes!.length} episodes` : ''}</p>
                    {r.notes && <p className="break-words text-[13px] text-slate-600">{r.notes}</p>}
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4">
                  <button type="button" aria-expanded={open === r._id} className="min-h-[44px] text-sm font-semibold text-primary-700" onClick={() => setOpen(open === r._id ? undefined : r._id)}>
                    {open === r._id ? 'Hide foods logged before' : 'Foods logged before'}
                  </button>
                  <button type="button" className="min-h-[44px] min-w-[44px] text-sm font-semibold text-primary-700" onClick={() => navigate(`/log/reaction?id=${r._id}`)}>
                    Edit
                  </button>
                </div>
                {open === r._id && <div className="mt-1"><ExposureTimeline at={r.time} /></div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Growth({ openAdd }: { openAdd: boolean }) {
  const qc = useQueryClient();
  const { data: growth, isLoading, isError, refetch } = useGrowth();
  const { data: settings } = useSettings();
  const [adding, setAdding] = useState(openAdd);
  useEffect(() => setAdding(openAdd), [openAdd]);

  if (isLoading) return <div className="flex flex-col gap-3"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-44 rounded-2xl" /></div>;
  if (isError || !growth)
    return <EmptyState title="Growth could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>;

  const sorted = [...growth].sort((a, b) => a.date.localeCompare(b.date));
  const weights = sorted.filter((g) => g.weightKg);
  const last = weights[weights.length - 1];
  const changes = weightChanges(growth);
  const overall = weights.length > 2 ? weightChanges([weights[0], last])[0] : undefined;

  const remove = async (id: string, text: string) => {
    if (!(await confirmDialog({ title: 'Delete this measurement?', body: text, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await apiClient.delete(`/growth/${id}`);
      qc.invalidateQueries({ queryKey: keys.growth });
      toast('Measurement deleted');
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  return (
    <>
      <section className="card p-4">
        <p className="eyebrow">Latest weight</p>
        {last ? (
          <>
            <p className="num text-[32px] font-bold leading-tight">{last.weightKg} <span className="text-base font-medium text-slate-600">kg</span></p>
            <p className="text-[13px] text-slate-600">
              {formatDate(last.date)} · {weights.length === 1 ? 'One measurement' : `${weights.length} measurements`}
              {settings?.babyName ? ` · ${settings.babyName}` : ''}
            </p>
          </>
        ) : (
          <p className="text-[15px] font-semibold">No weight recorded yet</p>
        )}
      </section>

      {weights.length > 0 && (
        <section className="card p-4">
          <h2 className="section-title">Weight history</h2>
          <WeightChart points={weights.map((w) => ({ date: w.date, kg: w.weightKg as number }))} />
          {weights.length === 1 ? (
            <p className="hint">One measurement recorded. Add another to see change over time: a single weight says nothing about direction or rate.</p>
          ) : (
            <ul className="mt-1 flex flex-col divide-y divide-slate-100 text-sm">
              {overall && (
                <li className="num flex justify-between gap-3 py-2 font-semibold">
                  <span>Whole period, {overall.days} days</span>
                  <span>{overall.grams >= 0 ? '+' : '−'}{Math.abs(Math.round(overall.grams))} g · {num(overall.gramsPerDay)} g/day</span>
                </li>
              )}
              {[...changes].reverse().slice(0, 6).map((c) => (
                <li key={c.to + c.from} className="num flex justify-between gap-3 py-2">
                  <span className="text-slate-700">{formatDate(c.from, { month: 'short', day: 'numeric' })} to {formatDate(c.to, { month: 'short', day: 'numeric' })}, {c.days} day{c.days === 1 ? '' : 's'}</span>
                  <span className="shrink-0 font-semibold">{c.grams >= 0 ? '+' : '−'}{Math.abs(Math.round(c.grams))} g · {num(c.gramsPerDay)} g/day</span>
                </li>
              ))}
            </ul>
          )}
          {weights.length > 1 && <p className="hint mt-1">Average grams per day between the two dates on each line. Scales and time of day differ, so short gaps are noisy.</p>}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="section-title">Measurements</h2>
        {sorted.length === 0 ? (
          <EmptyState title="No measurements yet">Add a weight, a length, or both. Each one is saved as soon as you add it.</EmptyState>
        ) : (
          <ul className="card divide-y divide-slate-100">
            {[...sorted].reverse().map((g) => {
              const text = `${formatDate(g.date)}${g.weightKg ? ` · ${g.weightKg} kg` : ''}${g.lengthCm ? ` · ${g.lengthCm} cm` : ''}`;
              return (
                <li key={g._id} className="flex min-h-[56px] items-center gap-2 py-1 pl-4 pr-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{formatDate(g.date)}</p>
                    <p className="text-[13px] text-slate-600">{g.lengthCm ? `Length ${g.lengthCm} cm` : 'Length not recorded'}{g.weightKg ? '' : ' · weight not recorded'}</p>
                  </div>
                  {g.weightKg && <p className="num shrink-0 text-[15px] font-semibold">{g.weightKg} kg</p>}
                  <button type="button" aria-label={`Delete measurement from ${formatDate(g.date)}`} className="icon-btn hover:bg-red-50 hover:text-red-700" onClick={() => remove(g._id, text)}>
                    <Trash2 className="h-[18px] w-[18px]" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="hint">Percentiles and WHO curves are not shown: this app lists your own measurements only. Your clinician can plot them on the right chart for your baby.</p>

      <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
        <Plus className="h-5 w-5" aria-hidden /> Add measurement
      </button>
      <AddMeasurement open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function AddMeasurement({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(localDate());
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDate(localDate());
      setWeight('');
      setLength('');
      setError(undefined);
    }
  }, [open]);

  const add = async () => {
    if (busy) return;
    const w = weight.trim() ? parseAmount(weight) : undefined;
    const l = length.trim() ? parseAmount(length) : undefined;
    if (weight.trim() && !(w !== undefined && w > 0 && w <= 50)) return setError('Enter the weight in kilograms, for example 6.9.');
    if (length.trim() && !(l !== undefined && l > 0 && l <= 150)) return setError('Enter the length in centimetres, for example 68.');
    if (w === undefined && l === undefined) return setError('Enter a weight, a length, or both.');
    setBusy(true);
    setError(undefined);
    try {
      await apiClient.post('/growth', { date, weightKg: w, lengthCm: l });
      qc.invalidateQueries({ queryKey: keys.growth });
      toast('Measurement added');
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Add a measurement">
      <div className="flex flex-col gap-4">
        <Field label="Date">
          <input type="date" className="input" max={localDate()} value={date} onChange={(e) => setDate(e.target.value)} />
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
        <button type="button" className="btn-primary" disabled={busy} aria-busy={busy} onClick={add}>
          {busy ? 'Saving…' : 'Save measurement'}
        </button>
      </div>
    </Sheet>
  );
}
