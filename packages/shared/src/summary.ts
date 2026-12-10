import type { DayTotals, Entry, FoodCategory, Growth, RangeDay, Reaction } from './types.js';
import { entryFeedKind, entryKcalBy, entryStatus, entryUnknownCount, itemCategory, itemKnown, itemMl } from './engine.js';

const emptyTotals = (): DayTotals => ({
  status: 'none',
  kcal: 0,
  by: { breast_milk: 0, formula: 0, solid: 0 },
  unknownItems: 0,
  estimated: false,
  milkMl: 0,
  formulaMl: 0,
  bottles: 0,
  nursingSessions: 0,
  nursingMinutes: 0,
  solidMeals: 0,
  solidKcal: 0,
  feeds: 0,
  knownSolidMeals: 0,
  knownSolidMealKcal: 0,
  bottleMilkMl: 0,
  bottleFormulaMl: 0,
  bowlMilkMl: 0,
  bowlFormulaMl: 0,
});

/**
 * Totals for one day of the baby's entries. A day with nothing logged has status "none", which is
 * different from a day where zero calories were eaten: nothing is known about it.
 */
export function summarizeDay(entries: Entry[]): DayTotals {
  const t = emptyTotals();
  const baby = entries.filter((e) => e.who === 'baby');
  if (!baby.length) return t;
  for (const e of baby) {
    t.feeds++;
    t.kcal += e.totalKcal;
    const by = entryKcalBy(e);
    for (const k of Object.keys(by) as FoodCategory[]) t.by[k] += by[k];
    t.unknownItems += entryUnknownCount(e);
    if (e.kcalEstimated) t.estimated = true;
    const kind = entryFeedKind(e);
    if (kind === 'nursing') {
      t.nursingSessions++;
      t.nursingMinutes += e.nursing?.minutes ?? 0;
    } else if (kind === 'breast_milk' || kind === 'formula') {
      t.bottles++;
    } else {
      t.solidMeals++;
      t.solidKcal += by.solid;
      if (entryStatus(e) === 'complete') {
        t.knownSolidMeals++;
        t.knownSolidMealKcal += by.solid;
      }
    }
    const inBottle = kind === 'breast_milk' || kind === 'formula';
    for (const it of e.items) {
      const ml = itemMl(it);
      if (ml === undefined) continue;
      const share = e.groups?.[it.group ?? 0]?.fraction ?? e.fractionEaten ?? 1;
      const cat = itemCategory(it);
      if (cat === 'breast_milk') {
        t.milkMl += ml * share;
        if (inBottle) t.bottleMilkMl += ml * share;
        else t.bowlMilkMl += ml * share;
      } else if (cat === 'formula' && it.prep !== 'powder') {
        t.formulaMl += ml * share;
        if (inBottle) t.bottleFormulaMl += ml * share;
        else t.bowlFormulaMl += ml * share;
      }
    }
  }
  t.status = baby.some((e) => entryStatus(e) !== 'complete') ? 'partial' : 'complete';
  return t;
}

/**
 * Per-day totals for `days` local days starting at `start` (the instant of local midnight).
 * `tzOffsetMinutes` is Date.getTimezoneOffset() on the phone, used only to name each day.
 */
export function summarizeRange(entries: Entry[], reactions: Pick<Reaction, 'time'>[], start: Date, days: number, tzOffsetMinutes: number): RangeDay[] {
  const out: RangeDay[] = [];
  for (let i = 0; i < days; i++) {
    const s = start.getTime() + i * 864e5;
    const e = s + 864e5;
    const inDay = (t: string | Date) => {
      const x = new Date(t).getTime();
      return x >= s && x < e;
    };
    // Name the day from the middle of it, so a daylight-saving shift cannot move it to a neighbour
    const local = new Date(s + 12 * 36e5 - tzOffsetMinutes * 60000);
    out.push({
      date: local.toISOString().slice(0, 10),
      ...summarizeDay(entries.filter((x) => inDay(x.time))),
      reactions: reactions.filter((r) => inDay(r.time)).length,
    });
  }
  return out;
}

