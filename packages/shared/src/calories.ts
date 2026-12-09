import type { Allergen, Food, FoodCategory, GramsSource, KcalBasis, ParsedLine, PrepState, ResolvedLine, Unit } from './types.js';
import { VOLUME_ML } from './types.js';

type CalorieFood = Pick<Food, 'kcalPer100g' | 'density' | 'gramsPer'> & Partial<Pick<Food, 'perUnit' | 'noWeightBasis'>>;

export interface GramsDetail {
  grams: number;
  /** Grams in one of the unit. */
  gramsPerUnit: number;
  source: GramsSource;
  /** g/ml, when the weight came from a volume. */
  density?: number;
}

/**
 * Grams for an amount of a food, with where the conversion came from.
 * Undefined when the unit can't be converted for that food: a volume needs the food's own density or a
 * measured spoon/cup weight, and a count (scoop, pouch, piece) needs that food's own weight. Nothing is assumed.
 */
export function gramsDetail(food: CalorieFood, qty: number, unit: Unit): GramsDetail | undefined {
  if (unit === 'g') return { grams: qty, gramsPerUnit: 1, source: 'weight' };
  if (unit === 'kg') return { grams: qty * 1000, gramsPerUnit: 1000, source: 'weight' };
  const per = food.gramsPer?.[unit];
  if (per !== undefined && per > 0) return { grams: qty * per, gramsPerUnit: per, source: 'portion' };
  const ml = VOLUME_ML[unit];
  if (ml === undefined) return undefined;
  // Prefer a measured tbsp/cup/tsp weight to derive density
  const measured = (['tbsp', 'tsp', 'cup', 'ml'] as Unit[]).find((u) => (food.gramsPer?.[u] ?? 0) > 0);
  if (measured) {
    const density = (food.gramsPer[measured] as number) / (VOLUME_ML[measured] as number);
    return { grams: qty * ml * density, gramsPerUnit: ml * density, source: 'measured_density', density };
  }
  if (food.density !== undefined && food.density > 0) {
    return { grams: qty * ml * food.density, gramsPerUnit: ml * food.density, source: 'density', density: food.density };
  }
  return undefined;
}

/** Grams for an amount of a food, or undefined when the unit can't be converted for that food. */
export function gramsFor(food: CalorieFood, qty: number, unit: Unit): number | undefined {
  return gramsDetail(food, qty, unit)?.grams;
}

/**
 * The food with a per-100 g value that can be trusted, or undefined when it has none.
 * A food entered as "120 kcal per pouch" with no weight has no per-100 g value until the pouch is weighed.
 */
function withWeightBasis<F extends CalorieFood>(food: F): F | undefined {
  if (!food.noWeightBasis) return food;
  const pu = food.perUnit;
  const w = pu ? food.gramsPer?.[pu.unit] : undefined;
  return pu && w !== undefined && w > 0 ? { ...food, kcalPer100g: (pu.kcal / w) * 100 } : undefined;
}

/** The unit whose weight would let this amount be converted: the label's own unit while the food has no weight at all. */
export function weightPromptUnit(food: CalorieFood, unit: Unit): Unit {
  const pu = food.perUnit;
  if (food.noWeightBasis && pu && !((food.gramsPer?.[pu.unit] ?? 0) > 0)) return pu.unit;
  return unit === 'g' || unit === 'kg' ? (pu?.unit ?? unit) : unit;
}

