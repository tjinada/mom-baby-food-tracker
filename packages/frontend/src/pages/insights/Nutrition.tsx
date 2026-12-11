import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, ListChecks, SlidersHorizontal, Table2 } from 'lucide-react';
import { rangeStats, trendValue, weeklyBuckets, type FoodCategory, type RangeDay, type RangeStats, type TrendMetric } from '@mbft/shared';
import { useRangeChoice } from '@/api/hooks';
import { setSelectedDate } from '@/lib/appState';
import { formatDate, localDate } from '@/lib/dates';
import { num } from '@/lib/format';
import { cn } from '@/lib/utils';
import { INTAKE } from '@/components/charts';
import { LineTrend, StackedKcalChart, type Bar, type RefLine } from '@/components/insightCharts';
import { EmptyState, Segmented, Sheet, Skeleton } from '@/components/ui';
import { Info, Metric, RangeControl, grp, isBool, plural, shortDate, spanText, useInsightsScope, useStored } from './shared';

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
/** The shortest honest qualifier for a day's value: partial outranks estimated, because part of it is missing. */
const dayTag = (d: Pick<RangeDay, 'status' | 'estimated'>) => (d.status === 'partial' ? 'known subtotal' : d.estimated ? 'est.' : '');

/** "stacked" is the daily calories chart split by source. The others are the trend metrics from shared code, one unit each. */
type ChartMetric = 'stacked' | TrendMetric;
const METRICS: Record<ChartMetric, { label: string; legend: string; unit: string; color: string; note: string; calories: boolean }> = {
  stacked: { label: 'Daily logged calories', legend: '', unit: 'kcal', color: '', calories: true, note: 'Known logged calories per day, stacked by ingredient source. Milk or formula mixed into a bowl counts under its own source.' },
  kcal: { label: 'Total logged kcal', legend: 'kcal per day', unit: 'kcal', color: 'rgb(var(--c-primary-600))', calories: true, note: 'Known logged calories per day as one line. A day with unknown items shows its known subtotal.' },
  solidKcal: { label: 'Solids kcal per day', legend: 'solids kcal per day', unit: 'kcal', color: 'rgb(var(--c-solid))', calories: false, note: 'Known calories from solid ingredients per day. Milk or formula mixed into a bowl is not counted as solids.' },
  kcalPerSolidMeal: { label: 'Avg. kcal per solid meal', legend: 'kcal per solid meal', unit: 'kcal', color: 'rgb(var(--c-solid))', calories: false, note: 'Solid-source calories divided by solid meals, using only meals where every item has known calories. Bottles and nursing are not meals here.' },
  solidMeals: { label: 'Solid meals per day', legend: 'solid meals', unit: 'meals', color: 'rgb(var(--c-solid))', calories: false, note: 'How many solid meals were logged each day.' },
  milkMl: { label: 'Expressed milk per day', legend: 'ml expressed milk', unit: 'ml', color: 'rgb(var(--c-milk))', calories: false, note: 'Measured expressed milk recorded as drunk, bottles and bowls together. Nursing at the breast adds nothing here.' },
  formulaMl: { label: 'Prepared formula per day', legend: 'ml prepared formula', unit: 'ml', color: 'rgb(var(--c-formula))', calories: false, note: 'Prepared formula recorded as drunk or eaten, bottles and bowls together. Dry powder is not a volume.' },
  nursingMinutes: { label: 'Direct nursing time', legend: 'minutes nursing', unit: 'min', color: 'rgb(var(--c-milk))', calories: false, note: 'Minutes recorded for nursing at the breast. Time is not turned into volume or calories.' },
};
const METRIC_KEYS = Object.keys(METRICS) as ChartMetric[];
const isMetric = (v: unknown): v is ChartMetric => typeof v === 'string' && METRIC_KEYS.includes(v as ChartMetric);
const isDate = (v: unknown): v is string => typeof v === 'string' && (v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v));
const CATEGORY_METRIC: Record<FoodCategory, ChartMetric> = { breast_milk: 'milkMl', solid: 'solidKcal', formula: 'formulaMl' };
const dayValue = (d: RangeDay, m: ChartMetric) => trendValue(d, m === 'stacked' ? 'kcal' : m);
const fmtValue = (v: number, m: ChartMetric) => {
  const u = METRICS[m].unit;
  return u === 'meals' ? plural(v, 'meal') : `${v >= 1000 ? grp(v) : num(v, v < 10 && v % 1 !== 0 ? 1 : 0)} ${u}`;
};