export interface RangeStats {
  /** Calendar days in the scope the statistics cover (after leaving today out, when asked). */
  days: number;
  /** First and last local date of that scope. */
  from?: string;
  to?: string;
  /** Days with at least one log. This is the denominator of every per-day average. */
  loggedDays: number;
  /** Logged days where every logged item has known calories. It does not mean everything eaten was logged. */
  completeDays: number;
  /** Logged days with at least one item of unknown calories: their totals are known subtotals. */
  partialDays: number;
  missingDays: number;
  /** Logged days that include nursing at the breast, whose intake is never measured or estimated. */
  nursingDays: number;
  /** Mean of known calories over days with any log. Undefined when no day has a log. */
  avgKcal?: number;
  avgSolidKcal?: number;
  avgMilkMl?: number;
  avgFormulaMl?: number;
  avgFeeds?: number;
  avgBottles?: number;
  avgSolidMeals?: number;
  avgNursingMinutes?: number;
  /** Mean known solid calories per solid meal, over the solid meals whose calories are all known. */
  avgKcalPerSolidMeal?: number;
  solidMeals: number;
  knownSolidMeals: number;
  by: Record<FoodCategory, number>;
  totalKcal: number;
  milkMl: number;
  formulaMl: number;
  bottleMilkMl: number;
  bottleFormulaMl: number;
  bowlMilkMl: number;
  bowlFormulaMl: number;
  bottles: number;
  nursingSessions: number;
  nursingMinutes: number;
  reactions: number;
  unknownItems: number;
  estimatedDays: number;
  /** True when a day was left out of the scope on request (today). */
  excluded?: string;
}

/**
 * Averages over the days that have logs. Days with nothing logged are left out, never counted as zero.
 * `exclude` leaves one date (today) out of the scope entirely, so an unfinished day does not pull averages down.
 */
export function rangeStats(all: RangeDay[], opts: { exclude?: string } = {}): RangeStats {
  const days = opts.exclude ? all.filter((d) => d.date !== opts.exclude) : all;
  const logged = days.filter((d) => d.status !== 'none');
  const sum = (f: (d: RangeDay) => number) => logged.reduce((s, d) => s + f(d), 0);
  const avg = (f: (d: RangeDay) => number) => (logged.length ? sum(f) / logged.length : undefined);
  const knownSolidMeals = sum((d) => d.knownSolidMeals ?? 0);
  return {
    days: days.length,
    from: days[0]?.date,
    to: days[days.length - 1]?.date,
    loggedDays: logged.length,
    completeDays: logged.filter((d) => d.status === 'complete').length,
    partialDays: logged.filter((d) => d.status === 'partial').length,
    missingDays: days.length - logged.length,
    nursingDays: logged.filter((d) => d.nursingSessions > 0).length,
    avgKcal: avg((d) => d.kcal),
    avgSolidKcal: avg((d) => d.by.solid),
    avgMilkMl: avg((d) => d.milkMl),
    avgFormulaMl: avg((d) => d.formulaMl),
    avgFeeds: avg((d) => d.feeds),
    avgBottles: avg((d) => d.bottles),
    avgSolidMeals: avg((d) => d.solidMeals),
    avgNursingMinutes: avg((d) => d.nursingMinutes),
    avgKcalPerSolidMeal: knownSolidMeals ? sum((d) => d.knownSolidMealKcal ?? 0) / knownSolidMeals : undefined,
    solidMeals: sum((d) => d.solidMeals),
    knownSolidMeals,
    by: { breast_milk: sum((d) => d.by.breast_milk), formula: sum((d) => d.by.formula), solid: sum((d) => d.by.solid) },
    totalKcal: sum((d) => d.kcal),
    milkMl: sum((d) => d.milkMl),
    formulaMl: sum((d) => d.formulaMl),
    bottleMilkMl: sum((d) => d.bottleMilkMl ?? 0),
    bottleFormulaMl: sum((d) => d.bottleFormulaMl ?? 0),
    bowlMilkMl: sum((d) => d.bowlMilkMl ?? 0),
    bowlFormulaMl: sum((d) => d.bowlFormulaMl ?? 0),
    bottles: sum((d) => d.bottles),
    nursingSessions: sum((d) => d.nursingSessions),
    nursingMinutes: sum((d) => d.nursingMinutes),
    reactions: days.reduce((s, d) => s + d.reactions, 0),
    unknownItems: sum((d) => d.unknownItems),
    estimatedDays: logged.filter((d) => d.estimated).length,
    ...(opts.exclude && all.some((d) => d.date === opts.exclude) ? { excluded: opts.exclude } : {}),
  };
}

