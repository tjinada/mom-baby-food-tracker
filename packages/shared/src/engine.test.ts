import { describe, expect, it } from 'vitest';
import { BUILTIN_FOODS } from './builtinFoods.js';
import { parseMealText } from './parser.js';
import { ageText, explainKcal, formulaIntent, gramsFor, kcalFor, resolveLines, weightPromptUnit } from './calories.js';
import { computeEntry, entryStatus, type EntryBody } from './engine.js';
import { parseServingText, productLabel } from './product.js';
import { classifyExposures, rangeStats, summarizeDay, summarizeRange, weightChanges } from './summary.js';
import type { Entry, Food } from './types.js';

const foods = BUILTIN_FOODS.map((f, i) => ({ ...f, _id: String(i) })) as Food[];
const id = (name: string) => foods.find((f) => f.name === name)!._id;
const T = '2026-12-08T15:00:00.000Z';
const meal = (over: Partial<EntryBody>): EntryBody => ({ who: 'baby', kind: 'meal', time: T, items: [], ...over });
const asEntry = (r: ReturnType<typeof computeEntry>, _id = 'e'): Entry => ({ ...r.entry, _id });

describe('formula: prepared versus powder (audit 01)', () => {
  it('asks when the line does not say', () => {
    expect(formulaIntent('formula', 'tbsp')).toBe('ask');
    const [l] = resolveLines(parseMealText('3.5 tbsp formula'), foods);
    expect(l.problem).toBe('needs_prep');
    expect(l.food).toBeUndefined();
    expect(l.kcal).toBeUndefined();
  });
  it('previews the liquid calculation for prepared formula', () => {
    const [l] = resolveLines(parseMealText('120 ml prepared formula'), foods);
    expect(l.food?.name).toBe('Formula, mixed');
    expect(l.kcal).toBeCloseTo(80.4, 5);
  });
  it('reads ml as liquid and a scoop as powder', () => {
    expect(formulaIntent('formula', 'ml')).toBe('prepared');
    expect(formulaIntent('formula', 'scoop')).toBe('powder');
    expect(resolveLines(parseMealText('2 scoops formula'), foods)[0].food?.name).toBe('Formula powder');
  });
  it('never matches powder text to the prepared food through an alias', () => {
    expect(resolveLines(parseMealText('1 tbsp formula powder'), foods)[0].food?.name).toBe('Formula powder');
    expect(resolveLines(parseMealText('1 tbsp dry formula'), foods)[0].food?.prep).toBe('powder');
  });
  it('uses the chosen product once pinned', () => {
    const [l] = resolveLines(parseMealText('3.5 tbsp formula'), foods, { 0: id('Formula powder') });
    expect(l.food?.name).toBe('Formula powder');
    expect(l.kcal).toBeCloseTo(3.5 * 8 * 5.1, 5);
  });
  it('asks for the scoop weight of a product that has none, instead of using a general one', () => {
    const custom = [...foods, { ...foods[0], _id: 'x', name: 'Brand X formula powder', aliases: [], kcalPer100g: 500, density: undefined, gramsPer: {}, category: 'formula', prep: 'powder' } as Food];
    const [l] = resolveLines(parseMealText('2 scoops formula'), custom, { 0: 'x' });
    expect(l.problem).toBe('unit_unknown');
    expect(l.kcal).toBeUndefined();
  });
});

