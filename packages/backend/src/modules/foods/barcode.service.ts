import { guessAllergens, normalizeBarcode, parseServingText, type Allergen, type BarcodeProduct } from '@mbft/shared';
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

export interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
  allergens_tags?: string[];
  nutriments?: Record<string, number | string | undefined>;
}

/** Open Food Facts product -> ours. Exported for tests. A serving given in ml stays a volume and is never used as grams. */
export function mapOffProduct(code: string, p: OffProduct): BarcodeProduct {
  const n = p.nutriments ?? {};
  const fin = (v: unknown) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const sv = parseServingText(p.serving_size);
  const qty = fin(p.serving_quantity);
  const unit = (p.serving_quantity_unit ?? '').toLowerCase();
  // Which kind of amount the serving is. Without a clear unit it is treated as neither.
  const byVolume = unit === 'ml' || unit === 'l' || (!unit && sv.ml !== undefined && sv.grams === undefined);
  const byWeight = unit === 'g' || (!unit && sv.grams !== undefined);
  const servingMl = byVolume ? (qty !== undefined && qty > 0 ? (unit === 'l' ? qty * 1000 : qty) : sv.ml) : undefined;
  const servingGrams = byWeight ? (qty !== undefined && qty > 0 ? qty : sv.grams) : undefined;

  // Open Food Facts stores "per 100" as per 100 g or per 100 ml depending on how the product is measured
  let per100 = fin(n['energy-kcal_100g']);
  if (per100 === undefined && fin(n['energy_100g']) !== undefined) per100 = (fin(n['energy_100g']) as number) / 4.184; // kJ -> kcal
  let perServing = fin(n['energy-kcal_serving']);
  if (perServing === undefined && fin(n['energy_serving']) !== undefined) perServing = (fin(n['energy_serving']) as number) / 4.184;
  if (per100 === undefined && perServing !== undefined) {
    if (servingGrams) per100 = (perServing / servingGrams) * 100;
    else if (servingMl) per100 = (perServing / servingMl) * 100;
  }
  const round = (v?: number) => (v === undefined ? undefined : Math.round(v * 10) / 10);

  const name = (p.product_name_en || p.product_name || p.generic_name || '').trim();
  const brand = p.brands?.split(',')[0]?.trim();
  const tagged = (p.allergens_tags ?? []).flatMap((t) => OFF_ALLERGENS[t] ?? []);
  return {
    barcode: code,
    name: name || 'Unnamed product',
    brand,
    ...(byVolume ? { kcalPer100ml: round(per100) } : { kcalPer100g: round(per100) }),
    kcalPerServing: round(perServing),
    servingGrams,
    servingMl,
    servingText: p.serving_size,
    allergens: [...new Set([...tagged, ...guessAllergens(name)])],
    source: 'openfoodfacts',
  };
}

const hasCalories = (p?: BarcodeProduct) => !!p && (p.kcalPer100g !== undefined || p.kcalPer100ml !== undefined || p.kcalPerServing !== undefined);

async function fromOpenFoodFacts(code: string): Promise<BarcodeProduct | undefined> {
  const fields = 'product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,serving_quantity_unit,allergens_tags,nutriments';
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${fields}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return undefined;
  const data = (await res.json()) as { status?: number; product?: OffProduct };
  const p = data.product;
  if (data.status !== 1 || !p) return undefined;
  return mapOffProduct(code, p);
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
  const grams = /^(g|grm)/i.test(hit.servingSizeUnit ?? '') ? hit.servingSize : undefined;
  const ml = /^(ml|mlt)/i.test(hit.servingSizeUnit ?? '') ? hit.servingSize : undefined;
  const size = grams ?? ml;
  return {
    barcode: code,
    name: hit.description.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase()),
    brand: hit.brandName || hit.brandOwner,
    // USDA gives branded energy per 100 g, or per 100 ml when the serving is a volume
    ...(ml ? { kcalPer100ml: energy } : { kcalPer100g: energy }),
    kcalPerServing: energy !== undefined && size ? Math.round(((energy * size) / 100) * 10) / 10 : undefined,
    servingGrams: grams,
    servingMl: ml,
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
    if (hasCalories(off)) return off;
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