/** The period average of a metric with the denominator it uses, or undefined when there is nothing to average. */
function metricAverage(m: ChartMetric, stats: RangeStats, days: RangeDay[]): { value: number; over: string } | undefined {
  const perDay = `the ${plural(stats.loggedDays, 'logged day')}`;
  const pick = (v: number | undefined, over: string) => (v === undefined ? undefined : { value: v, over });
  switch (m) {
    case 'stacked':
    case 'kcal':
      return pick(stats.avgKcal, perDay);
    case 'solidKcal':
      return pick(stats.avgSolidKcal, perDay);
    case 'kcalPerSolidMeal':
      return pick(stats.avgKcalPerSolidMeal, `the ${plural(stats.knownSolidMeals, 'solid meal')} with all calories known`);
    case 'solidMeals':
      return pick(stats.avgSolidMeals, perDay);
    case 'milkMl':
      return pick(stats.avgMilkMl, perDay);
    case 'formulaMl':
      return pick(stats.avgFormulaMl, perDay);
    case 'nursingMinutes': {
      const withTime = days.filter((d) => trendValue(d, 'nursingMinutes') !== undefined);
      return withTime.length ? { value: stats.nursingMinutes / withTime.length, over: `the ${plural(withTime.length, 'day')} with nursing time recorded` } : undefined;
    }
  }
}

export function NutritionTab({ scope }: { scope: ReturnType<typeof useInsightsScope> }) {
  const { choice, setChoice, includeToday, setIncludeToday } = scope;
  // A preset period is N full days: when today is left out, ask for one more day so N completed days remain before it
  const { data, isLoading, isError, refetch, isFetching, isPlaceholderData } = useRangeChoice(choice, choice.kind === 'days' && !includeToday);
  const today = data?.today ?? localDate();
  const hasToday = !!data?.days.some((d) => d.date === today);
  const days = useMemo(() => (data ? (includeToday ? data.days : data.days.filter((d) => d.date !== today)) : []), [data, includeToday, today]);
  const stats = useMemo(() => rangeStats(days), [days]);
  const [options, setOptions] = useState(false);
  const [table, setTable] = useState(false);
  const [showTarget, setShowTarget] = useStored('mbft.insights.target', false, isBool);
  const [showAverage, setShowAverage] = useStored('mbft.insights.average', false, isBool);
  const [metric, setMetric] = useStored<ChartMetric>('mbft.insights.metric', 'stacked', isMetric, 'session');
  const [picked, setPicked] = useStored<string>('mbft.insights.day', '', isDate, 'session');
  const todayIn = includeToday && hasToday;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[7.5rem] flex-1" aria-live="polite">
          <p className="num text-[15px] font-semibold leading-tight" data-scope-dates>
            {stats.from && stats.to ? spanText(stats.from, stats.to) : isLoading ? 'Loading…' : 'No days in this period'}
          </p>
          <p className="num text-[13px] leading-tight text-slate-600" data-scope-coverage>
            {data ? `${stats.loggedDays}/${stats.days} days logged${choice.kind === 'all' ? ' · all time' : ''}${todayIn ? ' · includes today' : ''}${data.truncated ? ' · last two years' : ''}` : ' '}
          </p>
        </div>
        <RangeControl choice={choice} onChange={setChoice} />
        <button type="button" aria-label={`Display options. Today is ${todayIn ? 'included' : 'left out'}`} aria-haspopup="dialog" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-primary-700 ring-1 ring-slate-300 hover:bg-slate-100" onClick={() => setOptions(true)}>
          <SlidersHorizontal className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : isError || !data ? (
        <EmptyState title="Insights could not be loaded" actions={<button type="button" className="btn-secondary" disabled={isFetching} onClick={() => refetch()}>Try again</button>}>
          Check the connection to your server. Your period and settings are kept.
        </EmptyState>
      ) : (
        <div className={cn('flex flex-col gap-3', isPlaceholderData && 'opacity-60')} aria-busy={isPlaceholderData || undefined}>
          <Nutrition
            days={days}
            allDays={data.days}
            stats={stats}
            today={today}
            todayIn={todayIn}
            canToggleToday={hasToday}
            target={data.showTarget && data.target > 0 ? data.target : undefined}
            showTarget={showTarget}
            showAverage={showAverage}
            metric={metric}
            onMetric={setMetric}
            picked={picked}
            onPick={setPicked}
            table={table}
            onTable={setTable}
          />
        </div>
      )}

      <Sheet open={options} onClose={() => setOptions(false)} title="Display options" subtitle="These change what is shown, never what is recorded">
        <div className="flex flex-col divide-y divide-slate-200 pb-2">
          <Toggle
            label="Include today"
            hint={!hasToday ? 'Today is outside the chosen dates.' : includeToday ? 'On: today counts in every figure, and may be unfinished.' : choice.kind === 'days' ? `Off: the period is the last ${choice.days} completed days.` : 'Off: today is left out of every figure.'}
            checked={includeToday}
            disabled={!hasToday && !includeToday}
            onChange={setIncludeToday}
          />
          <Toggle
            label="Show calorie target"
            hint={!data || !(data.showTarget && data.target > 0) ? 'No target is set to show. You can set one in Settings.' : !METRICS[metric].calories ? 'Applies to the daily calorie charts only, not to this metric.' : `Your configured ${grp(data.target)} kcal, on the daily calorie charts only.`}
            checked={showTarget}
            disabled={!data || !(data.showTarget && data.target > 0)}
            onChange={setShowTarget}
          />
          <Toggle
            label="Show average line"
            hint={(() => {
              const a = data ? metricAverage(metric, stats, days) : undefined;
              return a ? `${METRICS[metric].label}: ${fmtValue(a.value, metric)}, averaged over ${a.over}.` : 'No average can be worked out for this metric in this period.';
            })()}
            checked={showAverage}
            onChange={setShowAverage}
          />
          <button type="button" className="flex min-h-[52px] items-center gap-3 text-left text-[15px] font-semibold" onClick={() => { setOptions(false); setTable(true); }}>
            <Table2 className="h-5 w-5 shrink-0 text-primary-700" aria-hidden />
            <span className="flex-1">View data table</span>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
          </button>
        </div>
        <button type="button" className="btn-primary mb-1 w-full" onClick={() => setOptions(false)}>
          Done
        </button>
      </Sheet>
    </>
  );
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cn('flex min-h-[56px] items-center gap-3 py-2', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[15px] font-semibold', disabled && 'text-slate-600')}>{label}</span>
        <span className="block text-[13px] leading-snug text-slate-600">{hint}</span>
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative h-6 w-10 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-primary-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 motion-reduce:transition-none motion-reduce:after:transition-none" />
    </label>
  );
}