describe('unknown is not zero (audit 02)', () => {
  it('keeps water as a complete zero', () => {
    const r = computeEntry(meal({ items: [{ foodId: id('Water'), foodName: 'Water', qty: 2, unit: 'tbsp' }] }), foods);
    expect(r.problems).toEqual([]);
    expect(r.entry).toMatchObject({ totalKcal: 0, kcalStatus: 'complete', unknownCount: 0 });
  });
  it('gives a partial subtotal for one known and one unknown food, and needs acknowledgement', () => {
    const items = [
      { foodId: id('Almond butter'), foodName: 'Almond butter', qty: 1, unit: 'tbsp' as const },
      { foodName: 'zzzauditfood', qty: 1, unit: 'tbsp' as const },
    ];
    const r = computeEntry(meal({ items }), foods);
    expect(r.entry.kcalStatus).toBe('partial');
    expect(r.entry.unknownCount).toBe(1);
    expect(r.entry.totalKcal).toBeCloseTo(98.24, 2);
    expect(r.entry.items[1]).toMatchObject({ kcal: 0, kcalKnown: false });
    expect(r.problems.map((p) => p.code)).toEqual(['unknown_unacknowledged']);
    expect(computeEntry(meal({ items, acknowledgeUnknown: true }), foods).problems).toEqual([]);
  });
  it('marks a meal with nothing known as unknown, not complete', () => {
    const r = computeEntry(meal({ items: [{ foodName: 'mystery', qty: 1, unit: 'serving' }], acknowledgeUnknown: true }), foods);
    expect(r.entry.kcalStatus).toBe('unknown');
    expect(summarizeDay([asEntry(r)]).status).toBe('partial');
  });
  it('a food with no weight for the unit is unknown, not zero', () => {
    const r = computeEntry(meal({ items: [{ foodId: id('Banana'), foodName: 'Banana', qty: 1, unit: 'serving' }] }), foods);
    expect(r.entry.items[0].kcalKnown).toBe(false);
  });
  it('reads older entries: an unmatched, untyped item is unknown', () => {
    expect(entryStatus({ kind: 'meal', totalKcal: 0, items: [{ raw: '', foodName: 'x', qty: 1, unit: 'tbsp', kcal: 0, allergens: [] }] })).toBe('unknown');
  });
});

describe('bottle and bowl (audit 03)', () => {
  const items = [
    { foodId: id('Breast milk'), foodName: 'Breast milk', qty: 120, unit: 'ml' as const, group: 1 },
    { foodId: id('Banana puree'), foodName: 'Banana puree', qty: 4, unit: 'tbsp' as const, group: 0 },
  ];
  it('leaves a fully drunk bottle alone when half the bowl is eaten', () => {
    const r = computeEntry(meal({ items, groups: [{ kind: 'bowl', fraction: 0.5 }, { kind: 'separate', fraction: 1 }] }), foods);
    expect(r.entry.kcalBy!.breast_milk).toBeCloseTo(86.52, 2);
    expect(r.entry.kcalBy!.solid).toBeCloseTo((4 * 15 * 0.89) / 2, 5);
    expect(r.entry.totalKcal).toBeCloseTo(86.52 + 26.7, 2);
  });
  it('works out the share from prepared and eaten amounts', () => {
    const r = computeEntry(meal({ items: [items[1]], groups: [{ kind: 'bowl', fraction: 1, prepared: { qty: 4, unit: 'tbsp' }, eaten: { qty: 1.5, unit: 'tbsp' } }] }), foods);
    expect(r.entry.groups![0].fraction).toBeCloseTo(0.375, 6);
    expect(r.entry.totalKcal).toBeCloseTo(53.4 * 0.375, 5);
  });
  it('V2 acceptance: 1.5 of a measured 4 tbsp scales a 76 kcal bowl to 28.5 kcal, and a full bottle beside it is unchanged', () => {
    const r = computeEntry(
      meal({
        items: [
          { foodName: 'Bowl', qty: 1, unit: 'serving', kcal: 76, manualKcal: true },
          { foodName: 'Bottle', qty: 1, unit: 'serving', kcal: 80, manualKcal: true, group: 1 },
        ],
        groups: [
          { kind: 'bowl', fraction: 1, prepared: { qty: 4, unit: 'tbsp' }, eaten: { qty: 1.5, unit: 'tbsp' } },
          { kind: 'separate', fraction: 1 },
        ],
      }),
      foods
    );
    expect(r.problems).toEqual([]);
    expect(r.entry.groups?.[0].fraction).toBe(0.375);
    expect(r.entry.totalKcal).toBeCloseTo(28.5 + 80, 6);
  });

  it('rejects eating more than was prepared instead of clamping', () => {
    const r = computeEntry(meal({ items: [items[1]], groups: [{ kind: 'bowl', fraction: 1, prepared: { qty: 4, unit: 'tbsp' }, eaten: { qty: 6, unit: 'tbsp' } }] }), foods);
    expect(r.problems[0].code).toBe('eaten_over_prepared');
  });
  it('rejects a share above 100%', () => {
    expect(computeEntry(meal({ items: [items[1]], groups: [{ kind: 'bowl', fraction: 1.5 }] }), foods).problems[0].code).toBe('fraction');
  });
  it('still accepts one fraction for the whole meal from older clients', () => {
    const r = computeEntry(meal({ items: [{ ...items[1], group: undefined }], fractionEaten: 0.25 }), foods);
    expect(r.entry.totalKcal).toBeCloseTo(53.4 / 4, 5);
  });
  it('measured recipe yield: 400 kcal over 200 g, 30 g eaten is 60 kcal (audit 11)', () => {
    const r = computeEntry(
      meal({ items: [{ foodName: 'Batch', qty: 1, unit: 'serving', kcal: 400, manualKcal: true }], groups: [{ kind: 'bowl', fraction: 1, prepared: { qty: 200, unit: 'g' }, eaten: { qty: 30, unit: 'g' } }] }),
      foods
    );
    expect(r.entry.totalKcal).toBeCloseTo(60, 6);
    expect(r.entry.wholeKcal).toBe(400);
  });
  it('a bottle cannot be offered less than was drunk', () => {
    const r = computeEntry(meal({ items: [{ ...items[0], group: 0 }], feed: { type: 'breast_milk', offered: 100, unit: 'ml' } }), foods);
    expect(r.problems[0].code).toBe('offered_under_consumed');
  });
});

