import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { rangeStats, trendValue, weeklyBuckets, type FoodCategory, type RangeDay, type RangeStats, type TrendMetric } from '@mbft/shared';
import { setSelectedDate } from '@/lib/appState';
import { formatDate } from '@/lib/dates';
import { kcal, num } from '@/lib/format';
import { INTAKE } from '@/components/charts';
import { Donut, LineTrend, StackedKcalChart, type Bar } from '@/components/insightCharts';
import { Disclosure, EmptyState, Segmented } from '@/components/ui';
import { Info, Metric, plural, shortDate, spanText } from './shared';

const dayNum = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 864e5;
const WEEKLY_FROM = 46;

/** What a day's numbers stand for, in words: known, known subtotal, estimates, nursing not measured. */
export function dayStatusText(d: Pick<RangeDay, 'status' | 'unknownItems' | 'estimated' | 'nursingSessions'>): string {
  if (d.status === 'none') return 'Nothing logged';
  const parts = [d.status === 'partial' ? `Known subtotal, ${plural(d.unknownItems, 'item')} without calories` : 'Calories known for all logged items'];
  if (d.estimated) parts.push('includes typical estimates');
  if (d.nursingSessions > 0) parts.push('nursing intake not measured');
  return parts.join(' · ');
}

const METRICS: Record<TrendMetric, { label: string; unit: string; color: string; places: number; note: string }> = {
  kcal: { label: 'Total logged kcal', unit: 'kcal', color: 'rgb(var(--c-primary-600))', places: 0, note: 'Known logged calories per day. A day with unknown items shows its known subtotal.' },
  solidKcal: { label: 'Solids kcal per day', unit: 'kcal', color: 'rgb(var(--c-solid))', places: 0, note: 'Known calories from solid ingredients per day. Milk or formula mixed into a bowl is not counted as solids.' },
  kcalPerSolidMeal: { label: 'Avg. kcal per solid meal', unit: 'kcal', color: 'rgb(var(--c-solid))', places: 0, note: 'Solid calories divided by solid meals, using only meals where every item has known calories. Bottles and nursing are not meals here.' },
  solidMeals: { label: 'Solid meals per day', unit: 'meals', color: 'rgb(var(--c-solid))', places: 0, note: 'How many solid meals were logged each day.' },
  milkMl: { label: 'Expressed milk per day', unit: 'ml', color: 'rgb(var(--c-milk))', places: 0, note: 'Measured expressed milk recorded as drunk, bottles and bowls together. Nursing at the breast adds nothing here.' },
  formulaMl: { label: 'Prepared formula per day', unit: 'ml', color: 'rgb(var(--c-formula))', places: 0, note: 'Prepared formula recorded as drunk or eaten, bottles and bowls together. Dry powder is not a volume.' },
  nursingMinutes: { label: 'Direct nursing time', unit: 'min', color: 'rgb(var(--c-milk))', places: 0, note: 'Minutes recorded for nursing at the breast. Time is not turned into volume or calories.' },
};
const CATEGORY_TREND: Record<FoodCategory, TrendMetric> = { breast_milk: 'milkMl', solid: 'solidKcal', formula: 'formulaMl' };

