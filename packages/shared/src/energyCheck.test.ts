import { describe, expect, it } from 'vitest';
import { readUsdaEnergy, reviewEnergy } from './energyCheck.js';

// Shapes copied from USDA FoodData Central answers. Values for the first fixture are the real "OATMEAL, Billion Bay"
// record (fdcId 1995469) as read on 2026-12-11: USDA itself files 1578 under Energy, unit kcal.
const billionBay = [
  { nutrient: { id: 1008, number: '208', unitName: 'kcal' }, amount: 1578 },
  { nutrient: { id: 1004, number: '204', unitName: 'g' }, amount: 6.67 },
  { nutrient: { id: 1005, number: '205', unitName: 'g' }, amount: 66.67 },
];

describe('readUsdaEnergy', () => {
  it('reads kcal only when the unit says kcal (detail shape)', () => {
    expect(readUsdaEnergy(billionBay)).toMatchObject({ kcalPer100: 1578, kcalNutrientId: 1008, fatG: 6.67, carbG: 66.67 });
  });
  it('reads the search shape, with both kJ and kcal present', () => {
    const e = readUsdaEnergy([
      { nutrientId: 1062, nutrientNumber: '268', unitName: 'kJ', value: 1120 },
      { nutrientId: 1008, nutrientNumber: '208', unitName: 'KCAL', value: 269 },
    ]);
    expect(e.kcalPer100).toBe(269);
    expect(e.kjPer100).toBe(1120);
  });
  it('kJ only: no kcal value is invented by the reader', () => {
    const e = readUsdaEnergy([{ nutrientId: 1062, unitName: 'kJ', value: 1580 }]);
    expect(e.kcalPer100).toBeUndefined();
    expect(e.kjPer100).toBe(1580);
  });
  it('an energy entry filed as 1008 but labelled kJ is kJ, not kcal', () => {
    const e = readUsdaEnergy([{ nutrientId: 1008, unitName: 'kJ', value: 1580 }]);
    expect(e.kcalPer100).toBeUndefined();
    expect(e.kjPer100).toBe(1580);
  });
  it('an energy entry with no unit is ignored', () => {
    expect(readUsdaEnergy([{ nutrientId: 1008, value: 380 }]).kcalPer100).toBeUndefined();
  });
  it('falls back to Atwater energy when 1008 is absent', () => {
    expect(readUsdaEnergy([{ nutrient: { id: 2047, unitName: 'kcal' }, amount: 371 }])).toMatchObject({ kcalPer100: 371, kcalNutrientId: 2047 });
  });
  it('duplicate kcal entries: the first labelled 1008 wins and nothing is added up', () => {
    expect(readUsdaEnergy([{ nutrientId: 1008, unitName: 'KCAL', value: 380 }, { nutrientId: 1008, unitName: 'KCAL', value: 95 }]).kcalPer100).toBe(380);
  });
  it('missing energy stays missing', () => {
    expect(readUsdaEnergy([{ nutrientId: 1004, unitName: 'G', value: 3 }]).kcalPer100).toBeUndefined();
  });
});

describe('reviewEnergy', () => {
  it('flags the Billion Bay value as impossible and does not correct it', () => {
    const r = reviewEnergy(readUsdaEnergy(billionBay));
    expect(r.kcalPer100).toBe(1578);
    expect(r.needsReview).toBe(true);
    expect(r.flags.map((f) => f.code)).toEqual(['impossible']);
  });
  it('passes an ordinary value', () => {
    const r = reviewEnergy({ kcalPer100: 378, fatG: 6.7, carbG: 66.7, proteinG: 13.3 });
    expect(r.flags).toEqual([]);
    expect(r.needsReview).toBe(false);
  });
  it('passes a pure fat at 884 and a food at exactly 900', () => {
    expect(reviewEnergy({ kcalPer100: 884, fatG: 100, carbG: 0, proteinG: 0 }).needsReview).toBe(false);
    expect(reviewEnergy({ kcalPer100: 900 }).needsReview).toBe(false);
  });
  it('kJ only: converts with the standard factor and says so, without blocking', () => {
    const r = reviewEnergy({ kjPer100: 1580 });
    expect(r.kcalPer100).toBeCloseTo(377.63, 2);
    expect(r.flags.map((f) => f.code)).toEqual(['from_kj']);
    expect(r.needsReview).toBe(false);
  });
  it('kcal and kJ that disagree are flagged', () => {
    const r = reviewEnergy({ kcalPer100: 380, kjPer100: 380 });
    expect(r.flags.map((f) => f.code)).toContain('kj_mismatch');
    expect(r.needsReview).toBe(true);
  });
  it('kcal and kJ that agree are not flagged', () => {
    expect(reviewEnergy({ kcalPer100: 269, kjPer100: 1120 }).flags).toEqual([]);
  });
  it('missing energy needs review and gives no number', () => {
    const r = reviewEnergy({ fatG: 3 });
    expect(r.kcalPer100).toBeUndefined();
    expect(r.flags.map((f) => f.code)).toEqual(['missing']);
  });
  it('energy far above what the macronutrients allow is flagged (per-serving value filed as per 100 g)', () => {
    const r = reviewEnergy({ kcalPer100: 600, fatG: 2, carbG: 20, proteinG: 3 });
    expect(r.flags.map((f) => f.code)).toEqual(['macro_mismatch']);
  });
  it('energy far below the macronutrients is flagged even when one macro is missing', () => {
    expect(reviewEnergy({ kcalPer100: 60, fatG: 7, carbG: 67 }).flags.map((f) => f.code)).toEqual(['macro_mismatch']);
  });
  it('does not flag "too high" when a macro is missing, and tolerates fibre and rounding', () => {
    expect(reviewEnergy({ kcalPer100: 380, fatG: 6.67, carbG: 66.67 }).flags).toEqual([]);
    expect(reviewEnergy({ kcalPer100: 56, fatG: 1, carbG: 10, proteinG: 2 }).flags).toEqual([]);
    expect(reviewEnergy({ kcalPer100: 20, fatG: 0, carbG: 0, proteinG: 0 }).flags).toEqual([]);
  });
});
