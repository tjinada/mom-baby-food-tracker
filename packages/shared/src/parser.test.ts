import { describe, expect, it } from 'vitest';
import { parseIngredient, parseMealText } from './parser.js';
import { guessAllergens } from './allergens.js';
import { resolveLines } from './calories.js';
import { BUILTIN_FOODS } from './builtinFoods.js';

const foods = BUILTIN_FOODS.map((f, i) => ({ ...f, _id: String(i) }));

describe('parseIngredient', () => {
  it.each([
    ['3 tbsp barley pouch', 3, 'tbsp', 'barley pouch', undefined],
    ['½ tbsp almond butter', 0.5, 'tbsp', 'almond butter', undefined],
    ['3.5 tbsp formula', 3.5, 'tbsp', 'formula', undefined],
    ['Snack 1tbsp banana puree', 1, 'tbsp', 'banana puree', 'Snack'],
    ['1 1/2 cups of rice', 1.5, 'cup', 'rice', undefined],
    ['1½ tsp olive oil', 1.5, 'tsp', 'olive oil', undefined],
    ['2 scoops formula powder', 2, 'scoop', 'formula powder', undefined],
    ['120 ml breast milk', 120, 'ml', 'breast milk', undefined],
    ['Breakfast: 1 tbsp rice cereal', 1, 'tbsp', 'rice cereal', 'Breakfast'],
  ])('%s', (text, qty, unit, food, label) => {
    const p = parseIngredient(text)!;
    expect(p.qty).toBeCloseTo(qty as number);
    expect(p.unit).toBe(unit);
    expect(p.foodText).toBe(food);
    expect(p.label).toBe(label);
  });

  it('assumes a serving when no unit is written', () => {
    const p = parseIngredient('2 bananas')!;
    expect(p).toMatchObject({ qty: 2, unit: 'serving', unitAssumed: true, foodText: 'bananas' });
  });

  it('does not treat a food starting with T as a unit', () => {
    expect(parseIngredient('1 tofu cube')!.foodText).toBe('tofu cube');
  });
});

describe('parseMealText', () => {
  it('splits "x with y" into two ingredients', () => {
    const lines = parseMealText('3 tbsp barley pouch\n½ tbsp almond butter with ½ tbsp water');
    expect(lines.map((l) => [l.qty, l.unit, l.foodText])).toEqual([
      [3, 'tbsp', 'barley pouch'],
      [0.5, 'tbsp', 'almond butter'],
      [0.5, 'tbsp', 'water'],
    ]);
  });

  it('parses the morning bowl and works out calories', () => {
    const text = '1 tbsp rice cereal\n3.5 tbsp prepared formula\n1 tbsp almond butter\n1 tbsp water\n1 tbsp banana puree';
    const resolved = resolveLines(parseMealText(text), foods);
    expect(resolved.map((r) => r.food?.name)).toEqual([
      'Rice cereal, infant, dry',
      'Formula, mixed',
      'Almond butter',
      'Water',
      'Banana puree',
    ]);
    expect(resolved.every((r) => r.kcal !== undefined)).toBe(true);
    expect(resolved[3].kcal).toBe(0);
    expect(resolved[2].kcal).toBeCloseTo(98.2, 0);
    expect(resolved[2].allergens).toContain('tree_nut');
  });
});

describe('guessAllergens', () => {
  it.each([
    ['Tofu stir fry', ['soy']],
    ['Almond butter', ['tree_nut']],
    ['Cheese toast', ['dairy', 'wheat', 'gluten']],
    ['Breast milk', []],
    ['Peanut butter', ['peanut']],
    ['Soy sauce noodles', ['soy', 'wheat', 'gluten']],
    ['tofu stir fry with soy sauce', ['soy', 'wheat', 'gluten']],
    ['oat milk latte', []],
    ['latte', ['dairy']],
    ['cheese pizza', ['dairy', 'wheat', 'gluten']],
    ['pad thai with shrimp', ['peanut', 'shellfish']],
    ['rice cakes', []],
    ['breast milk', []],
    ['almond butter', ['tree_nut']],
  ])('%s', (name, expected) => {
    expect(guessAllergens(name).sort()).toEqual([...expected].sort());
  });
});

describe('name before amount', () => {
  it.each([
    ['Breast milk 100ml', 100, 'ml', 'Breast milk'],
    ['Breast milk 4 oz', 4, 'oz', 'Breast milk'],
    ['pumped breast milk: 90 ml', 90, 'ml', 'pumped breast milk'],
    ['banana 1', 1, 'serving', 'banana'],
  ])('%s', (text, qty, unit, food) => {
    const [l] = parseMealText(text);
    expect(l).toMatchObject({ qty, unit, foodText: food });
    expect(l.label).toBeUndefined();
  });
  it('still treats a leading word as a label', () => {
    expect(parseMealText('Snack 1tbsp mystery mash')[0]).toMatchObject({ label: 'Snack', foodText: 'mystery mash' });
  });
});