export function Nutrition({
  days,
  allDays,
  today,
  target,
  includeToday,
  canExcludeToday,
}: {
  /** The days every average, chart, table and share on this tab covers. */
  days: RangeDay[];
  /** The same period through today, for the day-by-day view. */
  allDays: RangeDay[];
  today: string;
  /** The family's own configured target, when they chose to show it. */
  target?: number;
  includeToday: boolean;
  canExcludeToday: boolean;
}) {
  const navigate = useNavigate();
  const stats = useMemo(() => rangeStats(days), [days]);
  const weekly = days.length >= WEEKLY_FROM;
  const [showTarget, setShowTarget] = useState(false);
  const [metric, setMetric] = useState<TrendMetric>('kcalPerSolidMeal');
  const trendRef = useRef<HTMLElement>(null);

  const bars: Bar[] = useMemo(() => {
    if (weekly) return weeklyBuckets(days).map((w, i, a) => ({ key: w.from, tick: (a.length - 1 - i) % 4 === 0 ? shortDate(w.from) : undefined, status: w.status, estimated: w.estimated, kcal: w.kcal, by: w.by }));
    const every = days.length <= 8 ? 1 : days.length <= 16 ? 2 : days.length <= 31 ? 5 : 7;
    return days.map((d, i) => ({ key: d.date, tick: (days.length - 1 - i) % every === 0 ? String(Number(d.date.slice(8))) : undefined, status: d.status, estimated: d.estimated, kcal: d.kcal, by: d.by }));
  }, [days, weekly]);
  const lastLogged = [...bars].reverse().find((b) => b.status !== 'none')?.key;
  const [picked, setPicked] = useState<string>();
  const selKey = bars.some((b) => b.key === picked) ? picked : lastLogged;
  const selIndex = bars.findIndex((b) => b.key === selKey);

  if (stats.loggedDays === 0)
    return (
      <EmptyState title="Nothing logged in this period">
        {stats.from && stats.to ? `${spanText(stats.from, stats.to)} has no logs. ` : ''}Days without logs are gaps, never zero intake.
        {!includeToday && canExcludeToday && allDays.some((d) => d.date === today && d.status !== 'none') ? ' Today has logs: turn on “Include today” to see them here.' : ''}
      </EmptyState>
    );

  const total = stats.by.breast_milk + stats.by.formula + stats.by.solid;
  const denom = `${stats.totalKcal ? `${num(stats.totalKcal, 0)} known logged kcal divided by ` : 'Mean of '}the ${plural(stats.loggedDays, 'day')} with logs, out of ${plural(stats.days, 'calendar day')} (${spanText(stats.from!, stats.to!)}).`;
  const scopeNote = !canExcludeToday ? '' : includeToday ? ' Today is included, and it may not be finished.' : ' Today is left out.';
  const partialNote = stats.partialDays > 0 ? ` ${plural(stats.partialDays, 'logged day')} ${stats.partialDays === 1 ? 'has' : 'have'} items without calories. Those days are included with their known subtotal, so this is an average of known calories and the true figure is higher.` : ' Every logged item in these days has known calories.';
  const selWeek = weekly ? weeklyBuckets(days).find((w) => w.from === selKey) : undefined;
  const selDay = weekly ? undefined : days.find((d) => d.date === selKey);
  const pickCategory = (k: FoodCategory) => {
    setMetric(CATEGORY_TREND[k]);
    trendRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="card flex min-w-0 flex-wrap items-start p-3.5">
          <p className="eyebrow min-w-0 flex-1">Avg. logged intake</p>
          <Info label="How the average logged intake is worked out">
            {denom}
            {scopeNote} {plural(stats.missingDays, 'day')} without logs {stats.missingDays === 1 ? 'is a gap' : 'are gaps'}, not counted as zero.
            {partialNote}
            {stats.estimatedDays > 0 ? ' Some values are typical estimates (for example breast milk), not measurements of your own milk.' : ''}
            {stats.nursingDays > 0 ? ` Nursing at the breast on ${plural(stats.nursingDays, 'day')} adds no calories, because its intake is not measured.` : ''}
          </Info>
          <p className="num basis-full text-2xl font-bold leading-tight text-primary-700">
            {kcal(stats.avgKcal)} <span className="text-sm font-medium text-slate-600">kcal</span>
          </p>
          <p className="basis-full text-[13px] leading-snug text-slate-600">
            per logged day ({stats.loggedDays}){stats.partialDays > 0 ? ' · known subtotal' : ''}
          </p>
        </div>
        <div className="card flex min-w-0 flex-wrap items-start p-3.5">
          <p className="eyebrow min-w-0 flex-1">Avg. solids</p>
          <Info label="How the solids averages are worked out">
            {num(stats.by.solid, 0)} known kcal from solid ingredients divided by the {plural(stats.loggedDays, 'day')} with logs. Milk or formula mixed into a bowl counts under its own source, not under solids.{' '}
            {stats.avgKcalPerSolidMeal !== undefined
              ? `Per meal: ${plural(stats.knownSolidMeals, 'solid meal')} with all calories known${stats.solidMeals > stats.knownSolidMeals ? `; ${plural(stats.solidMeals - stats.knownSolidMeals, 'meal')} with unknown items ${stats.solidMeals - stats.knownSolidMeals === 1 ? 'is' : 'are'} left out of the per-meal figure` : ''}. Bottles and nursing are not counted as meals.`
              : stats.solidMeals > 0
                ? 'No per-meal figure: every solid meal in this period has an item without calories.'
                : 'No solid meals were logged in this period.'}
          </Info>
          <p className="num basis-full text-2xl font-bold leading-tight text-solid">
            {kcal(stats.avgSolidKcal)} <span className="text-sm font-medium text-slate-600">kcal</span>
          </p>
          <p className="basis-full text-[13px] leading-snug text-slate-600">
            per logged day{stats.avgKcalPerSolidMeal !== undefined ? ` · ${kcal(stats.avgKcalPerSolidMeal)} kcal per meal (${stats.knownSolidMeals})` : stats.solidMeals > 0 ? ' · per meal not known' : ' · no solid meals'}
          </p>
        </div>
      </div>

      <section className="card p-4" aria-label="Daily logged calories">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title">{weekly ? 'Logged calories, weekly' : 'Daily logged calories'}</h2>
          {target !== undefined && target > 0 && (
            <button type="button" aria-pressed={showTarget} onClick={() => setShowTarget((v) => !v)} className="-my-2 min-h-[44px] rounded-lg px-2 text-[13px] font-semibold text-primary-700">
              {showTarget ? 'Target on' : 'Target off'}
            </button>
          )}
        </div>
        {weekly && <p className="hint">Each bar is one week: the mean per logged day of that week. Days without logs are not counted.</p>}
        <StackedKcalChart
          bars={bars}
          target={showTarget ? target : undefined}
          selected={selKey}
          onSelect={setPicked}
          label={`Logged calories ${weekly ? 'per week' : 'per day'} from ${spanText(stats.from!, stats.to!)}, stacked by breast milk, solids and formula. ${plural(stats.loggedDays, 'day')} of ${stats.days} have logs. Use the previous and next buttons below, or the table, for the numbers.`}
        />
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-slate-600" aria-label="Legend">
          {INTAKE.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className={`h-3 w-3 rounded-sm ${s.cls}`} /> {s.label}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="num font-bold text-slate-700">?</span> Known subtotal
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3 rounded bg-slate-400" /> No logs
          </li>
        </ul>

        <div className="mt-2 flex items-center gap-1 border-t border-slate-200 pt-1" data-day-detail>
          <button type="button" aria-label={weekly ? 'Previous week' : 'Previous day in the chart'} className="icon-btn -ml-2 disabled:text-slate-300" disabled={selIndex <= 0} onClick={() => setPicked(bars[selIndex - 1].key)}>
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 text-[13px] leading-snug" aria-live="polite">
            {selDay && (
              <>
                <p className="num font-semibold text-slate-900">
                  {formatDate(selDay.date, { weekday: 'short', month: 'short', day: 'numeric' })}: {selDay.status === 'none' ? 'no logs' : `${kcal(selDay.kcal)} kcal`}
                </p>
                {selDay.status !== 'none' && (
                  <p className="num text-slate-700">
                    Milk {kcal(selDay.by.breast_milk)} · Solids {kcal(selDay.by.solid)} · Formula {kcal(selDay.by.formula)}
                  </p>
                )}
                <p className="text-slate-600">{selDay.status === 'none' ? 'A gap in the record, not zero intake.' : dayStatusText(selDay)}</p>
              </>
            )}
            {selWeek && (
              <>
                <p className="num font-semibold text-slate-900">
                  {spanText(selWeek.from, selWeek.to)}: {selWeek.status === 'none' ? 'no logs' : `${kcal(selWeek.kcal)} kcal per logged day`}
                </p>
                <p className="text-slate-600">
                  {selWeek.loggedDays} of {selWeek.days} days logged{selWeek.partialDays > 0 ? ` · ${plural(selWeek.partialDays, 'day')} with a known subtotal` : ''}{selWeek.estimated ? ' · includes typical estimates' : ''}
                </p>
              </>
            )}
          </div>
          {selDay && (
            <button type="button" className="min-h-[44px] shrink-0 rounded-lg px-2 text-[13px] font-semibold text-primary-700" onClick={() => { setSelectedDate(selDay.date); navigate('/'); }}>
              Open day
            </button>
          )}
          <button type="button" aria-label={weekly ? 'Next week' : 'Next day in the chart'} className="icon-btn -mr-2 disabled:text-slate-300" disabled={selIndex < 0 || selIndex >= bars.length - 1} onClick={() => setPicked(bars[selIndex + 1].key)}>
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {showTarget && target !== undefined && <p className="hint">The dashed line is the target you set in Settings ({Math.round(target)} kcal). Bars show what was logged, so a bar under the line does not by itself mean too little was eaten.</p>}
        <Disclosure summary="Show the numbers as a table">
          <DayTable days={days} />
        </Disclosure>
      </section>

      <section className="card p-4" aria-label="Nutrition breakdown">
        <h2 className="section-title">Nutrition breakdown</h2>
        <div className="mt-2 flex items-center gap-4">
          <Donut by={stats.by} center={total > 0 ? num(total, 0) : '0'} sub="kcal logged" />
          <ul className="flex min-w-0 flex-1 flex-col">
            {INTAKE.map((s) => (
              <li key={s.key}>
                <button type="button" onClick={() => pickCategory(s.key)} className="flex min-h-[44px] w-full items-center gap-2 rounded-lg text-left hover:bg-slate-100" aria-label={`${s.label}: ${kcal(stats.by[s.key])} kcal${total > 0 ? `, ${Math.round((stats.by[s.key] / total) * 100)}% of known logged calories` : ''}. Show its trend`}>
                  <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${s.cls}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-slate-600">{s.label}</span>
                    <span className="num block text-[15px] font-semibold">
                      {kcal(stats.by[s.key])} kcal{total > 0 ? ` · ${Math.round((stats.by[s.key] / total) * 100)}%` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <p className="hint mt-1">
          {total > 0 ? 'Shares of the known logged calories' : 'No known calories logged in this period, so there are no shares'} for {spanText(stats.from!, stats.to!)}, by ingredient.
          {stats.estimatedDays > 0 ? ' Includes typical estimates.' : ''}
          {stats.partialDays > 0 ? ` ${plural(stats.unknownItems, 'item')} without calories ${stats.unknownItems === 1 ? 'is' : 'are'} not in it.` : ''}
          {stats.nursingSessions > 0 ? ` Nursing at the breast (${plural(stats.nursingSessions, 'session')}) is not in it: its intake is not measured.` : ''} Tap a source to see its trend.
        </p>
      </section>

      <FeedingSummary allDays={allDays} stats={stats} today={today} />

      <section ref={trendRef} className="card p-4" aria-label="Feeding trends">
        <h2 className="section-title">Feeding trends</h2>
        <Trend days={days} stats={stats} metric={metric} onMetric={setMetric} />
      </section>
    </>
  );
}

function FeedingSummary({ allDays, stats, today }: { allDays: RangeDay[]; stats: RangeStats; today: string }) {
  const [mode, setMode] = useState<'daily' | 'period'>('daily');
  const fallback = [...allDays].reverse().find((d) => d.status !== 'none' || d.reactions > 0) ?? allDays[allDays.length - 1];
  const [date, setDate] = useState<string>();
  // The chosen day is kept across period changes while it is still inside the period
  const at = allDays.findIndex((d) => d.date === (date ?? fallback?.date));
  const d = allDays[at >= 0 ? at : allDays.length - 1] ?? fallback;
  const idx = at >= 0 ? at : allDays.length - 1;
  if (!d) return null;
  const none = d.status === 'none';
  const ml = (v: number) => `${Math.round(v)} ml`;
  const split = (bottle: number, bowl: number) => (bowl > 0 && bottle > 0 ? `${ml(bottle)} in bottles, ${ml(bowl)} in bowls` : bowl > 0 ? 'mixed into bowls' : bottle > 0 ? 'in bottles' : undefined);
  const noLogs = 'No logs this day';
  const per = `per logged day (${stats.loggedDays})`;
  return (
    <section className="card p-4" aria-label="Feeding summary">
      <h2 className="section-title">Feeding summary</h2>
      <div className="mt-2">
        <Segmented label="Feeding summary view" value={mode} onChange={setMode} options={[{ value: 'daily', label: 'Daily' }, { value: 'period', label: 'Period average' }]} />
      </div>
      {mode === 'daily' ? (
        <>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-[15px] font-semibold" aria-live="polite">
              {formatDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}
              {d.date === today ? ' · today' : ''}
            </p>
            <div className="flex shrink-0 items-center">
              <button type="button" aria-label="Previous day" className="icon-btn disabled:text-slate-300" disabled={idx <= 0} onClick={() => setDate(allDays[idx - 1].date)}>
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" aria-label="Next day" className="icon-btn disabled:text-slate-300" disabled={idx >= allDays.length - 1} onClick={() => setDate(allDays[idx + 1].date)}>
                <ChevronRight className="h-6 w-6" />
              </button>
            </div>
          </div>
          <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-3">
            <Metric label="Expressed milk" value={none ? noLogs : d.milkMl > 0 ? ml(d.milkMl) : 'None logged'} note={split(d.bottleMilkMl ?? 0, d.bowlMilkMl ?? 0)} />
            <Metric label="Prepared formula" value={none ? noLogs : d.formulaMl > 0 ? ml(d.formulaMl) : 'None logged'} note={split(d.bottleFormulaMl ?? 0, d.bowlFormulaMl ?? 0)} />
            <Metric label="Solid meals" value={none ? noLogs : d.solidMeals > 0 ? plural(d.solidMeals, 'meal') : 'None logged'} note={d.solidMeals > 0 ? `${d.estimated ? 'about ' : ''}${kcal(d.solidKcal)} kcal from solids${d.solidMeals > (d.knownSolidMeals ?? 0) ? ', known part only' : ''}` : undefined} />
            <Metric label="Bottles" value={none ? noLogs : d.bottles > 0 ? `${d.bottles} logged` : 'None logged'} />
            <Metric label="Direct nursing" value={none ? noLogs : d.nursingSessions > 0 ? (d.nursingMinutes > 0 ? `${num(d.nursingMinutes)} min` : plural(d.nursingSessions, 'session')) : 'None logged'} note={d.nursingSessions > 0 ? `${plural(d.nursingSessions, 'session')}, intake not measured` : undefined} />
            <Metric label="Reactions" value={d.reactions > 0 ? `${d.reactions} logged` : 'None logged'} />
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600">
            <span>{none ? 'A gap in the record' : 'Recorded amounts only'} · this day only</span>
            <Info label="About the daily feeding summary">
              This card shows one day, which can differ from the period chosen at the top. “None logged” means nothing of that kind was recorded, not that none happened. “No logs this day” means the whole day is a gap. Nursing shows time and sessions only: no volume or calories are worked out from it. {dayStatusText(d)}.
            </Info>
            <Link to="/" onClick={() => setSelectedDate(d.date)} className="ml-auto inline-flex min-h-[44px] items-center font-semibold text-primary-700">
              Open day
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-[15px] font-semibold">{spanText(stats.from!, stats.to!)}</p>
          <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-3">
            <Metric label="Expressed milk" value={stats.milkMl > 0 ? ml(stats.avgMilkMl ?? 0) : 'None logged'} note={stats.milkMl > 0 ? per : undefined} />
            <Metric label="Prepared formula" value={stats.formulaMl > 0 ? ml(stats.avgFormulaMl ?? 0) : 'None logged'} note={stats.formulaMl > 0 ? per : undefined} />
            <Metric label="Solid meals" value={stats.solidMeals > 0 ? num(stats.avgSolidMeals ?? 0) : 'None logged'} note={stats.solidMeals > 0 ? per : undefined} />
            <Metric label="Bottles" value={stats.bottles > 0 ? num(stats.avgBottles ?? 0) : 'None logged'} note={stats.bottles > 0 ? per : undefined} />
            <Metric label="Direct nursing" value={stats.nursingSessions > 0 ? plural(stats.nursingSessions, 'session') : 'None logged'} note={stats.nursingSessions > 0 ? `${stats.nursingMinutes > 0 ? `${num(stats.nursingMinutes)} min in total, ` : ''}intake not measured` : undefined} />
            <Metric label="Reactions" value={stats.reactions > 0 ? `${stats.reactions} logged` : 'None logged'} note="in the whole period" />
            <Metric label="Feeds and meals" value={stats.avgFeeds !== undefined ? num(stats.avgFeeds) : 'No logs'} note={per} />
            <Metric label="Days with logs" value={`${stats.loggedDays} of ${stats.days}`} note={`${stats.completeDays} with known calories for all logged items`} />
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600">
            <span>Averages over logged days only</span>
            <Info label="About the period averages">
              Each average divides by the {plural(stats.loggedDays, 'day')} with logs, never by all {stats.days} calendar days: {plural(stats.missingDays, 'day')} without logs {stats.missingDays === 1 ? 'is a gap' : 'are gaps'}. Milk and formula are measured amounts recorded as drunk or eaten
              {stats.bowlMilkMl + stats.bowlFormulaMl > 0 ? ` (in bowls over the period: ${ml(stats.bowlMilkMl)} milk, ${ml(stats.bowlFormulaMl)} formula; in bottles: ${ml(stats.bottleMilkMl)} milk, ${ml(stats.bottleFormulaMl)} formula)` : ''}. Nursing and reactions are counts for the whole period. “Known calories for all logged items” says nothing about whether everything eaten was logged.
            </Info>
          </div>
        </>
      )}
    </section>
  );
}

function Trend({ days, stats, metric, onMetric }: { days: RangeDay[]; stats: RangeStats; metric: TrendMetric; onMetric: (m: TrendMetric) => void }) {
  const options = (Object.keys(METRICS) as TrendMetric[]).filter((m) => m !== 'nursingMinutes' || stats.nursingMinutes > 0);
  const m = options.includes(metric) ? metric : 'kcal';
  const meta = METRICS[m];
  const points = useMemo(() => days.map((d) => ({ key: d.date, x: dayNum(d.date), value: trendValue(d, m) })), [days, m]);
  const have = points.filter((p) => p.value !== undefined);
  const [picked, setPicked] = useState<string>();
  const sel = have.find((p) => p.key === picked) ?? have[have.length - 1];
  const selIdx = sel ? have.indexOf(sel) : -1;
  const fmt = (v: number) => `${num(v, v < 10 && meta.unit !== 'meals' ? 1 : 0)} ${meta.unit === 'meals' ? (v === 1 ? 'meal' : 'meals') : meta.unit}`;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-1">
        <select aria-label="Trend metric" className="input -ml-1 mt-1 h-11 min-h-0 w-auto max-w-full rounded-full py-0 pl-3 pr-8 text-sm font-semibold" value={m} onChange={(e) => onMetric(e.target.value as TrendMetric)}>
          {options.map((o) => (
            <option key={o} value={o}>
              {METRICS[o].label}
            </option>
          ))}
        </select>
        <Info label={`About ${meta.label}`}>{meta.note} Days without a value are gaps: points are joined only between neighbouring days, and nothing is filled in.</Info>
      </div>
      {have.length === 0 ? (
        <p className="py-6 text-center text-[15px] text-slate-600">No values for this metric in {spanText(stats.from!, stats.to!)}.</p>
      ) : (
        <>
          <LineTrend
            points={points}
            joined={(a, b) => b.x - a.x === 1}
            color={meta.color}
            zero
            selected={sel?.key}
            onSelect={setPicked}
            ticks={[shortDate(days[0].date), shortDate(days[days.length - 1].date)]}
            label={`${meta.label} from ${spanText(days[0].date, days[days.length - 1].date)}: ${plural(have.length, 'day')} with a value. Use the previous and next buttons or the table for the numbers.`}
          />
          <div className="flex items-center gap-1" data-trend-detail>
            <button type="button" aria-label="Previous point in the trend" className="icon-btn -ml-2 disabled:text-slate-300" disabled={selIdx <= 0} onClick={() => setPicked(have[selIdx - 1].key)}>
              <ChevronLeft className="h-5 w-5" />
            </button>
            <p className="num min-w-0 flex-1 text-[13px]" aria-live="polite">
              {sel && (
                <>
                  <span className="font-semibold text-slate-900">{formatDate(sel.key, { weekday: 'short', month: 'short', day: 'numeric' })}: {fmt(sel.value as number)}</span>
                  <span className="block text-slate-600">{have.length === 1 ? 'One day with a value: no trend can be read from it.' : `${have.length} of ${days.length} days have a value.`}</span>
                </>
              )}
            </p>
            <button type="button" aria-label="Next point in the trend" className="icon-btn -mr-2 disabled:text-slate-300" disabled={selIdx < 0 || selIdx >= have.length - 1} onClick={() => setPicked(have[selIdx + 1].key)}>
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
          <Disclosure summary="Show the trend as a table">
            <table className="num w-full text-left text-[13px]">
              <caption className="sr-only">{meta.label} per day</caption>
              <thead className="text-slate-600">
                <tr>
                  <th scope="col" className="py-1.5 font-medium">Day</th>
                  <th scope="col" className="py-1.5 text-right font-medium">{meta.label}</th>
                </tr>
              </thead>
              <tbody>
                {[...days].reverse().map((d) => {
                  const v = trendValue(d, m);
                  return (
                    <tr key={d.date} className="border-t border-slate-100">
                      <th scope="row" className="py-1.5 font-medium">{shortDate(d.date)}</th>
                      <td className="py-1.5 text-right">{v !== undefined ? fmt(v) : <span className="text-slate-600">{d.status === 'none' ? 'Nothing logged' : 'No value'}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Disclosure>
        </>
      )}
    </>
  );
}

export function DayTable({ days }: { days: RangeDay[] }) {
  return (
    <div className="-mx-1 overflow-x-auto pb-1">
      <table className="num w-full min-w-[21rem] text-left text-[13px]">
        <caption className="sr-only">Logged calories per day. Days marked nothing logged are gaps, not zero.</caption>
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
            <tr key={d.date} className="border-t border-slate-100 align-top">
              <th scope="row" className="whitespace-nowrap px-1 py-1.5 font-medium">{shortDate(d.date)}</th>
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
              <td className="px-1 py-1.5 text-slate-600">{d.status === 'none' ? 'Nothing logged' : d.status === 'partial' ? `Known subtotal, ${d.unknownItems} unknown` : `All known${d.estimated ? ', est.' : ''}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
