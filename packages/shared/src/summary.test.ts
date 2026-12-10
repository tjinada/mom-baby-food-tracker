import { describe, expect, it } from 'vitest';
import { consecutiveChanges, growthPoints, isFutureDated, localDateFor, periodChange, rangeStats, splitGrowth, summarizeDay, summarizeRange, trendValue, weeklyBuckets, weightChanges } from './summary.js';
import type { Entry, EntryItem, Growth, RangeDay } from './types.js';

const item = (over: Partial<EntryItem>): EntryItem => ({ raw: '', foodName: 'x', qty: 1, unit: 'tbsp', category: 'solid', kcal: 0, kcalKnown: true, group: 0, allergens: [], ...over }) as EntryItem;
const entry = (over: Partial<Entry>): Entry => ({ _id: Math.random().toString(36), who: 'baby', kind: 'meal', time: '2026-12-01T15:00:00.000Z', items: [], totalKcal: 0, allergens: [], ...over }) as Entry;
const day = (date: string, over: Partial<RangeDay> = {}): RangeDay => ({ ...summarizeDay([]), date, reactions: 0, ...over });
const logged = (date: string, kcal: number, over: Partial<RangeDay> = {}) => day(date, { status: 'complete', kcal, by: { breast_milk: 0, formula: 0, solid: kcal }, feeds: 1, solidMeals: 1, solidKcal: kcal, knownSolidMeals: 1, knownSolidMealKcal: kcal, ...over });

describe('range statistics', () => {
  it('991 known kcal over 4 logged days is 247.75, and 3 unlogged days are not zeros', () => {
    const days = [day('2026-12-04'), day('2026-12-05'), day('2026-12-06'), logged('2026-12-07', 300), logged('2026-12-08', 232), logged('2026-12-09', 309), logged('2026-12-10', 150)];
    const s = rangeStats(days);
    expect(s.totalKcal).toBe(991);
    expect(s.loggedDays).toBe(4);
    expect(s.missingDays).toBe(3);
    expect(s.avgKcal).toBe(247.75);
    expect(Math.round(s.avgKcal!)).toBe(248);
  });

  it('leaving today out changes the scope, the denominator and the total together', () => {
    const days = [logged('2026-12-08', 400), logged('2026-12-09', 600), logged('2026-12-10', 50)];
    const withToday = rangeStats(days);
    const without = rangeStats(days, { exclude: '2026-12-10' });
    expect(withToday.avgKcal).toBe(350);
    expect(without.avgKcal).toBe(500);
    expect(without.days).toBe(2);
    expect(without.to).toBe('2026-12-09');
    expect(without.excluded).toBe('2026-12-10');
    expect(rangeStats(days, { exclude: '2026-11-01' }).excluded).toBeUndefined();
  });

  it('no logged day gives no average, never zero', () => {
    const s = rangeStats([day('2026-12-01'), day('2026-12-02')]);
    expect(s.avgKcal).toBeUndefined();
    expect(s.avgKcalPerSolidMeal).toBeUndefined();
    expect(s.totalKcal).toBe(0);
  });

  it('a logged day with a recorded zero is in the denominator; a day without logs is not', () => {
    const s = rangeStats([logged('2026-12-01', 0), logged('2026-12-02', 200), day('2026-12-03')]);
    expect(s.loggedDays).toBe(2);
    expect(s.avgKcal).toBe(100);
  });

  it('the per-meal mean uses only solid meals whose calories are all known', () => {
    const d = summarizeDay([
      entry({ items: [item({ kcal: 60 })], totalKcal: 60 }),
      entry({ items: [item({ kcal: 40 }), item({ kcalKnown: false, kcal: 0 })], totalKcal: 40, kcalStatus: 'partial' }),
      entry({ feed: { type: 'breast_milk' } as Entry['feed'], items: [item({ category: 'breast_milk', unit: 'ml', qty: 100, kcal: 67 })], totalKcal: 67 }),
    ]);
    expect(d.solidMeals).toBe(2);
    expect(d.knownSolidMeals).toBe(1);
    expect(d.knownSolidMealKcal).toBe(60);
    expect(d.status).toBe('partial');
    const s = rangeStats([{ ...d, date: '2026-12-01', reactions: 0 }]);
    expect(s.avgKcalPerSolidMeal).toBe(60);
    expect(s.partialDays).toBe(1);
    expect(s.completeDays).toBe(0);
  });
});