describe('calculation is explainable and exact (audit 04)', () => {
  it('120 ml breast milk is 86.52 kcal at full precision', () => {
    const milk = foods.find((f) => f.name === 'Breast milk')!;
    const c = kcalFor(milk, 120, 'ml');
    expect(c.kcal).toBeCloseTo(86.52, 10);
    const steps = explainKcal(c.basis!, 120, 'ml').steps;
    expect(steps[0]).toContain('120 ml × 1.03 g/ml');
    expect(steps[1]).toContain('70 kcal per 100 g = 86.5 kcal');
  });
  it('never assumes 1 g per ml', () => {
    expect(gramsFor({ kcalPer100g: 50, gramsPer: {} }, 10, 'ml')).toBeUndefined();
    expect(gramsFor({ kcalPer100g: 50, gramsPer: {}, density: 1.05 }, 10, 'ml')).toBeCloseTo(10.5);
    expect(gramsFor({ kcalPer100g: 50, gramsPer: {} }, 2, 'scoop')).toBeUndefined();
  });
  it('fl oz and ml give the same calories for the same volume', () => {
    const milk = foods.find((f) => f.name === 'Breast milk')!;
    expect(kcalFor(milk, 4, 'oz').kcal).toBeCloseTo(kcalFor(milk, 4 * 29.57, 'ml').kcal!, 8);
  });
  it('marks generic breast milk as an estimate', () => {
    const r = computeEntry(meal({ items: [{ foodId: id('Breast milk'), foodName: 'Breast milk', qty: 120, unit: 'ml' }] }), foods);
    expect(r.entry.kcalEstimated).toBe(true);
    expect(r.entry.items[0].basis).toMatchObject({ kcalPer100g: 70, gramsSource: 'density', density: 1.03 });
  });
  it('keeps the logged values when the food is edited later, unless asked to refresh', () => {
    const body = meal({ items: [{ foodId: id('Almond butter'), foodName: 'Almond butter', qty: 1, unit: 'tbsp' }] });
    const first = asEntry(computeEntry(body, foods));
    const changed = foods.map((f) => (f.name === 'Almond butter' ? { ...f, kcalPer100g: 700 } : f));
    expect(computeEntry({ ...body, notes: 'edited' }, changed, first).entry.totalKcal).toBeCloseTo(98.24, 2);
    expect(computeEntry({ ...body, refreshBasis: true }, changed, first).entry.totalKcal).toBeCloseTo(112, 2);
    const moreEaten = { ...body, items: [{ ...body.items[0], qty: 2 }] };
    expect(computeEntry(moreEaten, changed, first).entry.totalKcal).toBeCloseTo(224, 2);
  });
});

