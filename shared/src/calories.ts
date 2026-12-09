import type { Allergen, Food, ParsedLine, ResolvedLine, Unit } from './types.js';
import { VOLUME_ML } from './types.js';

type CalorieFood = Pick<Food, 'kcalPer100g' | 'density' | 'gramsPer'>;

/** Grams for an amount of a food, or undefined when the unit can't be converted for that food. */
export function gramsFor(food: CalorieFood, qty: number, unit: Unit): number | undefined {
  if (unit === 'g') return qty;
  if (unit === 'kg') return qty * 1000;
  const per = food.gramsPer?.[unit];
  if (per !== undefined && per > 0) return qty * per;
  const ml = VOLUME_ML[unit];
  if (ml !== undefined) {
    // Prefer a measured tbsp/cup/tsp weight to derive density
    const measured = (['tbsp', 'tsp', 'cup', 'ml'] as Unit[]).find((u) => food.gramsPer?.[u]);
    const density = measured
      ? (food.gramsPer[measured] as number) / (VOLUME_ML[measured] as number)
      : food.density ?? 1;
    return qty * ml * density;
  }
  return undefined;
}

export function kcalFor(food: CalorieFood, qty: number, unit: Unit): { grams?: number; kcal?: number } {
  const grams = gramsFor(food, qty, unit);
  if (grams === undefined) return {};
  return { grams: Math.round(grams * 10) / 10, kcal: Math.round(((grams * food.kcalPer100g) / 100) * 10) / 10 };
}

// ---------------------------------------------------------------------------
// Food matching
// ---------------------------------------------------------------------------

const STOP = new Set(['of', 'the', 'a', 'an', 'some', 'little', 'bit', 'fresh', 'organic', 'homemade', 'baby', 'plain']);

export function normalizeFoodText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w))
    .map(singular);
}

function singular(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ches|shes|sses|xes|oes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Score 0-1 for how well some written food text matches a food name/alias. */
export function matchScore(text: string, candidate: string): number {
  const a = normalizeFoodText(text);
  const b = normalizeFoodText(candidate);
  if (!a.length || !b.length) return 0;
  const aj = a.join(' ');
  const bj = b.join(' ');
  if (aj === bj) return 1;
  const aSet = new Set(a);
  const bSet = new Set(b);
  let common = 0;
  for (const w of bSet) if (aSet.has(w)) common++;
  if (common === 0) return 0;
  // All candidate words appear in the text ("banana puree" in "organic banana puree")
  if (common === bSet.size) return 0.75 + 0.2 * (common / aSet.size);
  return 0.6 * (common / Math.max(aSet.size, bSet.size));
}

export interface MatchableFood extends CalorieFood {
  _id: string;
  name: string;
  aliases: string[];
  allergens: Allergen[];
}

export function bestFoodMatch<F extends MatchableFood>(text: string, foods: F[]): { food?: F; score: number } {
  let best: F | undefined;
  let bestScore = 0;
  for (const f of foods) {
    for (const n of [f.name, ...(f.aliases ?? [])]) {
      const s = matchScore(text, n);
      // Prefer shorter names on ties (more generic)
      if (s > bestScore || (s === bestScore && best && n.length < best.name.length)) {
        bestScore = s;
        best = f;
      }
    }
  }
  return bestScore >= 0.5 ? { food: best, score: bestScore } : { score: bestScore };
}

/** Attach a food and calories to each parsed line. `overrides` pins a line index to a food id. */
export function resolveLines<F extends MatchableFood>(
  lines: ParsedLine[],
  foods: F[],
  overrides: Record<number, string> = {}
): ResolvedLine[] {
  return lines.map((line, i) => {
    const pinned = overrides[i] ? foods.find((f) => f._id === overrides[i]) : undefined;
    const { food, score } = pinned ? { food: pinned, score: 1 } : bestFoodMatch(line.foodText, foods);
    if (!food) return { ...line, matchScore: score, allergens: [], problem: 'no_food' as const };
    const { grams, kcal } = kcalFor(food, line.qty, line.unit);
    return {
      ...line,
      food: {
        _id: food._id,
        name: food.name,
        kcalPer100g: food.kcalPer100g,
        density: food.density,
        gramsPer: food.gramsPer,
        allergens: food.allergens,
      },
      matchScore: score,
      grams,
      kcal,
      allergens: food.allergens,
      problem: kcal === undefined ? ('unit_unknown' as const) : undefined,
    };
  });
}

/** Months between two dates (fractional). */
export function ageInMonths(birthDate: string | Date, at: Date = new Date()): number {
  const b = new Date(birthDate);
  return (at.getTime() - b.getTime()) / (1000 * 60 * 60 * 24 * 30.4375);
}