function Nutrition({
  days,
  allDays,
  stats,
  today,
  todayIn,
  canToggleToday,
  target,
  showTarget,
  showAverage,
  metric: metricRaw,
  onMetric,
  picked,
  onPick,
  table,
  onTable,
}: {
  /** The days every average, chart, table and share on this tab covers. */
  days: RangeDay[];
  /** The same period through today, for the day-by-day summary. */
  allDays: RangeDay[];
  stats: RangeStats;
  today: string;
  todayIn: boolean;
  canToggleToday: boolean;
  /** The family's own configured target, when they chose to show it. */
  target?: number;
  showTarget: boolean;
  showAverage: boolean;
  metric: ChartMetric;
  onMetric: (m: ChartMetric) => void;
  picked: string;
  onPick: (d: string) => void;
  table: boolean;
  onTable: (v: boolean) => void;
}) {
  const navigate = useNavigate();
  const options = METRIC_KEYS.filter((m) => m !== 'nursingMinutes' || stats.nursingMinutes > 0);
  const metric = options.includes(metricRaw) ? metricRaw : 'stacked';
  const meta = METRICS[metric];
  const weekly = metric === 'stacked' && days.length >= WEEKLY_FROM;
  const [details, setDetails] = useState(false);
  const [summary, setSummary] = useState(false);
  const [dailyDate, setDailyDate] = useState<string>();

  // The selected day stays put across metric changes. It only moves when it is no longer inside the period.
  const lastLogged = [...days].reverse().find((d) => d.status !== 'none')?.date;
  const inRange = days.some((d) => d.date === picked);
  const selDate = inRange ? picked : (lastLogged ?? days[days.length - 1]?.date);
  const moved = picked !== '' && !inRange && days.length > 0;
  const selIndex = days.findIndex((d) => d.date === selDate);
  const selDay = days[selIndex];
  const select = (d: string) => {
    onPick(d);
    setDailyDate(d);
  };
  useEffect(() => setDetails(false), [selDate, metric]);

  const weeks = useMemo(() => (weekly ? weeklyBuckets(days) : []), [weekly, days]);
  const selWeek = weekly ? weeks.find((w) => selDate && w.from <= selDate && selDate <= w.to) : undefined;
  const bars: Bar[] = useMemo(() => {
    if (weekly) return weeks.map((w, i, a) => ({ key: w.from, tick: (a.length - 1 - i) % 4 === 0 ? shortDate(w.from) : undefined, status: w.status, estimated: w.estimated, kcal: w.kcal, by: w.by }));
    const every = days.length <= 8 ? 1 : days.length <= 16 ? 2 : days.length <= 31 ? 5 : 7;
    return days.map((d, i) => ({ key: d.date, tick: (days.length - 1 - i) % every === 0 ? String(Number(d.date.slice(8))) : undefined, status: d.status, estimated: d.estimated, kcal: d.kcal, by: d.by }));
  }, [days, weekly, weeks]);
  const points = useMemo(() => days.map((d) => ({ key: d.date, x: dayNum(d.date), value: dayValue(d, metric) })), [days, metric]);

  if (stats.loggedDays === 0)
    return (
      <EmptyState title="Nothing logged in this period">
        {stats.from && stats.to ? `${spanText(stats.from, stats.to)} has no logs. ` : ''}Days without logs are gaps, never zero intake.
        {!todayIn && canToggleToday && allDays.some((d) => d.date === today && d.status !== 'none') ? ' Today has logs: open the display options and turn on “Include today” to see them here.' : ''}
      </EmptyState>
    );

  const total = stats.by.breast_milk + stats.by.formula + stats.by.solid;
  const average = metricAverage(metric, stats, days);
  const lines: RefLine[] = [];
  if (showTarget && target !== undefined && meta.calories) lines.push({ value: target, label: `${grp(target)} set target` });
  if (showAverage && average && !weekly) lines.push({ value: average.value, label: `avg ${fmtValue(average.value, metric)}` });
  const span = spanText(stats.from!, stats.to!);
  const value = selDay ? dayValue(selDay, metric) : undefined;
  const tag = selDay ? dayTag(selDay) : '';
  const stripText = selWeek
    ? `${spanText(selWeek.from, selWeek.to)} · ${selWeek.status === 'none' ? 'No logs' : `${grp(selWeek.kcal)} kcal per logged day`}`
    : selDay
      ? `${shortDate(selDay.date)} · ${selDay.status === 'none' ? 'No logs' : value === undefined ? 'No value this day' : fmtValue(value, metric)}${selDay.status !== 'none' && value !== undefined && tag ? ` · ${tag}` : ''}`
      : '';
  const pickCategory = (k: FoodCategory) => onMetric(CATEGORY_METRIC[k]);
  const partial = stats.partialDays > 0;
  const est = stats.estimatedDays > 0;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 max-[300px]:grid-cols-1">
        <div className="card flex min-w-0 flex-wrap items-start px-3.5 py-3" data-kpi="daily">
          <p className="eyebrow min-w-0 flex-1">Avg. daily calories</p>
          <Info label="How the average daily calories are worked out">
            {grp(stats.totalKcal)} known logged kcal divided by the {plural(stats.loggedDays, 'day')} with logs, out of {plural(stats.days, 'calendar day')} ({span}).{canToggleToday ? (todayIn ? ' Today is included, and it may not be finished.' : ' Today is left out.') : ''} {plural(stats.missingDays, 'day')} without logs {stats.missingDays === 1 ? 'is a gap' : 'are gaps'}, not counted as zero.
            {partial ? ` ${plural(stats.partialDays, 'logged day')} ${stats.partialDays === 1 ? 'has' : 'have'} items without calories. Those days count with their known subtotal. How much is missing is not known.` : ' Every logged item in these days has known calories. That does not mean everything eaten was logged.'}
            {est ? ' Some values are typical estimates (for example breast milk), not measurements of your own milk.' : ''}
            {stats.nursingDays > 0 ? ` Nursing at the breast on ${plural(stats.nursingDays, 'day')} adds no calories, because its intake is not measured.` : ''}
          </Info>
          <p className="num basis-full text-2xl font-bold leading-tight text-primary-700">
            {stats.avgKcal === undefined ? '?' : grp(stats.avgKcal)} <span className="text-sm font-medium text-slate-600">kcal</span>
          </p>
          <p className="basis-full text-[13px] leading-snug text-slate-600">
            Per logged day ({stats.loggedDays}){partial ? ' · known subtotal' : est ? ' · est.' : ''}
          </p>
        </div>
        <div className="card flex min-w-0 flex-wrap items-start px-3.5 py-3" data-kpi="meal">
          <p className="eyebrow min-w-0 flex-1">Avg. per solid meal</p>
          <Info label="How the average per solid meal is worked out">
            {stats.avgKcalPerSolidMeal !== undefined
              ? `Solid-source calories of the ${plural(stats.knownSolidMeals, 'solid meal')} whose items all have known calories, divided by that number of meals. It is not an average of daily averages, and it counts the solid ingredients only: milk or formula mixed into the bowl is left out.${stats.solidMeals > stats.knownSolidMeals ? ` ${plural(stats.solidMeals - stats.knownSolidMeals, 'meal')} with unknown items ${stats.solidMeals - stats.knownSolidMeals === 1 ? 'is' : 'are'} not in it.` : ''} Bottles and nursing are not meals.`
              : stats.solidMeals > 0
                ? 'No per-meal figure: every solid meal in this period has an item without calories.'
                : 'No solid meals were logged in this period.'}{' '}
            Solids per logged day: {stats.avgSolidKcal === undefined ? 'not known' : `${grp(stats.avgSolidKcal)} kcal`}.
          </Info>
          <p className="num basis-full text-2xl font-bold leading-tight text-solid">
            {stats.avgKcalPerSolidMeal === undefined ? '–' : grp(stats.avgKcalPerSolidMeal)} <span className="text-sm font-medium text-slate-600">kcal</span>
          </p>
          <p className="basis-full text-[13px] leading-snug text-slate-600">
            {stats.avgKcalPerSolidMeal !== undefined ? `Solid ingredients only · ${plural(stats.knownSolidMeals, 'meal')} with known calories` : stats.solidMeals > 0 ? 'Not known for these meals' : 'No solid meals logged'}
          </p>
        </div>
      </div>

      <section className="card px-4 pb-2 pt-3" aria-label="Nutrition trends">
        <div className="flex flex-wrap items-center gap-x-1">
          <h2 className="section-title min-w-0 flex-1">Nutrition trends</h2>
          <Info label={`About ${meta.label}`}>
            {meta.note} Days without a value are gaps: nothing is filled in, and lines join neighbouring days only.
            {weekly ? ' This period is long, so each bar is one week: the mean per logged day of that week.' : ''}
            {average ? ` Period average: ${fmtValue(average.value, metric)}, over ${average.over}.` : ''}
          </Info>
        </div>
        <select aria-label="Trend metric" className="input mt-1 h-11 min-h-0 w-full rounded-xl bg-slate-100 py-0 pl-3 pr-8 text-sm font-semibold" value={metric} onChange={(e) => onMetric(e.target.value as ChartMetric)}>
          {options.map((o) => (
            <option key={o} value={o}>
              {METRICS[o].label}
            </option>
          ))}
        </select>
        {metric === 'stacked' ? (
          <StackedKcalChart
            bars={bars}
            lines={lines}
            height={172}
            selected={weekly ? selWeek?.from : selDate}
            onSelect={(k) => select(weekly ? (weeks.find((w) => w.from === k)?.to ?? k) : k)}
            label={`Logged calories ${weekly ? 'per week' : 'per day'} from ${span}, stacked by breast milk, solids and formula. ${plural(stats.loggedDays, 'day')} of ${stats.days} have logs. Use the previous and next buttons below, or the data table, for the numbers.`}
          />
        ) : (
          <LineTrend
            points={points}
            joined={(a, b) => b.x - a.x === 1}
            color={meta.color}
            zero
            lines={lines}
            height={172}
            selected={selDate}
            onSelect={select}
            ticks={[shortDate(days[0].date), shortDate(days[days.length - 1].date)]}
            label={`${meta.label} from ${span}: ${plural(points.filter((p) => p.value !== undefined).length, 'day')} with a value. Use the previous and next buttons below, or the data table, for the numbers.`}
          />
        )}
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600" aria-label="Legend">
          {metric === 'stacked' ? (
            INTAKE.filter((s) => stats.by[s.key] > 0).map((s) => (
              <li key={s.key} className="flex items-center gap-1">
                <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${s.cls}`} /> {s.key === 'breast_milk' ? 'Milk' : s.label}
              </li>
            ))
          ) : (
            <li className="flex items-center gap-1">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} /> {meta.legend}
            </li>
          )}
          {metric === 'stacked' && partial && (
            <li className="flex items-center gap-1">
              <span aria-hidden className="num font-bold text-slate-700">?</span> Known subtotal
            </li>
          )}
          {stats.missingDays > 0 && (
            <li className="flex items-center gap-1">
              <span aria-hidden className="h-0.5 w-3 rounded bg-slate-400" /> {metric === 'stacked' ? 'No logs' : 'Gap: no logs or no value'}
            </li>
          )}
        </ul>

        <div className="mt-1.5 flex flex-wrap items-center justify-between border-t border-slate-200" data-day-strip>
          <button type="button" aria-label="Previous day" className="icon-btn -ml-3 disabled:text-slate-300" disabled={selIndex <= 0} onClick={() => select(days[selIndex - 1].date)}>
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" aria-expanded={details} aria-controls="day-details" className="num flex min-h-[44px] min-w-[7rem] flex-1 items-center gap-1 text-left text-[13px] font-semibold text-slate-900" onClick={() => setDetails((v) => !v)}>
            <span className="min-w-0" aria-live="polite">{stripText}</span>
            <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-500 motion-safe:transition-transform', details && 'rotate-180')} aria-hidden />
            <span className="sr-only">{details ? 'Hide the details of this day' : 'Show the details of this day'}</span>
          </button>
          {selDay && !weekly && (
            <button type="button" className="min-h-[44px] shrink-0 rounded-lg px-2 text-[13px] font-semibold text-primary-700" aria-label={`Open ${formatDate(selDay.date, { month: 'long', day: 'numeric' })} in Today`} onClick={() => { setSelectedDate(selDay.date); navigate('/'); }}>
              Open day ›
            </button>
          )}
          <button type="button" aria-label="Next day" className="icon-btn -mr-3 disabled:text-slate-300" disabled={selIndex < 0 || selIndex >= days.length - 1} onClick={() => select(days[selIndex + 1].date)}>
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {moved && <p className="pb-1 text-[13px] text-slate-600">The day you had selected is outside this period, so the latest logged day is shown.</p>}
        {details && (
          <div id="day-details" className="num pb-2 text-[13px] leading-snug text-slate-700" data-day-details>
            {selWeek ? (
              <p>
                {selWeek.loggedDays} of {selWeek.days} days logged{selWeek.partialDays > 0 ? ` · ${plural(selWeek.partialDays, 'day')} with a known subtotal` : ''}{selWeek.estimated ? ' · includes typical estimates' : ''}. Milk {grp(selWeek.by.breast_milk)} · Solids {grp(selWeek.by.solid)} · Formula {grp(selWeek.by.formula)} kcal per logged day.
              </p>
            ) : selDay && selDay.status === 'none' ? (
              <p>{formatDate(selDay.date, { weekday: 'long', month: 'short', day: 'numeric' })}: nothing was logged. This is a gap in the record, not zero intake.</p>
            ) : selDay ? (
              <>
                <p className="font-semibold text-slate-900">{formatDate(selDay.date, { weekday: 'long', month: 'short', day: 'numeric' })}: {grp(selDay.kcal)} kcal logged</p>
                <p>Milk {grp(selDay.by.breast_milk)} · Solids {grp(selDay.by.solid)} · Formula {grp(selDay.by.formula)} kcal</p>
                <p className="text-slate-600">{dayStatusText(selDay)}</p>
                {value === undefined && <p className="text-slate-600">No value for “{meta.label}” on this day.</p>}
              </>
            ) : null}
          </div>
        )}
      </section>

      <section className="card px-4 pb-1 pt-3" aria-label="Nutrition breakdown">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="section-title">Nutrition breakdown</h2>
          <p className="num text-[13px] font-semibold text-slate-700">{grp(total)} kcal</p>
        </div>
        {total > 0 ? (
          <>
            <div aria-hidden className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
              {INTAKE.filter((s) => stats.by[s.key] > 0).map((s) => (
                <span key={s.key} className={`${s.cls} h-full rounded-full`} style={{ width: `${(stats.by[s.key] / total) * 100}%`, minWidth: 4 }} />
              ))}
            </div>
            <ul className="mt-0.5 grid grid-cols-3 gap-1 max-[300px]:grid-cols-1">
              {INTAKE.map((s) => {
                const pct = Math.round((stats.by[s.key] / total) * 100);
                const name = s.key === 'breast_milk' ? 'Milk' : s.label;
                // No record of this source is not the same as a measured zero
                const logged = stats.by[s.key] > 0 || (s.key === 'breast_milk' ? stats.milkMl > 0 : s.key === 'formula' ? stats.formulaMl > 0 : stats.solidMeals > 0);
                const noneNote: Record<FoodCategory, string> = { breast_milk: stats.nursingSessions > 0 ? 'nursing not measured' : 'no bottle or bowl', formula: 'no bottle or bowl', solid: 'no solid meals' };
                return (
                  <li key={s.key} className="min-w-0">
                    <button type="button" onClick={() => pickCategory(s.key)} className="flex min-h-[44px] w-full flex-col items-start justify-center rounded-lg py-1 text-left hover:bg-slate-100" aria-label={logged ? `${s.label}: ${pct}% of known logged calories, ${grp(stats.by[s.key])} kcal. Show its trend` : `${s.label}: none logged in this period. Show its trend`} data-source={s.key}>
                      <span className="flex items-center gap-1 text-xs text-slate-600">
                        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${s.cls}`} /> {name}
                      </span>
                      {logged ? (
                        <>
                          <span className="num text-[17px] font-bold leading-tight">{pct}%</span>
                          <span className="num text-xs text-slate-600">{grp(stats.by[s.key])} kcal</span>
                        </>
                      ) : (
                        <>
                          <span className="text-[15px] font-bold leading-tight">None logged</span>
                          <span className="text-xs text-slate-600">{noneNote[s.key]}</span>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="py-2 text-[13px] text-slate-700">No known calories logged in this period, so there are no shares to show.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-1 text-xs text-slate-600">
          <span className="min-w-0 flex-1">{[est ? 'Includes estimates' : '', partial ? `${plural(stats.unknownItems, 'item')} without calories left out` : '', 'known logged calories'].filter(Boolean).join(' · ')}</span>
          <Info label="About the nutrition breakdown">
            Shares of the known logged calories for {span}, by ingredient: formula mixed into a bowl counts as formula, once. “None logged” means no record of that kind in this period. It is not a measured zero and does not show that none was eaten.
            {stats.nursingSessions > 0 ? ` Nursing at the breast (${plural(stats.nursingSessions, 'session')}) is not in it, because its intake is not measured.` : ''} Tap a source to see its trend in the chart above.
          </Info>
        </div>
      </section>

      <button type="button" aria-haspopup="dialog" className="card flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-100" onClick={() => { setDailyDate(dailyDate ?? selDate); setSummary(true); }} data-feeding-row>
        <ListChecks className="h-5 w-5 shrink-0 text-primary-700" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Feeding summary</span>
          <span className="block text-[13px] text-slate-600">Milk, meals, nursing and reactions</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
      </button>

      <Sheet open={summary} onClose={() => setSummary(false)} title="Feeding summary">
        <FeedingSummary
          allDays={allDays}
          stats={stats}
          today={today}
          date={dailyDate ?? selDate}
          onDate={(d) => {
            setDailyDate(d);
            // The chart follows when the day is inside the period; a day outside it (today, when left out) stays in this sheet only
            if (days.some((x) => x.date === d)) onPick(d);
          }}
          onOpenDay={(d) => {
            setSelectedDate(d);
            navigate('/');
          }}
          onDone={() => setSummary(false)}
        />
      </Sheet>

      <Sheet open={table} onClose={() => onTable(false)} title={`${meta.label}: data`} subtitle={`${span}${todayIn ? ' · includes today' : ''}`}>
        <DataTable days={days} metric={metric} />
        <p className="py-2 text-[13px] text-slate-600">Days marked “No logs” are gaps, not zero. {average ? `Period average: ${fmtValue(average.value, metric)}, over ${average.over}.` : ''}</p>
        <button type="button" className="btn-primary mb-1 w-full" onClick={() => onTable(false)}>
          Done
        </button>
      </Sheet>
    </>
  );
}

function FeedingSummary({ allDays, stats, today, date, onDate, onOpenDay, onDone }: { allDays: RangeDay[]; stats: RangeStats; today: string; date?: string; onDate: (d: string) => void; onOpenDay: (d: string) => void; onDone: () => void }) {
  const [mode, setMode] = useState<'daily' | 'period'>('daily');
  const found = allDays.findIndex((d) => d.date === date);
  const idx = found >= 0 ? found : allDays.length - 1;
  const d = allDays[idx];
  if (!d) return null;
  const none = d.status === 'none';
  const ml = (v: number) => `${grp(v)} ml`;
  const split = (bottle: number, bowl: number) => (bowl > 0 && bottle > 0 ? `${ml(bottle)} in bottles, ${ml(bowl)} in bowls` : bowl > 0 ? 'mixed into bowls' : bottle > 0 ? 'in bottles' : undefined);
  const noLogs = 'No logs this day';
  const per = `mean per logged day (${stats.loggedDays})`;
  return (
    <div className="flex flex-col gap-3 pb-1" data-feeding-summary>
      <Segmented label="Feeding summary view" value={mode} onChange={setMode} options={[{ value: 'daily', label: 'Daily' }, { value: 'period', label: 'Period average' }]} />
      {mode === 'daily' ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label="Previous day" className="icon-btn -ml-2 disabled:text-slate-300" disabled={idx <= 0} onClick={() => onDate(allDays[idx - 1].date)}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <p className="text-[15px] font-semibold" aria-live="polite" data-summary-date>
              {formatDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}
              {d.date === today ? ' · today' : ''}
            </p>
            <button type="button" aria-label="Next day" className="icon-btn -mr-2 disabled:text-slate-300" disabled={idx >= allDays.length - 1} onClick={() => onDate(allDays[idx + 1].date)}>
              <ChevronRight className="h-6 w-6" />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 max-[340px]:grid-cols-1">
            <Metric label="Expressed milk" value={none ? noLogs : d.milkMl > 0 ? ml(d.milkMl) : 'None logged'} note={split(d.bottleMilkMl ?? 0, d.bowlMilkMl ?? 0)} />
            <Metric label="Prepared formula" value={none ? noLogs : d.formulaMl > 0 ? ml(d.formulaMl) : 'None logged'} note={split(d.bottleFormulaMl ?? 0, d.bowlFormulaMl ?? 0)} />
            <Metric label="Solid meals" value={none ? noLogs : d.solidMeals > 0 ? plural(d.solidMeals, 'meal') : 'None logged'} note={d.solidMeals > 0 ? `${d.estimated ? 'about ' : ''}${grp(d.solidKcal)} kcal from solids${d.solidMeals > (d.knownSolidMeals ?? 0) ? ', known part only' : ''}` : undefined} />
            <Metric label="Bottles" value={none ? noLogs : d.bottles > 0 ? `${d.bottles} logged` : 'None logged'} />
            <Metric label="Direct nursing" value={none ? noLogs : d.nursingSessions > 0 ? (d.nursingMinutes > 0 ? `${num(d.nursingMinutes)} min` : plural(d.nursingSessions, 'session')) : 'None logged'} note={d.nursingSessions > 0 ? `${plural(d.nursingSessions, 'session')}, intake not measured` : undefined} />
            <Metric label="Reactions" value={d.reactions > 0 ? `${d.reactions} logged` : 'None logged'} />
            <Metric label="Logged calories" value={none ? noLogs : `${grp(d.kcal)} kcal`} note={none ? undefined : dayTag(d) || 'all logged items known'} />
            <Metric label="Unknown items" value={none ? noLogs : String(d.unknownItems)} note={!none && d.unknownItems > 0 ? 'calories not known' : undefined} />
          </dl>
          <div className="flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600">
            <span>{none ? 'A gap in the record' : 'Recorded amounts only'}</span>
            <Info label="About the daily feeding summary">
              One day at a time, which can be outside the period chosen on the page. “None logged” means nothing of that kind was recorded, not that none happened, and it is different from a measured zero. “No logs this day” means the whole day is a gap. Amounts are the consumed quantities as recorded. Nursing shows time and sessions only: no volume or calories are worked out from it. {dayStatusText(d)}.
            </Info>
            <button type="button" className="ml-auto min-h-[44px] rounded-lg px-2 font-semibold text-primary-700" onClick={() => onOpenDay(d.date)}>
              Open day ›
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="num text-[15px] font-semibold" data-summary-period>
            {spanText(stats.from!, stats.to!)} · {stats.loggedDays} of {stats.days} days logged
          </p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 max-[340px]:grid-cols-1">
            <Metric label="Expressed milk" value={stats.milkMl > 0 ? ml(stats.avgMilkMl ?? 0) : 'None logged'} note={stats.milkMl > 0 ? per : undefined} />
            <Metric label="Prepared formula" value={stats.formulaMl > 0 ? ml(stats.avgFormulaMl ?? 0) : 'None logged'} note={stats.formulaMl > 0 ? per : undefined} />
            <Metric label="Solid meals" value={stats.solidMeals > 0 ? num(stats.avgSolidMeals ?? 0) : 'None logged'} note={stats.solidMeals > 0 ? `${per}, ${stats.solidMeals} in total` : undefined} />
            <Metric label="Solids calories" value={stats.avgSolidKcal !== undefined ? `${grp(stats.avgSolidKcal)} kcal` : 'No logs'} note={per} />
            <Metric label="Bottles" value={stats.bottles > 0 ? num(stats.avgBottles ?? 0) : 'None logged'} note={stats.bottles > 0 ? `${per}, ${stats.bottles} in total` : undefined} />
            <Metric label="Feeds and meals" value={stats.avgFeeds !== undefined ? num(stats.avgFeeds) : 'No logs'} note={per} />
            <Metric label="Direct nursing" value={stats.nursingSessions > 0 ? plural(stats.nursingSessions, 'session') : 'None logged'} note={stats.nursingSessions > 0 ? `total${stats.nursingMinutes > 0 ? `, ${num(stats.nursingMinutes)} min` : ''}; intake not measured` : undefined} />
            <Metric label="Reactions" value={stats.reactions > 0 ? `${stats.reactions} logged` : 'None logged'} note="total in the period" />
            <Metric label="Days with logs" value={`${stats.loggedDays} of ${stats.days}`} note={`${stats.completeDays} with known calories for all logged items`} />
            <Metric label="Unknown items" value={String(stats.unknownItems)} note="total, calories not known" />
          </dl>
          <div className="flex flex-wrap items-center gap-x-1 text-[13px] text-slate-600">
            <span>Recorded amounts only · means over logged days</span>
            <Info label="About the period averages">
              Each mean divides by the {plural(stats.loggedDays, 'day')} with logs, never by all {stats.days} calendar days: {plural(stats.missingDays, 'day')} without logs {stats.missingDays === 1 ? 'is a gap' : 'are gaps'}. Lines marked “total” are counts for the whole period, not means. Milk and formula are measured amounts recorded as drunk or eaten
              {stats.bowlMilkMl + stats.bowlFormulaMl > 0 ? ` (in bowls over the period: ${ml(stats.bowlMilkMl)} milk, ${ml(stats.bowlFormulaMl)} formula; in bottles: ${ml(stats.bottleMilkMl)} milk, ${ml(stats.bottleFormulaMl)} formula)` : ''}. “Known calories for all logged items” says nothing about whether everything eaten was logged.
            </Info>
          </div>
        </>
      )}
      <button type="button" className="btn-primary w-full" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

/** The current metric for every day in scope, newest first. Scrolls inside its sheet. */
function DataTable({ days, metric }: { days: RangeDay[]; metric: ChartMetric }) {
  const meta = METRICS[metric];
  const stacked = metric === 'stacked';
  return (
    <div className="-mx-1 max-h-[52dvh] overflow-auto" tabIndex={0} role="region" aria-label={`${meta.label} by day, scrollable`}>
      <table className="num w-full text-left text-[13px]">
        <caption className="sr-only">{meta.label} per day, in {meta.unit}. Days marked no logs are gaps, not zero.</caption>
        <thead className="sticky top-0 bg-surface text-slate-600">
          <tr>
            <th scope="col" className="px-1 py-1.5 font-medium">Date</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">{stacked ? 'kcal' : meta.unit}</th>
            {stacked && (
              <>
                <th scope="col" className="px-1 py-1.5 text-right font-medium">Milk</th>
                <th scope="col" className="px-1 py-1.5 text-right font-medium">Solids</th>
                <th scope="col" className="px-1 py-1.5 text-right font-medium">Formula</th>
              </>
            )}
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {[...days].reverse().map((d) => {
            const v = dayValue(d, metric);
            const none = d.status === 'none';
            return (
              <tr key={d.date} className="border-t border-slate-100 align-top">
                <th scope="row" className="whitespace-nowrap px-1 py-2 font-semibold">{shortDate(d.date)}</th>
                <td className="px-1 py-2 text-right font-semibold">{v === undefined ? '–' : v >= 1000 ? grp(v) : num(v, v < 10 && v % 1 !== 0 ? 1 : 0)}</td>
                {stacked && (
                  <>
                    <td className="px-1 py-2 text-right">{none ? '–' : grp(d.by.breast_milk)}</td>
                    <td className="px-1 py-2 text-right">{none ? '–' : grp(d.by.solid)}</td>
                    <td className="px-1 py-2 text-right">{none ? '–' : grp(d.by.formula)}</td>
                  </>
                )}
                <td className="px-1 py-2 text-right text-slate-600">{none ? 'No logs' : v === undefined ? 'No value' : d.status === 'partial' ? `Known subtotal, ${d.unknownItems} unknown` : d.estimated ? 'Includes estimates' : 'All known'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