describe('direct nursing (audit 09)', () => {
  it('records the feed with unknown calories and never converts minutes', () => {
    const r = computeEntry({ who: 'baby', kind: 'nursing', time: T, items: [], nursing: { side: 'left', minutes: 15 } }, foods);
    expect(r.problems).toEqual([]);
    expect(r.entry).toMatchObject({ totalKcal: 0, kcalStatus: 'unknown', unknownCount: 1, items: [] });
    const day = summarizeDay([asEntry(r)]);
    expect(day).toMatchObject({ status: 'partial', kcal: 0, nursingSessions: 1, nursingMinutes: 15 });
  });
  it('counts calories only for a measured volume', () => {
    const r = computeEntry({ who: 'baby', kind: 'nursing', time: T, items: [], nursing: { minutes: 15, volumeMl: 60 } }, foods);
    expect(r.entry.totalKcal).toBeCloseTo(43.26, 2);
    expect(r.entry.kcalStatus).toBe('complete');
  });
  it('needs a duration or a volume', () => {
    expect(computeEntry({ who: 'baby', kind: 'nursing', time: T, items: [], nursing: {} }, foods).problems[0].code).toBe('nursing_empty');
  });
});

describe('day and range summaries (audits 17, 19)', () => {
  it('an empty day has no status and no deficit to report', () => {
    expect(summarizeDay([])).toMatchObject({ status: 'none', kcal: 0, feeds: 0 });
  });
  it('splits milk, formula and solids, counting formula mixed into a bowl as formula', () => {
    const r = computeEntry(
      meal({
        items: [
          { foodId: id('Rice cereal, infant, dry'), foodName: 'Rice cereal', qty: 1, unit: 'tbsp' },
          { foodId: id('Formula, mixed'), foodName: 'Formula', qty: 30, unit: 'ml' },
        ],
        groups: [{ kind: 'bowl', fraction: 0.5 }],
      }),
      foods
    );
    const day = summarizeDay([asEntry(r)]);
    expect(day.by.formula).toBeCloseTo(10.05, 5);
    expect(day.by.solid).toBeCloseTo(7.5, 5);
    expect(day.formulaMl).toBeCloseTo(15, 5);
    expect(day.solidMeals).toBe(1);
  });
  it('leaves missing days out of the average instead of counting them as zero', () => {
    const e = asEntry(computeEntry(meal({ time: '2026-12-07T17:00:00.000Z', items: [{ foodId: id('Almond butter'), foodName: 'Almond butter', qty: 2, unit: 'tbsp' }] }), foods));
    const start = new Date('2026-12-05T05:00:00.000Z'); // local midnight in Toronto
    const days = summarizeRange([e], [], start, 4, 300);
    expect(days.map((d) => [d.date, d.status])).toEqual([
      ['2026-12-05', 'none'],
      ['2026-12-06', 'none'],
      ['2026-12-07', 'complete'],
      ['2026-12-08', 'none'],
    ]);
    const stats = rangeStats(days);
    expect(stats).toMatchObject({ loggedDays: 1, missingDays: 3 });
    expect(stats.avgKcal).toBeCloseTo(196.48, 2);
    expect(rangeStats(days.filter((d) => d.status === 'none')).avgKcal).toBeUndefined();
  });
});

describe('reaction exposure window (audit 05)', () => {
  const at = '2026-12-08T18:00:00.000Z';
  const e = (minsBefore: number, who: 'baby' | 'mom' = 'baby') =>
    ({ _id: String(minsBefore), who, kind: 'meal', time: new Date(new Date(at).getTime() - minsBefore * 60000).toISOString(), items: [], fractionEaten: 1, totalKcal: 0, allergens: [] }) as Entry;
  it('shows a food 30 minutes before onset as outside a 2 to 48 hour window, not hidden', () => {
    const x = classifyExposures([e(30), e(180, 'mom'), e(49 * 60), e(-10)], at, { min: 2, max: 48 });
    expect(x.map((v) => [v.entry._id, v.inWindow, v.tooRecent])).toEqual([
      ['30', false, true],
      ['180', true, false],
    ]);
  });
  it('includes the boundaries', () => {
    const x = classifyExposures([e(120), e(48 * 60)], at, { min: 2, max: 48 });
    expect(x.every((v) => v.inWindow)).toBe(true);
  });
});