/** Calories for an amount of a food, at full precision. Round only when showing a number. */
export function kcalFor(food: CalorieFood, qty: number, unit: Unit): { grams?: number; kcal?: number; basis?: KcalBasis } {
  const weighed = withWeightBasis(food);
  const d = weighed ? gramsDetail(weighed, qty, unit) : undefined;
  if (weighed && d) {
    return {
      grams: d.grams,
      kcal: (d.grams * weighed.kcalPer100g) / 100,
      basis: { kcalPer100g: weighed.kcalPer100g, gramsPerUnit: d.gramsPerUnit, gramsSource: d.source, ...(d.density !== undefined ? { density: d.density } : {}) },
    };
  }
  // No weight to go on: use the label's "kcal per pouch" directly, or a share of the pouch by volume
  const pu = food.perUnit;
  if (pu && pu.kcal >= 0) {
    if (unit === pu.unit) return { kcal: qty * pu.kcal, basis: { kcalPer100g: 0, gramsPerUnit: 0, gramsSource: 'per_unit', kcalPerUnit: pu.kcal, perUnit: pu } };
    const ml = VOLUME_ML[unit];
    const holds = pu.ml ?? VOLUME_ML[pu.unit];
    if (ml !== undefined && holds !== undefined && holds > 0) {
      const per = (pu.kcal * ml) / holds;
      return { kcal: qty * per, basis: { kcalPer100g: 0, gramsPerUnit: 0, gramsSource: 'per_unit_volume', kcalPerUnit: per, perUnit: { ...pu, ml: holds } } };
    }
  }
  return {};
}

/** Calories from a frozen basis (a logged item), so an old meal explains itself with the numbers used then. */
export function kcalFromBasis(basis: KcalBasis, qty: number): { grams?: number; kcal: number } {
  if (basis.kcalPerUnit !== undefined) return { kcal: qty * basis.kcalPerUnit };
  const grams = qty * basis.gramsPerUnit;
  return { grams, kcal: (grams * basis.kcalPer100g) / 100 };
}

export interface KcalExplanation {
  /** Short steps in reading order, e.g. ["120 ml × 1.03 g/ml = 123.6 g", "123.6 g × 70 kcal per 100 g = 86.5 kcal"]. */
  steps: string[];
  kcal: number;
  /** Undefined when the calories came from a per-unit label value and no weight was involved. */
  grams?: number;
}

const n = (x: number, places = 2) => String(Math.round(x * 10 ** places) / 10 ** places);

/** Plain steps showing how an amount became calories. `fraction` adds the share eaten as a last step. */
export function explainKcal(basis: KcalBasis, qty: number, unit: Unit, fraction?: number): KcalExplanation {
  const { grams: g0, kcal } = kcalFromBasis(basis, qty);
  const steps: string[] = [];
  if (basis.kcalPerUnit !== undefined) {
    const pu = basis.perUnit;
    if (basis.gramsSource === 'per_unit_volume' && pu?.ml) {
      const ml = qty * (VOLUME_ML[unit] ?? 1);
      if (unit !== 'ml') steps.push(`${n(qty)} ${unit} = ${n(ml, 1)} ml`);
      steps.push(`${n(ml, 1)} ml ÷ ${n(pu.ml, 1)} ml per ${pu.unit} × ${n(pu.kcal, 1)} kcal per ${pu.unit} (from the label) = ${n(kcal, 1)} kcal`);
    } else {
      steps.push(`${n(qty)} ${unit} × ${n(basis.kcalPerUnit, 1)} kcal per ${unit} (from the label) = ${n(kcal, 1)} kcal`);
    }
    if (fraction !== undefined && fraction !== 1) steps.push(`${n(kcal, 1)} kcal × ${n(fraction * 100, 0)}% eaten = ${n(kcal * fraction, 1)} kcal`);
    return { steps, kcal };
  }
  const grams = g0 as number;
  if (basis.gramsSource === 'weight') {
    if (unit === 'kg') steps.push(`${n(qty)} kg = ${n(grams, 1)} g`);
  } else if (basis.gramsSource === 'portion') {
    steps.push(`${n(qty)} ${unit} × ${n(basis.gramsPerUnit)} g per ${unit} (this food's portion weight) = ${n(grams, 1)} g`);
  } else {
    const ml = qty * (VOLUME_ML[unit] ?? 1);
    if (unit !== 'ml') steps.push(`${n(qty)} ${unit} = ${n(ml, 1)} ml`);
    steps.push(
      `${n(ml, 1)} ml × ${n(basis.density ?? basis.gramsPerUnit / (VOLUME_ML[unit] ?? 1))} g/ml (${basis.gramsSource === 'density' ? "this food's density" : "from this food's spoon or cup weight"}) = ${n(grams, 1)} g`
    );
  }
  steps.push(`${n(grams, 1)} g × ${n(basis.kcalPer100g, 1)} kcal per 100 g = ${n(kcal, 1)} kcal`);
  if (fraction !== undefined && fraction !== 1) steps.push(`${n(kcal, 1)} kcal × ${n(fraction * 100, 0)}% eaten = ${n(kcal * fraction, 1)} kcal`);
  return { steps, kcal, grams };
}

