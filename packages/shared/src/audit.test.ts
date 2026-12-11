import { describe, expect, it } from 'vitest';
import { allergenCertainty, allergenCertaintyText, itemAllergenStatus } from './allergens.js';
import { computeEntry } from './engine.js';
import { VOLUME_ML, type Entry, type Food } from './types.js';

const food = (f: Partial<Food> & Pick<Food, '_id' | 'name' | 'kcalPer100g'>): Food => ({ aliases: [], source: 'custom', gramsPer: {}, allergens: [], ...f }) as Food;

// The audit's breakfast, with made-up label values (isolated fixtures, not the family's foods)
const oatmeal = food({ _id: 'oat', name: 'Infant oatmeal cereal', kcalPer100g: 400, gramsPer: { tbsp: 3.75 }, allergens: ['gluten'], allergensReviewed: true });
const formula = food({ _id: 'frm', name: 'Prepared formula', kcalPer100g: 68, density: 1, category: 'formula', prep: 'prepared', allergens: ['dairy'], allergensReviewed: true });
const pear = food({ _id: 'pear', name: 'Pear puree', kcalPer100g: 50, gramsPer: { tbsp: 15 } });
const almond = food({ _id: 'alm', name: 'Almond butter', kcalPer100g: 614, gramsPer: { tbsp: 16, tsp: 5.33 }, allergens: ['tree_nut'] });
const foods = [oatmeal, formula, pear, almond];

const breakfast = (extra: Record<string, unknown> = {}) => ({
  who: 'baby' as const,
  kind: 'meal' as const,
  time: '2026-12-10T13:15:00.000Z',
  groups: [{ kind: 'bowl' as const, fraction: 1, prepared: { qty: 6, unit: 'tbsp' as const }, eaten: { qty: 4, unit: 'tbsp' as const } }],
  items: [
    { raw: '1 tbsp infant oatmeal cereal', foodId: 'oat', foodName: 'Infant oatmeal cereal', qty: 1, unit: 'tbsp' as const },
    { raw: '3 tbsp prepared formula', foodId: 'frm', foodName: 'Prepared formula', qty: 3, unit: 'tbsp' as const },
    { raw: '2 tbsp pear puree', foodId: 'pear', foodName: 'Pear puree', qty: 2, unit: 'tbsp' as const },
    { raw: '0.25 tsp almond butter', foodId: 'alm', foodName: 'Almond butter', qty: 0.25, unit: 'tsp' as const },
  ],
  ...extra,
});

describe('G01: the audit breakfast, traced end to end', () => {
  const { entry, problems } = computeEntry(breakfast(), foods);
  const oat = (1 * 3.75 * 400) / 100;
  const frm = (3 * VOLUME_ML.tbsp! * 1 * 68) / 100;
  const pr = (2 * 15 * 50) / 100;
  const alm = (0.25 * 5.33 * 614) / 100;
  const whole = oat + frm + pr + alm;

  it('has no problems and every line is known', () => {
    expect(problems).toEqual([]);
    expect(entry.kcalStatus).toBe('complete');
    expect(entry.unknownCount).toBe(0);
  });
  it('whole bowl is the lines added up at full precision', () => {
    expect(entry.wholeKcal).toBeCloseTo(whole, 10);
  });
  it('the share eaten is exactly 4/6, not a rounded 0.67', () => {
    expect(entry.groups?.[0].fraction).toBe(4 / 6);
    expect(entry.totalKcal).toBeCloseTo((whole * 4) / 6, 10);
    expect(Math.abs(entry.totalKcal - whole * 0.67)).toBeGreaterThan(0.1);
  });
  it('the measured 6 tbsp is used, not the 6.08 tbsp the ingredients add up to', () => {
    expect(entry.groups?.[0].prepared).toEqual({ qty: 6, unit: 'tbsp' });
  });
  it('formula mixed into the bowl is counted under formula, the rest under solids', () => {
    expect(entry.kcalBy?.formula).toBeCloseTo((frm * 4) / 6, 10);
    expect(entry.kcalBy?.solid).toBeCloseTo(((oat + pr + alm) * 4) / 6, 10);
    expect(entry.kcalBy?.breast_milk).toBe(0);
  });
  it('a spoon of liquid uses 14.787 ml per tbsp (US measuring spoon), not 15', () => {
    expect(VOLUME_ML.tbsp).toBe(14.787);
    expect(VOLUME_ML.tsp).toBe(4.929);
  });
  it('eating more than was prepared is refused, with no calories invented', () => {
    const r = computeEntry(breakfast({ groups: [{ kind: 'bowl', fraction: 1, prepared: { qty: 6, unit: 'tbsp' }, eaten: { qty: 7, unit: 'tbsp' } }] }), foods);
    expect(r.problems.map((p) => p.code)).toContain('eaten_over_prepared');
  });
  it('an ingredient with no calories stays unknown and adds nothing', () => {
    const r = computeEntry({ ...breakfast(), acknowledgeUnknown: true, items: [...breakfast().items, { raw: '1 tbsp mystery', foodName: 'mystery', qty: 1, unit: 'tbsp' as const }] }, foods);
    expect(r.entry.unknownCount).toBe(1);
    expect(r.entry.kcalStatus).toBe('partial');
    expect(r.entry.totalKcal).toBeCloseTo((whole * 4) / 6, 10);
  });
});