describe('growth (audit 18)', () => {
  it('gives no change from a single weigh-in', () => {
    expect(weightChanges([{ _id: 'a', date: '2026-12-06', weightKg: 6.9 }])).toEqual([]);
  });
  it('gives grams per day between two weigh-ins', () => {
    const [c] = weightChanges([{ _id: 'b', date: '2026-12-13', weightKg: 7.04 }, { _id: 'a', date: '2026-12-06', weightKg: 6.9 }, { _id: 'c', date: '2026-12-10', lengthCm: 70 }]);
    expect(c).toMatchObject({ from: '2026-12-06', to: '2026-12-13', days: 7 });
    expect(c.gramsPerDay).toBeCloseTo(20, 6);
  });
});

describe('ageText', () => {
  it.each([
    ['2026-01-27', '2026-12-08', '10 months, 11 days'],
    ['2026-12-08', '2026-12-08', '0 days'],
    ['2026-11-08', '2026-12-08', '1 month'],
    ['2026-01-31', '2026-03-01', '1 month, 1 day'],
  ])('%s at %s', (born, at, text) => {
    expect(ageText(born, new Date(at + 'T12:00:00'))).toBe(text);
  });
});

describe('calories per pouch or container, with no weight on the label', () => {
  // "120 kcal per 1 pouch (128 mL)": no grams anywhere on the package
  const pouch = { _id: 'p', name: 'Veggie beef pouch', aliases: [], source: 'custom', kcalPer100g: 0, noWeightBasis: true, gramsPer: {}, allergens: ['wheat', 'gluten'], perUnit: { unit: 'pouch', kcal: 120, ml: 128 } } as Food;
  it('one pouch is exactly the label value, and half a pouch is half', () => {
    expect(kcalFor(pouch, 1, 'pouch').kcal).toBe(120);
    expect(kcalFor(pouch, 0.5, 'pouch').kcal).toBe(60);
    const r = computeEntry(meal({ items: [{ foodId: 'p', foodName: pouch.name, qty: 1, unit: 'pouch' }], groups: [{ kind: 'bowl', fraction: 0.5 }] }), [pouch]);
    expect(r.problems).toEqual([]);
    expect(r.entry.totalKcal).toBe(60);
    expect(r.entry.kcalStatus).toBe('complete');
    expect(r.entry.items[0].grams).toBeUndefined();
  });
  it('spoons and ml are a share of the pouch volume', () => {
    expect(kcalFor(pouch, 64, 'ml').kcal).toBeCloseTo(60, 9);
    expect(kcalFor(pouch, 2, 'tbsp').kcal).toBeCloseTo((120 * 2 * 14.787) / 128, 9);
  });
  it('grams stay unknown: the stored 0 per 100 g is never used and no weight is invented', () => {
    expect(kcalFor(pouch, 50, 'g').kcal).toBeUndefined();
    expect(weightPromptUnit(pouch, 'g')).toBe('pouch');
    const r = computeEntry(meal({ items: [{ foodId: 'p', foodName: pouch.name, qty: 50, unit: 'g' }], acknowledgeUnknown: true }), [pouch]);
    expect(r.entry.kcalStatus).toBe('unknown');
  });
  it('without a volume, only the pouch itself can be logged', () => {
    const noMl = { ...pouch, perUnit: { unit: 'pouch', kcal: 120 } } as Food;
    expect(kcalFor(noMl, 1, 'pouch').kcal).toBe(120);
    expect(kcalFor(noMl, 2, 'tbsp').kcal).toBeUndefined();
  });
  it('once the pouch is weighed, grams work too and the pouch total does not change', () => {
    const weighed = { ...pouch, gramsPer: { pouch: 125 } } as Food;
    expect(kcalFor(weighed, 1, 'pouch').kcal).toBeCloseTo(120, 9);
    expect(kcalFor(weighed, 50, 'g').kcal).toBeCloseTo(48, 9);
  });
  it('a label per 2 tbsp with no weight converts between volume units only', () => {
    const pb = { ...pouch, perUnit: { unit: 'tbsp', kcal: 95 } } as Food;
    expect(kcalFor(pb, 2, 'tbsp').kcal).toBe(190);
    expect(kcalFor(pb, 3, 'tsp').kcal).toBeCloseTo((95 * 3 * 4.929) / 14.787, 9);
    expect(kcalFor(pb, 10, 'g').kcal).toBeUndefined();
  });
  it('explains itself and keeps the logged value when the food changes later', () => {
    const first = computeEntry(meal({ items: [{ foodId: 'p', foodName: pouch.name, qty: 4, unit: 'tbsp' }] }), [pouch]);
    const it0 = first.entry.items[0];
    const steps = explainKcal(it0.basis!, 4, 'tbsp').steps.join(' | ');
    expect(steps).toContain('ml per pouch');
    expect(steps).toContain('120 kcal per pouch');
    const later = computeEntry(meal({ items: [{ foodId: 'p', foodName: pouch.name, qty: 4, unit: 'tbsp' }], notes: 'x' }), [{ ...pouch, perUnit: { unit: 'pouch', kcal: 200, ml: 128 } } as Food], asEntry(first));
    expect(later.entry.totalKcal).toBeCloseTo(first.entry.totalKcal, 9);
  });
  it('a shortened name finds the food, but not when it fits two foods equally', () => {
    const one = [...foods, pouch];
    expect(resolveLines(parseMealText('1 pouch veggie beef'), one)[0].food?.name).toBe('Veggie beef pouch');
    const two = [...one, { ...pouch, _id: 'q', name: 'Veggie beef barley' } as Food];
    expect(resolveLines(parseMealText('1 pouch veggie beef pouch'), two)[0].food?._id).toBe('p');
    const three = [...foods, { ...pouch, name: 'Veggie beef bolognese pouch' } as Food, { ...pouch, _id: 'q', name: 'Veggie beef barley pouch' } as Food];
    expect(resolveLines(parseMealText('1 pouch veggie beef'), three)[0].problem).toBe('no_food');
  });
});

