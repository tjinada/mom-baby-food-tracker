import { describe, expect, it } from 'vitest';
import { productLabel } from '@mbft/shared';
import { mapOffProduct } from '../src/modules/foods/barcode.service.js';

// Pure mapping: no database or network needed.
describe('Open Food Facts product mapping', () => {
  it('keeps a serving in ml as a volume and never as grams', () => {
    const p = mapOffProduct('0628619300030', {
      product_name: 'Veggie Beef Bolognese & Pasta',
      brands: 'Baby Gourmet',
      serving_size: '1 pouch (128 ml)',
      serving_quantity: 128,
      serving_quantity_unit: 'ml',
      allergens_tags: ['en:gluten'],
      nutriments: { 'energy-kcal_100g': 93.75, 'energy-kcal_serving': 120 },
    });
    expect(p.servingGrams).toBeUndefined();
    expect(p.servingMl).toBe(128);
    expect(p.kcalPer100g).toBeUndefined();
    expect(p.kcalPer100ml).toBe(93.8);
    expect(p.kcalPerServing).toBe(120);
    expect(p.allergens).toEqual(expect.arrayContaining(['gluten', 'wheat']));
    expect(productLabel(p)).toEqual({ kcal: 120, qty: 1, unit: 'pouch', ml: 128 });
  });
  it('works out the unit from the serving text when the unit field is missing', () => {
    const p = mapOffProduct('1', { product_name: 'Pouch', serving_size: '128 ml', serving_quantity: '128', nutriments: { 'energy-kcal_serving': 120 } });
    expect(p.servingMl).toBe(128);
    expect(p.servingGrams).toBeUndefined();
    expect(p.kcalPer100ml).toBe(93.8);
  });
  it('a serving in grams still gives per 100 g', () => {
    const p = mapOffProduct('2', { product_name: 'Almond butter', serving_size: '2 tbsp (32 g)', serving_quantity: 32, serving_quantity_unit: 'g', nutriments: { 'energy-kcal_serving': 200 } });
    expect(p.servingGrams).toBe(32);
    expect(p.kcalPer100g).toBe(625);
    expect(productLabel(p)).toEqual({ kcal: 200, qty: 2, unit: 'tbsp', grams: 32 });
  });
  it('a serving with no recognisable unit is neither grams nor ml', () => {
    const p = mapOffProduct('3', { product_name: 'Thing', serving_size: '1 pouch', serving_quantity: 128, nutriments: { 'energy-kcal_100g': 100 } });
    expect(p.servingGrams).toBeUndefined();
    expect(p.servingMl).toBeUndefined();
    expect(p.kcalPer100g).toBe(100);
  });
});
