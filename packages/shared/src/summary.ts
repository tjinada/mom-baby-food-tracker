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
    }
    for (const it of e.items) {
      const ml = itemMl(it);
      if (ml === undefined) continue;
      const share = e.groups?.[it.group ?? 0]?.fraction ?? e.fractionEaten ?? 1;
      const cat = itemCategory(it);
      if (cat === 'breast_milk') t.milkMl += ml * share;
      else if (cat === 'formula' && it.prep !== 'powder') t.formulaMl += ml * share;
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
  days: number;
  loggedDays: number;
  completeDays: number;
  partialDays: number;
  missingDays: number;
  /** Mean of known calories over days with any log. Undefined when no day has a log. */
  avgKcal?: number;
  avgSolidKcal?: number;
  avgMilkMl?: number;
  avgFormulaMl?: number;
  avgFeeds?: number;
  /** Mean known solid calories per solid meal. */
  avgKcalPerSolidMeal?: number;
  by: Record<FoodCategory, number>;
  totalKcal: number;
  nursingSessions: number;
  unknownItems: number;
  estimatedDays: number;
}

/** Averages over the days that have logs. Days with nothing logged are left out, never counted as zero. */
export function rangeStats(days: RangeDay[]): RangeStats {
  const logged = days.filter((d) => d.status !== 'none');
  const sum = (f: (d: RangeDay) => number) => logged.reduce((s, d) => s + f(d), 0);
  const avg = (f: (d: RangeDay) => number) => (logged.length ? sum(f) / logged.length : undefined);
  const solidMeals = sum((d) => d.solidMeals);
  return {
    days: days.length,
    loggedDays: logged.length,
    completeDays: logged.filter((d) => d.status === 'complete').length,
    partialDays: logged.filter((d) => d.status === 'partial').length,
    missingDays: days.length - logged.length,
    avgKcal: avg((d) => d.kcal),
    avgSolidKcal: avg((d) => d.by.solid),
    avgMilkMl: avg((d) => d.milkMl),
    avgFormulaMl: avg((d) => d.formulaMl),
    avgFeeds: avg((d) => d.feeds),
    avgKcalPerSolidMeal: solidMeals ? sum((d) => d.solidKcal) / solidMeals : undefined,
    by: { breast_milk: sum((d) => d.by.breast_milk), formula: sum((d) => d.by.formula), solid: sum((d) => d.by.solid) },
    totalKcal: sum((d) => d.kcal),
    nursingSessions: sum((d) => d.nursingSessions),
    unknownItems: sum((d) => d.unknownItems),
    estimatedDays: logged.filter((d) => d.estimated).length,
  };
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

export interface WeightChange {
  from: string;
  to: string;
  days: number;
  /** Change in grams over the interval. */
  grams: number;
  gramsPerDay: number;
}

const dayNumber = (date: string) => {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};

/** Weight change between each pair of consecutive weigh-ins. Empty with fewer than two weights: no trend from one point. */
export function weightChanges(growth: Growth[]): WeightChange[] {
  const w = growth.filter((g) => typeof g.weightKg === 'number').sort((a, b) => a.date.localeCompare(b.date));
  const out: WeightChange[] = [];
  for (let i = 1; i < w.length; i++) {
    const days = dayNumber(w[i].date) - dayNumber(w[i - 1].date);
    if (days <= 0) continue;
    const grams = ((w[i].weightKg as number) - (w[i - 1].weightKg as number)) * 1000;
    out.push({ from: w[i - 1].date, to: w[i].date, days, grams, gramsPerDay: grams / days });
  }
  return out;
}

export { itemKnown };