describe('scanned product to label values', () => {
  it('reads printed serving sizes without mixing up ml and g', () => {
    expect(parseServingText('1 pouch (128 mL)')).toEqual({ household: { qty: 1, unit: 'pouch' }, ml: 128 });
    expect(parseServingText('2 tbsp (32 g)')).toEqual({ household: { qty: 2, unit: 'tbsp' }, grams: 32 });
    expect(parseServingText('128 ml')).toEqual({ ml: 128 });
    expect(parseServingText('1/4 cup (15 g)')).toEqual({ household: { qty: 0.25, unit: 'cup' }, grams: 15 });
    expect(parseServingText(undefined)).toEqual({});
  });
  it('a pouch with calories per serving and a volume becomes "120 kcal per 1 pouch, 128 ml"', () => {
    expect(productLabel({ kcalPerServing: 120, servingMl: 128, servingText: '1 pouch (128 mL)' })).toEqual({ kcal: 120, qty: 1, unit: 'pouch', ml: 128 });
    expect(productLabel({ kcalPerServing: 120, servingMl: 128, servingText: '128 ml' })).toEqual({ kcal: 120, qty: 1, unit: 'serving', ml: 128 });
  });
  it('per 100 ml and a serving in ml give the serving exactly', () => {
    expect(productLabel({ kcalPer100ml: 93.75, servingMl: 128, servingText: '1 pouch (128 ml)' })?.kcal).toBeCloseTo(120, 9);
  });
  it('a weight stays a weight', () => {
    expect(productLabel({ kcalPerServing: 190, servingGrams: 32, servingText: '2 tbsp (32 g)' })).toEqual({ kcal: 190, qty: 2, unit: 'tbsp', grams: 32 });
    expect(productLabel({ kcalPerServing: 60, servingGrams: 15 })).toEqual({ kcal: 60, qty: 15, unit: 'g' });
  });
  it('gives nothing when only a per-100 g figure is known', () => {
    expect(productLabel({ servingText: '1 pouch (128 mL)' })).toBeUndefined();
  });
});

describe('serving text as printed on Canadian labels', () => {
  it('reads "Per 1 pouch (128 mL)" as one pouch of 128 ml, not a generic serving and not grams', () => {
    expect(parseServingText('Per 1 pouch (128 mL)')).toEqual({ household: { qty: 1, unit: 'pouch' }, ml: 128 });
    expect(productLabel({ kcalPerServing: 120, servingMl: 128, servingText: 'Per 1 pouch (128 mL)' })).toEqual({ kcal: 120, qty: 1, unit: 'pouch', ml: 128 });
  });
  it('reads "Serving size: 2 tbsp (32 g)"', () => {
    expect(parseServingText('Serving size: 2 tbsp (32 g)')).toEqual({ household: { qty: 2, unit: 'tbsp' }, grams: 32 });
  });
});