describe('milk and formula in bottles and bowls', () => {
  it('formula mixed into a bowl counts once, as formula, and as bowl volume', () => {
    const bowl = entry({
      groups: [{ kind: 'bowl', fraction: 0.5 }],
      items: [item({ category: 'formula', unit: 'ml', qty: 60, kcal: 20, prep: 'prepared' } as Partial<EntryItem>), item({ kcal: 30 })],
      totalKcal: 25,
    });
    const bottle = entry({ feed: { type: 'formula' } as Entry['feed'], groups: [{ kind: 'separate', fraction: 1 }], items: [item({ category: 'formula', unit: 'ml', qty: 90, kcal: 60, prep: 'prepared' } as Partial<EntryItem>)], totalKcal: 60 });
    const d = summarizeDay([bowl, bottle]);
    expect(d.kcal).toBe(85);
    expect(d.by.formula + d.by.solid + d.by.breast_milk).toBeCloseTo(85, 6);
    expect(d.by.formula).toBe(70);
    expect(d.by.solid).toBe(15);
    expect(d.bowlFormulaMl).toBe(30);
    expect(d.bottleFormulaMl).toBe(90);
    expect(d.formulaMl).toBe(120);
    expect(d.bottles).toBe(1);
    expect(d.solidMeals).toBe(1);
  });

  it('nursing adds sessions and minutes, and no volume or calories', () => {
    const d = summarizeDay([entry({ kind: 'nursing', nursing: { side: 'left', minutes: 14 } as Entry['nursing'] })]);
    expect(d.nursingSessions).toBe(1);
    expect(d.nursingMinutes).toBe(14);
    expect(d.kcal).toBe(0);
    expect(d.milkMl).toBe(0);
    expect(d.status).not.toBe('none');
  });
});

describe('days and time zones', () => {
  it('an entry late in the local evening stays on its local day', () => {
    // Toronto, UTC-5: 23:30 local on Dec 9 is 04:30 UTC on Dec 10
    const start = new Date('2026-12-09T05:00:00.000Z');
    const days = summarizeRange([entry({ time: '2026-12-10T04:30:00.000Z', items: [item({ kcal: 10 })], totalKcal: 10 })], [], start, 2, 300);
    expect(days.map((d) => d.date)).toEqual(['2026-12-09', '2026-12-10']);
    expect(days[0].kcal).toBe(10);
    expect(days[1].status).toBe('none');
  });

  it('local date follows the device offset', () => {
    const now = new Date('2026-12-11T03:00:00.000Z');
    expect(localDateFor(300, now)).toBe('2026-12-10');
    expect(localDateFor(-600, now)).toBe('2026-12-11');
    expect(localDateFor(Number.NaN, now)).toBe('2026-12-11');
  });
});

describe('trend values', () => {
  it('a day with no logs is a gap, a logged day without milk is a recorded zero', () => {
    expect(trendValue(day('2026-12-01'), 'milkMl')).toBeUndefined();
    expect(trendValue(logged('2026-12-02', 100), 'milkMl')).toBe(0);
    expect(trendValue(logged('2026-12-02', 100, { knownSolidMeals: 0, knownSolidMealKcal: 0 }), 'kcalPerSolidMeal')).toBeUndefined();
    expect(trendValue(logged('2026-12-02', 100, { nursingSessions: 1, nursingMinutes: 0 }), 'nursingMinutes')).toBeUndefined();
  });

  it('weekly bars are the mean of logged days only', () => {
    const days = [day('2026-12-01'), logged('2026-12-02', 100), logged('2026-12-03', 300), day('2026-12-04'), day('2026-12-05'), day('2026-12-06'), day('2026-12-07'), day('2026-12-08')];
    const w = weeklyBuckets(days);
    expect(w).toHaveLength(2);
    expect(w[1].kcal).toBe(200);
    expect(w[1].loggedDays).toBe(2);
    expect(w[0].status).toBe('none');
  });
});

describe('growth', () => {
  const g = (date: string, weightKg?: number, lengthCm?: number): Growth => ({ _id: date + (weightKg ?? '') + (lengthCm ?? ''), date, weightKg, lengthCm });
  const rows = [g('2026-09-28', 6.98), g('2026-10-16', 7.19), g('2026-11-20', 7.13), g('2026-12-01', 6.91, 69), g('2026-12-06', 6.91), g('2026-12-10', 7.01, 69.5), g('2026-12-13', 7.1)];

  it('a future-dated record is set aside, not deleted, and left out of the change', () => {
    const { eligible, future } = splitGrowth(rows, '2026-12-10');
    expect(future.map((f) => f.date)).toEqual(['2026-12-13']);
    expect(eligible).toHaveLength(6);
    expect(isFutureDated(rows[5], '2026-12-10')).toBe(false);
    const c = periodChange(growthPoints(eligible, 'weight'))!;
    expect(c.days).toBe(73);
    expect(Math.round(c.change * 1000)).toBe(30);
    expect(c.perDay * 1000).toBeCloseTo(0.41, 2);
    // Once the date arrives the same record becomes eligible without being touched
    expect(splitGrowth(rows, '2026-12-13').future).toHaveLength(0);
  });

  it('one point or two on the same date give no rate', () => {
    expect(periodChange(growthPoints([g('2026-12-10', 7)], 'weight'))).toBeUndefined();
    expect(periodChange(growthPoints([g('2026-12-10', 7), g('2026-12-10', 7.1)], 'weight'))).toBeUndefined();
    expect(weightChanges([g('2026-12-10', 7), g('2026-12-10', 7.1)])).toEqual([]);
    expect(periodChange([])).toBeUndefined();
  });

  it('length has its own points and dates, in centimetres', () => {
    const pts = growthPoints(rows, 'length');
    expect(pts.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-10']);
    const c = periodChange(pts)!;
    expect(c.change).toBeCloseTo(0.5, 6);
    expect(c.days).toBe(9);
    expect(consecutiveChanges(pts)).toHaveLength(1);
  });
});