/** The metrics the trend chart can show. Each has one unit; unlike units are never combined. */
export const TREND_METRICS = ['kcal', 'solidKcal', 'kcalPerSolidMeal', 'solidMeals', 'milkMl', 'formulaMl', 'nursingMinutes'] as const;
export type TrendMetric = (typeof TREND_METRICS)[number];

/**
 * One day's value for a trend metric, or undefined when the day has no value for it. Undefined is a gap:
 * a day with no logs, a day with no solid meal of fully known calories (for the per-meal mean), or a day with no nursing time recorded.
 * A logged day with no milk is a recorded 0 ml, which is different from a day with no logs.
 */
export function trendValue(d: RangeDay, m: TrendMetric): number | undefined {
  if (d.status === 'none') return undefined;
  switch (m) {
    case 'kcal':
      return d.kcal;
    case 'solidKcal':
      return d.by.solid;
    case 'kcalPerSolidMeal':
      return (d.knownSolidMeals ?? 0) > 0 ? (d.knownSolidMealKcal ?? 0) / d.knownSolidMeals : undefined;
    case 'solidMeals':
      return d.solidMeals;
    case 'milkMl':
      return d.milkMl;
    case 'formulaMl':
      return d.formulaMl;
    case 'nursingMinutes':
      return d.nursingSessions > 0 && d.nursingMinutes > 0 ? d.nursingMinutes : undefined;
  }
}

export interface WeekBucket {
  from: string;
  to: string;
  days: number;
  loggedDays: number;
  partialDays: number;
  estimated: boolean;
  /** Mean per logged day of each source. Zero logged days: status "none". */
  status: 'none' | 'complete' | 'partial';
  kcal: number;
  by: Record<FoodCategory, number>;
}

