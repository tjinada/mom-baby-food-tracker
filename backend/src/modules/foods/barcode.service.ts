import { guessAllergens, normalizeBarcode, type Allergen, type BarcodeProduct } from '@mbft/shared';
import { config } from '../../config/index.js';

// Open Food Facts allergen tags -> our tags
const OFF_ALLERGENS: Record<string, Allergen[]> = {
  'en:milk': ['dairy'],
  'en:soybeans': ['soy'],
  'en:eggs': ['egg'],
  'en:gluten': ['gluten', 'wheat'],
  'en:peanuts': ['peanut'],
  'en:nuts': ['tree_nut'],
  'en:fish': ['fish'],
  'en:crustaceans': ['shellfish'],
  'en:molluscs': ['shellfish'],
  'en:sesame-seeds': ['sesame'],
};

const UA = 'MomBabyFoodTracker/1.0 (self-hosted)';

interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  allergens_tags?: string[];
  nutriments?: Record<string, number | string | undefined>;
}

async function fromOpenFoodFacts(code: string): Promise<BarcodeProduct | undefined> {
  const fields = 'product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,allergens_tags,nutriments';
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${fields}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return undefined;
  const data = (await res.json()) as { status?: number; product?: OffProduct };
  const p = data.product;
  if (data.status !== 1 || !p) return undefined;

  const n = p.nutriments ?? {};
  let kcal = Number(n['energy-kcal_100g']);
  if (!Number.isFinite(kcal) && Number.isFinite(Number(n['energy_100g']))) kcal = Number(n['energy_100g']) / 4.184; // kJ -> kcal
  const servingGrams = Number(p.serving_quantity);
  if (!Number.isFinite(kcal) && Number.isFinite(Number(n['energy-kcal_serving'])) && servingGrams > 0) {
    kcal = (Number(n['energy-kcal_serving']) / servingGrams) * 100;
  }

  const name = (p.product_name_en || p.product_name || p.generic_name || '').trim();
  const brand = p.brands?.split(',')[0]?.trim();
  const tagged = (p.allergens_tags ?? []).flatMap((t) => OFF_ALLERGENS[t] ?? []);
  return {
    barcode: code,
    name: name || 'Unnamed product',
    brand,
    kcalPer100g: Number.isFinite(kcal) ? Math.round(kcal * 10) / 10 : undefined,
    servingGrams: servingGrams > 0 ? servingGrams : undefined,
    servingText: p.serving_size,
    allergens: [...new Set([...tagged, ...guessAllergens(name)])],
    source: 'openfoodfacts',
  };
}

async function fromUsdaBranded(code: string): Promise<BarcodeProduct | undefined> {
  const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search');
  url.searchParams.set('query', code.replace(/^0/, ''));
  url.searchParams.set('dataType', 'Branded');
  url.searchParams.set('pageSize', '5');
  url.searchParams.set('api_key', config.usdaApiKey);
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return undefined;
  const data = (await res.json()) as {
    foods?: Array<{
      gtinUpc?: string;
      description: string;
      brandOwner?: string;
      brandName?: string;
      servingSize?: number;
      servingSizeUnit?: string;
      householdServingFullText?: string;
      foodNutrients?: Array<{ nutrientId?: number; unitName?: string; value?: number }>;
    }>;
  };
  const hit = data.foods?.find((f) => f.gtinUpc && normalizeBarcode(f.gtinUpc) === code);
  if (!hit) return undefined;
  const energy = hit.foodNutrients?.find((x) => x.nutrientId === 1008 && (x.unitName ?? '').toUpperCase() === 'KCAL')?.value;
  const grams = /^g/i.test(hit.servingSizeUnit ?? '') ? hit.servingSize : undefined;
  return {
    barcode: code,
    name: hit.description.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase()),
    brand: hit.brandName || hit.brandOwner,
    kcalPer100g: energy,
    servingGrams: grams,
    servingText: hit.householdServingFullText,
    allergens: guessAllergens(hit.description),
    source: 'usda',
  };
}

/** Look a barcode up in Open Food Facts, then USDA branded foods. */
export async function lookupBarcode(code: string): Promise<BarcodeProduct | undefined> {
  let off: BarcodeProduct | undefined;
  try {
    off = await fromOpenFoodFacts(code);
    if (off?.kcalPer100g !== undefined) return off;
  } catch (e) {
    console.warn('Open Food Facts lookup failed', e);
  }
  try {
    const usda = await fromUsdaBranded(code);
    if (usda) return off ? { ...usda, name: off.name || usda.name, allergens: [...new Set([...off.allergens, ...usda.allergens])] } : usda;
  } catch (e) {
    console.warn('USDA barcode lookup failed', e);
  }
  return off;
}