// ---------------------------------------------------------------------------
// Food kind: milk, formula (prepared or powder), solid
// ---------------------------------------------------------------------------

type KindFood = Pick<Food, 'name'> & Partial<Pick<Food, 'category' | 'prep' | 'estimated' | 'source' | 'aliases'>>;

/** Milk, formula or solid. Uses the food's own setting, else its name (older foods have no setting). */
export function foodCategory(food: KindFood): FoodCategory {
  if (food.category) return food.category;
  return categoryFromName(food.name);
}
export function categoryFromName(name: string): FoodCategory {
  const s = name.toLowerCase();
  if (/\b(breast ?milk|expressed milk|pumped milk|ebm)\b/.test(s)) return 'breast_milk';
  if (/\bformula\b/.test(s)) return 'formula';
  return 'solid';
}

const POWDER_WORDS = /\b(powder(ed)?|dry|scoops?)\b/;
const PREPARED_WORDS = /\b(prepared|mixed|liquid|made|ready( to (feed|drink))?|bottle)\b/;

/** Prepared or powder, for formula. Undefined when the food is not formula or does not say. */
export function foodPrep(food: KindFood): PrepState | undefined {
  if (foodCategory(food) !== 'formula') return undefined;
  if (food.prep) return food.prep;
  return prepFromText(food.name);
}
function prepFromText(text: string): PrepState | undefined {
  const s = text.toLowerCase();
  if (POWDER_WORDS.test(s)) return 'powder';
  if (PREPARED_WORDS.test(s)) return 'prepared';
  return undefined;
}

/**
 * The family's own products when there are any, otherwise the starter list.
 * Once a formula has been added from its tin, the typical-value starter formula (and its allergen tags) no longer competes with it.
 */
export function ownFirst<F extends Partial<Pick<Food, 'estimated' | 'source'>>>(foods: F[]): F[] {
  const own = foods.filter((f) => !isEstimatedFood(f));
  return own.length ? own : foods;
}

/** Generic values that are not from the family's own label: starter foods, unless marked otherwise. */
export function isEstimatedFood(food: Partial<Pick<Food, 'estimated' | 'source'>>): boolean {
  return food.estimated ?? food.source === 'builtin';
}

/**
 * What a written formula line says about prepared versus powder.
 * "ask" means it does not say: "3.5 tbsp formula" could be liquid or powder, which differ about eightfold
 * in calories, so a person has to choose. A scoop is always powder; ml, L and fl oz are always liquid.
 */
export function formulaIntent(foodText: string, unit: Unit, spoons: 'ask' | 'prepared' = 'ask'): PrepState | 'ask' | undefined {
  if (categoryFromName(foodText) !== 'formula') return undefined;
  const said = prepFromText(foodText);
  if (said) return said;
  if (unit === 'scoop') return 'powder';
  if (unit === 'ml' || unit === 'l' || unit === 'oz') return 'prepared';
  // The family's own standing answer for spoons and cups. Grams are never covered: a weight of formula is not a volume of liquid.
  if (spoons === 'prepared' && (unit === 'tbsp' || unit === 'tsp' || unit === 'cup')) return 'prepared';
  return 'ask';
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
  // Everything written is in the name and it is at least two words ("veggie beef bolognese" for
  // "Veggie beef bolognese pouch"): a usable match, ranked below the cases above
  if (common === aSet.size && aSet.size >= 2) return 0.5 + 0.2 * (common / bSet.size);
  return 0.6 * (common / Math.max(aSet.size, bSet.size));
}