/** Groups days into runs of seven for long periods. Each bar is the mean of that week's logged days, never of all seven. */
export function weeklyBuckets(days: RangeDay[]): WeekBucket[] {
  const out: WeekBucket[] = [];
  // Count back from the end so the last bucket is the most recent full week
  for (let end = days.length; end > 0; end -= 7) {
    const chunk = days.slice(Math.max(0, end - 7), end);
    const s = rangeStats(chunk);
    const n = s.loggedDays;
    out.unshift({
      from: chunk[0].date,
      to: chunk[chunk.length - 1].date,
      days: chunk.length,
      loggedDays: n,
      partialDays: s.partialDays,
      estimated: s.estimatedDays > 0,
      status: n === 0 ? 'none' : s.partialDays > 0 ? 'partial' : 'complete',
      kcal: n ? s.totalKcal / n : 0,
      by: { breast_milk: n ? s.by.breast_milk / n : 0, formula: n ? s.by.formula / n : 0, solid: n ? s.by.solid / n : 0 },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reaction exposure history
// ---------------------------------------------------------------------------

export interface Exposure {
  entry: Entry;
  /** Hours between this food and the start of the reaction. */
  hoursBefore: number;
  /** Inside the look-back window set in Settings. */
  inWindow: boolean;
  /** Closer to the reaction than the window's "from" hours, so normally left out. */
  tooRecent: boolean;
}

/**
 * Foods and feeds logged before a reaction, newest first, marked as inside or outside the look-back window.
 * This only orders what was recorded by time. It says nothing about what caused the reaction.
 */
export function classifyExposures(entries: Entry[], onset: string | Date, window: { min: number; max: number }): Exposure[] {
  const at = new Date(onset).getTime();
  return entries
    .map((entry) => {
      const hoursBefore = (at - new Date(entry.time).getTime()) / 36e5;
      return { entry, hoursBefore, inWindow: hoursBefore >= window.min && hoursBefore <= window.max, tooRecent: hoursBefore >= 0 && hoursBefore < window.min };
    })
    .filter((x) => x.hoursBefore >= 0 && x.hoursBefore <= window.max)
    .sort((a, b) => a.hoursBefore - b.hoursBefore);
}

/** "1 h 11 min earlier", "25 min earlier", "1 day 3 h earlier". */
export function elapsedText(hours: number): string {
  const mins = Math.round(hours * 60);
  if (mins < 1) return 'at the same time';
  if (mins < 60) return `${mins} min earlier`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return m ? `${h} h ${m} min earlier` : `${h} h earlier`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return `${d} day${d === 1 ? '' : 's'}${rh ? ` ${rh} h` : ''} earlier`;
}

// ---------------------------------------------------------------------------
// Growth
// ---------------------------------------------------------------------------

const dayNumber = (date: string) => {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};

/** The local calendar date (YYYY-MM-DD) for a device whose Date.getTimezoneOffset() is `tzOffsetMinutes`. */
export function localDateFor(tzOffsetMinutes: number, now: Date = new Date()): string {
  const off = Math.max(-14 * 60, Math.min(14 * 60, Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : 0));
  return new Date(now.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** True when a measurement is dated after `today`. Such a record is kept and shown for review, and left out of every calculation. */
export const isFutureDated = (g: Pick<Growth, 'date'>, today: string) => g.date.slice(0, 10) > today;

/** Splits measurements into those usable as of `today` and those dated in the future, each oldest first. */
export function splitGrowth(growth: Growth[], today: string): { eligible: Growth[]; future: Growth[] } {
  const sorted = [...growth].sort((a, b) => a.date.localeCompare(b.date));
  return { eligible: sorted.filter((g) => !isFutureDated(g, today)), future: sorted.filter((g) => isFutureDated(g, today)) };
}

export type GrowthMeasure = 'weight' | 'length';
export interface GrowthPoint {
  _id: string;
  date: string;
  value: number;
}
/** The recorded values of one measure, oldest first. Weight in kg, length in cm. */
export function growthPoints(growth: Growth[], measure: GrowthMeasure): GrowthPoint[] {
  return growth
    .map((g) => ({ _id: g._id, date: g.date.slice(0, 10), value: measure === 'weight' ? g.weightKg : g.lengthCm }))
    .filter((p): p is GrowthPoint => typeof p.value === 'number' && p.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface GrowthChange {
  from: string;
  to: string;
  /** Days actually elapsed between the two observations. Always at least 1. */
  days: number;
  /** Change in the measure's own unit: kg for weight, cm for length. */
  change: number;
  perDay: number;
}

/**
 * Change between the first and last observation on different dates. Undefined with fewer than two distinct dates:
 * one point, or two on the same day, cannot support a rate. Uses the dates of the observations, not the edges of any requested range.
 * When a date has several observations the last one recorded for that date is used.
 */
export function periodChange(points: GrowthPoint[]): GrowthChange | undefined {
  if (points.length < 2) return undefined;
  const first = points[0];
  const last = points[points.length - 1];
  const days = dayNumber(last.date) - dayNumber(first.date);
  if (!(days > 0)) return undefined;
  const change = last.value - first.value;
  return { from: first.date, to: last.date, days, change, perDay: change / days };
}

/** Change between each pair of consecutive observations on different dates. */
export function consecutiveChanges(points: GrowthPoint[]): GrowthChange[] {
  const out: GrowthChange[] = [];
  for (let i = 1; i < points.length; i++) {
    const c = periodChange([points[i - 1], points[i]]);
    if (c) out.push(c);
  }
  return out;
}

export interface WeightChange {
  from: string;
  to: string;
  days: number;
  /** Change in grams over the interval. */
  grams: number;
  gramsPerDay: number;
}

/** Weight change between each pair of consecutive weigh-ins. Empty with fewer than two weights: no trend from one point. */
export function weightChanges(growth: Growth[]): WeightChange[] {
  return consecutiveChanges(growthPoints(growth, 'weight')).map((c) => ({ from: c.from, to: c.to, days: c.days, grams: c.change * 1000, gramsPerDay: c.perDay * 1000 }));
}

export { itemKnown };