describe('own formula before the starter formula', () => {
  const builtin = BUILTIN_FOODS.map((f, i) => ({ ...f, _id: `b${i}` })) as unknown as Food[];
  const mixed = { _id: 'm1', name: 'Modilac Rice Infant Formula, mixed', aliases: [], source: 'label', kcalPer100g: 68, density: 1, gramsPer: {}, allergens: ['soy', 'corn'], category: 'formula', prep: 'prepared' } as unknown as Food;
  const powder = { _id: 'm2', name: 'Modilac Rice Infant Formula', aliases: [], source: 'label', kcalPer100g: 504, gramsPer: {}, allergens: ['soy', 'corn'], category: 'formula', prep: 'powder' } as unknown as Food;

  it('"60 ml formula" uses the family\'s own mixed formula and its allergens, not the starter one', () => {
    const [l] = resolveLines(parseMealText('60 ml formula'), [...builtin, mixed, powder]);
    expect(l.food?._id).toBe('m1');
    expect(l.kcal).toBeCloseTo(40.8, 6);
    expect(l.allergens).toEqual(['soy', 'corn']);
  });
  it('spoons of formula still ask prepared or powder: it is not guessed', () => {
    const [l] = resolveLines(parseMealText('4 tbsp formula'), [...builtin, mixed, powder]);
    expect(l.problem).toBe('needs_prep');
  });
  it('4 tbsp of the mixed formula is 40 kcal', () => {
    expect(kcalFor(mixed, 4, 'tbsp').kcal).toBeCloseTo(4 * 14.787 * 0.68, 3);
  });
  it('with no own formula the starter one is still used', () => {
    const [l] = resolveLines(parseMealText('60 ml formula'), builtin);
    expect(l.food?.name).toBe('Formula, mixed');
  });
});

describe('standing answer: spoons of formula are already mixed', () => {
  const builtin = BUILTIN_FOODS.map((f, i) => ({ ...f, _id: `b${i}` })) as unknown as Food[];
  const mixed = { _id: 'm1', name: 'Modilac Rice Infant Formula, mixed', aliases: [], source: 'label', kcalPer100g: 68, density: 1, gramsPer: {}, allergens: ['soy', 'corn'], category: 'formula', prep: 'prepared' } as unknown as Food;
  const powder = { _id: 'm2', name: 'Modilac Rice Infant Formula', aliases: [], source: 'label', kcalPer100g: 504, gramsPer: {}, allergens: ['soy', 'corn'], category: 'formula', prep: 'powder' } as unknown as Food;
  const foods = [...builtin, mixed, powder];
  const on = { formulaSpoons: 'prepared' as const };

  it('"4 tbsp formula" is the mixed formula, 40 kcal, without asking', () => {
    const [l] = resolveLines(parseMealText('4 tbsp formula'), foods, {}, on);
    expect(l.problem).toBeUndefined();
    expect(l.food?._id).toBe('m1');
    expect(l.kcal).toBeCloseTo(4 * 14.787 * 0.68, 3);
  });
  it('teaspoons and cups too', () => {
    expect(formulaIntent('formula', 'tsp', 'prepared')).toBe('prepared');
    expect(formulaIntent('formula', 'cup', 'prepared')).toBe('prepared');
  });
  it('powder is still powder when the line says so or uses scoops', () => {
    expect(resolveLines(parseMealText('1 tbsp formula powder'), foods, {}, on)[0].food?._id).toBe('m2');
    expect(formulaIntent('formula', 'scoop', 'prepared')).toBe('powder');
  });
  it('grams of formula still ask: a weight is not a spoon of liquid', () => {
    expect(resolveLines(parseMealText('10 g formula'), foods, {}, on)[0].problem).toBe('needs_prep');
  });
  it('off by default: spoons ask', () => {
    expect(resolveLines(parseMealText('4 tbsp formula'), foods)[0].problem).toBe('needs_prep');
    expect(resolveLines(parseMealText('4 tbsp formula'), foods, {}, { formulaSpoons: 'ask' })[0].problem).toBe('needs_prep');
  });
  it('other foods are untouched', () => {
    expect(resolveLines(parseMealText('1 tbsp banana puree'), foods, {}, on)[0].food?.name).toBe('Banana puree');
  });
});
