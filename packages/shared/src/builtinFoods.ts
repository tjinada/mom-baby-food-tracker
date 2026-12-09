import type { FoodInput } from './types.js';

/**
 * Starter foods so common baby meals work on day one. Values are typical
 * approximations (USDA-style per 100 g). Edit any of them in the Foods screen
 * to match your exact product labels, or replace them with a USDA lookup.
 */
const NOTE = 'Typical value. Edit to match your product label.';

export const BUILTIN_FOODS: FoodInput[] = [
  { name: 'Water', aliases: ['tap water', 'boiled water'], source: 'builtin', kcalPer100g: 0, density: 1, gramsPer: {}, allergens: [] },
  { name: 'Breast milk', aliases: ['breastmilk', 'expressed milk', 'pumped milk', 'bm', 'ebm'], source: 'builtin', kcalPer100g: 70, density: 1.03, gramsPer: {}, allergens: [], category: 'breast_milk', notes: 'Typical value for mature breast milk. Real milk varies from feed to feed.' },
  { name: 'Formula, mixed', aliases: ['formula', 'mixed formula', 'prepared formula', 'formula liquid', 'formula made'], source: 'builtin', kcalPer100g: 67, density: 1, gramsPer: {}, allergens: ['dairy'], category: 'formula', prep: 'prepared', notes: 'Prepared formula (powder already mixed with water). ' + NOTE },
  { name: 'Formula powder', aliases: ['formula powder', 'powdered formula', 'dry formula', 'formula scoop'], source: 'builtin', kcalPer100g: 510, density: 0.55, gramsPer: { scoop: 8.7, tbsp: 8 }, allergens: ['dairy'], category: 'formula', prep: 'powder', notes: 'Dry powder. Set kcal and scoop size from your tin. ' + NOTE },
  { name: 'Rice cereal, infant, dry', aliases: ['rice cereal', 'baby rice cereal', 'infant rice cereal'], source: 'builtin', kcalPer100g: 400, gramsPer: { tbsp: 3.75 }, allergens: [], notes: NOTE },
  { name: 'Barley cereal, infant, dry', aliases: ['barley cereal', 'baby barley cereal'], source: 'builtin', kcalPer100g: 390, gramsPer: { tbsp: 3.75 }, allergens: ['gluten'], notes: NOTE },
  { name: 'Oat cereal, infant, dry', aliases: ['oat cereal', 'oatmeal cereal', 'baby oatmeal', 'infant oatmeal'], source: 'builtin', kcalPer100g: 400, gramsPer: { tbsp: 3.75 }, allergens: [], notes: NOTE },
  { name: 'Barley pouch (fruit and grain puree)', aliases: ['barley pouch', 'barley puree'], source: 'builtin', kcalPer100g: 75, density: 1.05, gramsPer: { pouch: 113 }, allergens: ['gluten'], notes: 'Pouches vary a lot. ' + NOTE },
  { name: 'Almond butter', aliases: ['almond paste'], source: 'builtin', kcalPer100g: 614, gramsPer: { tbsp: 16, tsp: 5.3 }, allergens: ['tree_nut'], notes: NOTE },
  { name: 'Peanut butter', aliases: ['pb'], source: 'builtin', kcalPer100g: 588, gramsPer: { tbsp: 16, tsp: 5.3 }, allergens: ['peanut'], notes: NOTE },
  { name: 'Banana puree', aliases: ['mashed banana', 'banana mash', 'banana puree pouch'], source: 'builtin', kcalPer100g: 89, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Banana', aliases: ['bananas'], source: 'builtin', kcalPer100g: 89, gramsPer: { piece: 118, slice: 7, tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Apple puree', aliases: ['applesauce', 'apple sauce', 'apple mash'], source: 'builtin', kcalPer100g: 42, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Pear puree', aliases: ['pear mash'], source: 'builtin', kcalPer100g: 42, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Mango puree', aliases: ['mango mash'], source: 'builtin', kcalPer100g: 60, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Sweet potato puree', aliases: ['sweet potato', 'mashed sweet potato'], source: 'builtin', kcalPer100g: 76, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Carrot puree', aliases: ['carrots', 'mashed carrot'], source: 'builtin', kcalPer100g: 30, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Pea puree', aliases: ['peas', 'mashed peas'], source: 'builtin', kcalPer100g: 50, gramsPer: { tbsp: 15 }, allergens: [], notes: NOTE },
  { name: 'Avocado', aliases: ['mashed avocado', 'avocado puree'], source: 'builtin', kcalPer100g: 160, gramsPer: { tbsp: 14, piece: 150 }, allergens: [], notes: NOTE },
  { name: 'Whole milk yogurt, plain', aliases: ['yogurt', 'yoghurt', 'plain yogurt', 'curd'], source: 'builtin', kcalPer100g: 61, gramsPer: { tbsp: 15 }, allergens: ['dairy'], notes: NOTE },
  { name: 'Egg, scrambled', aliases: ['egg', 'scrambled egg', 'eggs'], source: 'builtin', kcalPer100g: 149, gramsPer: { tbsp: 14, piece: 50 }, allergens: ['egg'], notes: NOTE },
  { name: 'Olive oil', aliases: ['oil', 'evoo'], source: 'builtin', kcalPer100g: 884, gramsPer: { tbsp: 13.5, tsp: 4.5 }, allergens: [], notes: NOTE },
  { name: 'Butter', aliases: ['unsalted butter', 'ghee'], source: 'builtin', kcalPer100g: 717, gramsPer: { tbsp: 14.2, tsp: 4.7 }, allergens: ['dairy'], notes: NOTE },
  { name: 'Rice, cooked', aliases: ['white rice', 'rice', 'cooked rice'], source: 'builtin', kcalPer100g: 130, gramsPer: { tbsp: 12, cup: 158 }, allergens: [], notes: NOTE },
  { name: 'Lentils, cooked', aliases: ['dal', 'daal', 'lentil', 'lentil puree'], source: 'builtin', kcalPer100g: 116, gramsPer: { tbsp: 12, cup: 198 }, allergens: [], notes: NOTE },
  { name: 'Tofu', aliases: ['bean curd'], source: 'builtin', kcalPer100g: 80, gramsPer: { tbsp: 15, cup: 248 }, allergens: ['soy'], notes: NOTE },
];
