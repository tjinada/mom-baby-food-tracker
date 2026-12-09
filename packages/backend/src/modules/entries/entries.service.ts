import { guessAllergens, kcalFor, type Allergen, type EntryItem, type Food } from '@mbft/shared';
import { getSettings } from '../settings/settings.model.js';
import { allFoodsLean } from '../foods/food.model.js';

export interface EntryBody {
  who: 'baby' | 'mom';
  kind: 'meal' | 'nursing';
  time: string;
  label?: string;
  items: Array<Omit<EntryItem, 'kcal' | 'allergens' | 'grams'> & { kcal?: number; allergens?: Allergen[] }>;
  fractionEaten: number;
  nursing?: { side: 'left' | 'right' | 'both'; minutes: number };
  notes?: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Recompute calories and allergen tags on the server so stored totals are consistent. */
export async function computeEntry(body: EntryBody) {
  const foods: Food[] = body.kind === 'meal' ? await allFoodsLean() : [];
  const byId = new Map(foods.map((f) => [f._id, f]));

  const items: EntryItem[] = body.items.map((it) => {
    const food = it.foodId ? byId.get(it.foodId) : undefined;
    const calc = food ? kcalFor(food, it.qty, it.unit) : {};
    const manual = it.manualKcal || (!food && typeof it.kcal === 'number') || (food && calc.kcal === undefined);
    return {
      raw: it.raw ?? '',
      foodId: food?._id,
      // Mom's lines keep her own words ("tofu stir fry with soy sauce"), which say more than the matched food
      foodName: body.who === 'mom' ? it.foodName || food?.name || '' : (food?.name ?? it.foodName),
      qty: it.qty,
      unit: it.unit,
      grams: calc.grams,
      kcal: round1(manual ? it.kcal ?? 0 : calc.kcal ?? 0),
      manualKcal: Boolean(manual),
      allergens: it.allergens ?? food?.allergens ?? guessAllergens(it.foodName),
    };
  });

  let totalKcal = 0;
  let kcalEstimated = false;
  if (body.kind === 'nursing') {
    const settings = await getSettings();
    totalKcal = round1((body.nursing?.minutes ?? 0) * settings.nursingKcalPerMinute);
    kcalEstimated = true;
  } else {
    totalKcal = round1(items.reduce((s, i) => s + i.kcal, 0) * body.fractionEaten);
  }

  const allergens = [...new Set(items.flatMap((i) => i.allergens))];
  return { ...body, time: new Date(body.time), items, totalKcal, kcalEstimated, allergens };
}
