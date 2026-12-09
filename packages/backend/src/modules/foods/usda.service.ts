import type { Unit } from '@mbft/shared';
import { config } from '../../config/index.js';
import { AppError } from '../../middleware/index.js';

const BASE = 'https://api.nal.usda.gov/fdc/v1';

interface UsdaNutrient {
  nutrientId?: number;
  nutrientNumber?: string;
  nutrientName?: string;
  unitName?: string;
  value?: number;
  amount?: number;
  nutrient?: { id?: number; number?: string; name?: string; unitName?: string };
}

export interface UsdaSearchHit {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  kcalPer100g?: number;
}

function energyKcal(nutrients: UsdaNutrient[] = []): number | undefined {
  // 1008 / "208" = Energy (kcal); Foundation foods sometimes only have Atwater energy 2047/2048
  const ids = [1008, 2047, 2048];
  for (const id of ids) {
    const n = nutrients.find(
      (x) =>
        (x.nutrientId === id || x.nutrient?.id === id || (id === 1008 && (x.nutrientNumber === '208' || x.nutrient?.number === '208'))) &&
        (x.unitName ?? x.nutrient?.unitName ?? 'KCAL').toUpperCase() === 'KCAL'
    );
    const v = n?.value ?? n?.amount;
    if (typeof v === 'number') return v;
  }
  return undefined;
}

// Note: upstream failures use 503, not 502/504. Cloudflare replaces a 502 from the origin with its own
// error page, which hides the message from the app.
/**
 * USDA answers the very same request with 400 (empty body) or 5xx now and then, and 200 a moment later.
 * So a 400 or 5xx is tried again, up to three attempts in all. A 429 (rate limit) is never retried.
 */
export async function usdaFetch<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('api_key', config.usdaApiKey);
  let last = 'no answer';
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, 400 * (attempt - 1)));
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    } catch (e) {
      last = (e as { name?: string })?.name === 'TimeoutError' ? 'timed out' : 'connection failed';
      continue;
    }
    if (res.status === 429) {
      throw new AppError(
        config.usdaApiKey === 'DEMO_KEY'
          ? 'The shared USDA demo key has hit its hourly limit. Try again in an hour, or add your own free USDA_API_KEY to lift the limit.'
          : 'USDA lookup limit reached. Try again in an hour.',
        429
      );
    }
    if (res.ok) return (await res.json()) as T;
    last = String(res.status);
    if (res.status === 404) break;
    if (res.status !== 400 && res.status < 500) break;
  }
  console.warn('USDA lookup failed', path, last);
  if (last === '404') throw new AppError('USDA no longer has this food.', 404);
  throw new AppError(`USDA did not answer properly after several tries (${last}). This is on their side: try again in a moment, or add the food from its label.`, 503);
}

export async function searchUsda(query: string): Promise<UsdaSearchHit[]> {
  const data = await usdaFetch<{ foods?: Array<{ fdcId: number; description: string; dataType: string; brandOwner?: string; foodNutrients?: UsdaNutrient[] }> }>(
    '/foods/search',
    { query, pageSize: '15', dataType: 'Foundation,SR Legacy,Survey (FNDDS),Branded' }
  );
  // Generic foods (lab-measured) before branded products, which are often mislabelled
  const rank = (t: string) => (t === 'Branded' ? 1 : 0);
  return [...(data.foods ?? [])].sort((a, b) => rank(a.dataType) - rank(b.dataType)).map((f) => ({
    fdcId: f.fdcId,
    description: f.description,
    dataType: f.dataType,
    brandOwner: f.brandOwner,
    kcalPer100g: energyKcal(f.foodNutrients),
  }));
}

const PORTION_UNITS: Array<[RegExp, Unit]> = [
  [/\b(tbsp|tablespoons?)\b/i, 'tbsp'],
  [/\b(tsp|teaspoons?)\b/i, 'tsp'],
  [/\bcups?\b/i, 'cup'],
  [/\b(fl oz|fluid ounces?)\b/i, 'oz'],
  [/\bjars?\b/i, 'jar'],
  [/\bpouch(es)?\b/i, 'pouch'],
  [/\bslices?\b/i, 'slice'],
  [/\b(pieces?|medium|large|small|whole|each)\b/i, 'piece'],
  [/\b(serving|container)\b/i, 'serving'],
];

export async function getUsdaFood(fdcId: number): Promise<{ name: string; kcalPer100g: number; gramsPer: Partial<Record<Unit, number>> }> {
  const f = await usdaFetch<{
    description: string;
    foodNutrients?: UsdaNutrient[];
    labelNutrients?: { calories?: { value?: number } };
    servingSize?: number;
    servingSizeUnit?: string;
    householdServingFullText?: string;
    foodPortions?: Array<{ gramWeight?: number; amount?: number; modifier?: string; portionDescription?: string; measureUnit?: { name?: string } }>;
  }>(`/food/${fdcId}`, {});

  let kcal = energyKcal(f.foodNutrients);
  const gramsPer: Partial<Record<Unit, number>> = {};

  for (const p of f.foodPortions ?? []) {
    if (!p.gramWeight) continue;
    const text = [p.measureUnit?.name, p.modifier, p.portionDescription].filter(Boolean).join(' ');
    const amount = p.amount && p.amount > 0 ? p.amount : 1;
    for (const [re, unit] of PORTION_UNITS) {
      if (re.test(text) && gramsPer[unit] === undefined) {
        gramsPer[unit] = Math.round((p.gramWeight / amount) * 100) / 100;
        break;
      }
    }
  }
  // Branded foods: serving size in g plus household text like "1 pouch"
  if (f.servingSize && /^g/i.test(f.servingSizeUnit ?? '') && f.householdServingFullText) {
    for (const [re, unit] of PORTION_UNITS) {
      if (re.test(f.householdServingFullText) && gramsPer[unit] === undefined) {
        const n = parseFloat(f.householdServingFullText) || 1;
        gramsPer[unit] = Math.round((f.servingSize / n) * 100) / 100;
        break;
      }
    }
    if (kcal === undefined && f.labelNutrients?.calories?.value !== undefined) {
      kcal = (f.labelNutrients.calories.value / f.servingSize) * 100;
    }
  }
  if (kcal === undefined) throw new AppError('This USDA food has no calorie value', 422);
  return { name: f.description, kcalPer100g: Math.round(kcal * 10) / 10, gramsPer };
}