export interface MatchableFood extends CalorieFood {
  _id: string;
  name: string;
  aliases: string[];
  allergens: Allergen[];
  category?: FoodCategory;
  prep?: PrepState;
  estimated?: boolean;
  source?: Food['source'];
}

export function bestFoodMatch<F extends MatchableFood>(text: string, foods: F[]): { food?: F; score: number } {
  let best: F | undefined;
  let bestScore = 0;
  let rivals = 0;
  for (const f of foods) {
    for (const n of [f.name, ...(f.aliases ?? [])]) {
      const s = matchScore(text, n);
      if (s === bestScore && best && f !== best) rivals++;
      // Prefer shorter names on ties (more generic)
      if (s > bestScore || (s === bestScore && best && n.length < best.name.length)) {
        if (s > bestScore) rivals = 0;
        bestScore = s;
        best = f;
      }
    }
  }
  // A shortened name that fits two foods equally well is not guessed: the line asks instead
  if (bestScore < 0.75 && rivals > 0) return { score: bestScore };
  return bestScore >= 0.5 ? { food: best, score: bestScore } : { score: bestScore };
}

/**
 * Attach a food and calories to each parsed line. `overrides` pins a line index to a food id.
 * A formula line that does not say prepared or powder is left unmatched with problem "needs_prep".
 */
export function resolveLines<F extends MatchableFood>(
  lines: ParsedLine[],
  foods: F[],
  overrides: Record<number, string> = {},
  opts: { formulaSpoons?: 'ask' | 'prepared' } = {}
): ResolvedLine[] {
  return lines.map((line, i): ResolvedLine => {
    const pinned = overrides[i] ? foods.find((f) => f._id === overrides[i]) : undefined;
    let food: F | undefined = pinned;
    let score = pinned ? 1 : 0;
    if (!pinned) {
      const intent = formulaIntent(line.foodText, line.unit, opts.formulaSpoons);
      if (intent === 'ask') return { ...line, matchScore: 0, allergens: [], problem: 'needs_prep' as const };
      // A formula line only ever matches a formula food in the state it names
      const pool = intent ? ownFirst(foods.filter((f) => foodCategory(f) === 'formula' && foodPrep(f) === intent)) : foods;
      const m = bestFoodMatch(line.foodText, pool);
      food = m.food ?? (intent && pool.length === 1 ? pool[0] : undefined);
      score = m.score;
      if (intent && !food && pool.length > 1) return { ...line, matchScore: score, allergens: [], problem: 'needs_prep' as const };
    }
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
        ...(food.perUnit ? { perUnit: food.perUnit } : {}),
        ...(food.noWeightBasis ? { noWeightBasis: true } : {}),
        allergens: food.allergens,
        category: foodCategory(food),
        prep: foodPrep(food),
        estimated: isEstimatedFood(food),
        source: food.source,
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

/** "10 months, 11 days" by the calendar, the way a parent would say it. */
export function ageText(birthDate: string, at: Date = new Date()): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
  if (!m) return undefined;
  const b = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (b.getTime() > at.getTime()) return undefined;
  // The same day of the month, or the month's last day when it is shorter (born on the 31st)
  const anchorFor = (months: number) => {
    const last = new Date(b.getFullYear(), b.getMonth() + months + 1, 0).getDate();
    return new Date(b.getFullYear(), b.getMonth() + months, Math.min(b.getDate(), last));
  };
  let months = (at.getFullYear() - b.getFullYear()) * 12 + (at.getMonth() - b.getMonth());
  let anchor = anchorFor(months);
  if (anchor.getTime() > at.getTime()) {
    months -= 1;
    anchor = anchorFor(months);
  }
  const days = Math.floor((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - anchor.getTime()) / 864e5);
  const mo = months > 0 ? `${months} month${months === 1 ? '' : 's'}` : '';
  const d = `${days} day${days === 1 ? '' : 's'}`;
  return mo ? (days > 0 ? `${mo}, ${d}` : mo) : d;
}