describe('G01: logged entries are snapshots', () => {
  const logged = { ...computeEntry(breakfast(), foods).entry, _id: 'e1' } as Entry;
  it('editing the food master later does not change an unchanged logged line', () => {
    const changed = foods.map((f) => (f._id === 'oat' ? { ...f, kcalPer100g: 999 } : f));
    const again = computeEntry(breakfast(), changed, logged).entry;
    expect(again.totalKcal).toBeCloseTo(logged.totalKcal, 10);
    expect(again.items[0].basis?.kcalPer100g).toBe(400);
  });
  it('a new entry from the same lines uses the foods as they are now', () => {
    const changed = foods.map((f) => (f._id === 'oat' ? { ...f, kcalPer100g: 200 } : f));
    expect(computeEntry(breakfast(), changed).entry.items[0].kcal).toBeCloseTo(7.5, 10);
  });
});

describe('R04: allergen certainty is recorded when logged', () => {
  const { entry } = computeEntry(breakfast(), foods);
  it('a food whose tags were checked gives a checked line, others a guess', () => {
    expect(entry.items.map((i) => i.allergenStatus)).toEqual(['checked', 'checked', 'guessed', 'guessed']);
  });
  it('the summary separates checked from suggested', () => {
    const c = allergenCertainty(entry.items);
    expect([...c.checked].sort()).toEqual(['dairy', 'gluten']);
    expect(c.suggested).toEqual(['tree_nut']);
    expect(c.uncheckedEmptyLines).toBe(1); // pear: nothing found, never checked
    expect(allergenCertaintyText(c, (a) => a)).toBe('Checked: gluten, dairy. Suggested, not checked: tree_nut');
  });
  it('checking the food later does not turn the old guess into a checked record', () => {
    const logged = { ...entry, _id: 'e1' } as Entry;
    const later = foods.map((f) => (f._id === 'alm' ? { ...f, allergensReviewed: true } : f));
    const edited = computeEntry(breakfast({ notes: 'edited' }), later, logged).entry;
    expect(edited.items[3].allergenStatus).toBe('guessed');
    // A brand new meal does get the food's current status
    expect(computeEntry(breakfast(), later).entry.items[3].allergenStatus).toBe('checked');
  });
  it('a line reviewed in the form is checked; "not sure" stays unsure', () => {
    const mom = computeEntry(
      {
        who: 'mom',
        kind: 'meal',
        time: '2026-12-10T17:30:00.000Z',
        items: [
          { raw: 'tofu stir fry', foodName: 'tofu stir fry', qty: 1, unit: 'serving', allergens: ['soy'] },
          { raw: 'toast with butter', foodName: 'toast with butter', qty: 1, unit: 'serving', allergens: ['dairy'], allergensReviewed: true },
          { raw: 'mystery stew', foodName: 'mystery stew', qty: 1, unit: 'serving', allergens: [], allergensUnsure: true },
          { raw: 'apple', foodName: 'apple', qty: 1, unit: 'serving', allergens: [], allergensReviewed: true },
        ],
      },
      foods
    ).entry;
    expect(mom.items.map((i) => i.allergenStatus)).toEqual(['guessed', 'checked', 'unsure', 'checked']);
    const c = allergenCertainty(mom.items);
    expect(c).toMatchObject({ checked: ['dairy'], suggested: ['soy'], unsureLines: 1, checkedEmptyLines: 1, uncheckedEmptyLines: 0 });
  });
  it('an entry logged before status was recorded stays "not recorded" and counts as not checked', () => {
    const old = { allergens: ['soy' as const] };
    expect(itemAllergenStatus(old)).toBe('not_recorded');
    expect(allergenCertainty([old])).toMatchObject({ checked: [], suggested: ['soy'] });
  });
  it('checked with no tags is different from nothing found and never checked', () => {
    expect(allergenCertaintyText(allergenCertainty([{ allergens: [], allergenStatus: 'checked' }]), (a) => a)).toBe('No allergens, checked');
    expect(allergenCertaintyText(allergenCertainty([{ allergens: [], allergenStatus: 'guessed' }]), (a) => a)).toBe('None found, not checked');
  });
});
