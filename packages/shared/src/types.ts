// Shared domain types for the Mom & Baby Food Tracker

export const ALLERGENS = [
  'soy',
  'dairy',
  'egg',
  'wheat',
  'gluten',
  'peanut',
  'tree_nut',
  'fish',
  'shellfish',
  'sesame',
  'corn',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  soy: 'Soy',
  dairy: 'Dairy',
  egg: 'Egg',
  wheat: 'Wheat',
  gluten: 'Gluten',
  peanut: 'Peanut',
  tree_nut: 'Tree nut',
  fish: 'Fish',
  shellfish: 'Shellfish',
  sesame: 'Sesame',
  corn: 'Corn',
};

export const UNITS = [
  'g',
  'kg',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'oz',
  'scoop',
  'pouch',
  'jar',
  'piece',
  'slice',
  'serving',
] as const;
export type Unit = (typeof UNITS)[number];

/** Units that measure volume, with their size in ml. */
export const VOLUME_ML: Partial<Record<Unit, number>> = {
  ml: 1,
  l: 1000,
  tsp: 4.929,
  tbsp: 14.787,
  cup: 236.6,
  oz: 29.57, // fluid ounce
};

/** Units whose gram weight depends on the food (must be set on the food). */
export const COUNT_UNITS: Unit[] = ['scoop', 'pouch', 'jar', 'piece', 'slice', 'serving'];

export type FoodSource = 'builtin' | 'custom' | 'usda' | 'barcode';

/** What a food counts as in the daily breakdown. Anything that is not milk or formula is a solid. */
export type FoodCategory = 'breast_milk' | 'formula' | 'solid';
/** Formula only: liquid ready to drink, or dry powder straight from the tin. */
export type PrepState = 'prepared' | 'powder';

/** Calories exactly as printed on a package: "60 kcal per 1 pouch (113 g)". */
export interface LabelBasis {
  kcal: number;
  qty: number;
  unit: Unit;
  /** Weight of that amount in grams, when the label gives it. */
  grams?: number;
  /** Volume of that amount in ml, when the label gives it for a pouch, jar or other container. */
  ml?: number;
}

/** Calories for one of a unit, for a label that says "120 kcal per 1 pouch (128 mL)" and gives no weight. */
export interface PerUnitBasis {
  unit: Unit;
  /** Calories in one of the unit. */
  kcal: number;
  /** Millilitres one of the unit holds, when known. Lets spoons and ml be worked out as a share of it. */
  ml?: number;
}

export interface Food {
  _id: string;
  name: string;
  aliases: string[];
  source: FoodSource;
  fdcId?: number;
  /** Product barcode (UPC/EAN digits) for scanned products. */
  barcode?: string;
  /** Calories per 100 g (for liquids, per 100 g ≈ per 100 ml). */
  kcalPer100g: number;
  /** Grams per ml, used to convert volume units. Defaults to 1. */
  density?: number;
  /** Grams in one of a food-specific unit, e.g. { scoop: 8.7, pouch: 113 }. Overrides density for volume units too. */
  gramsPer: Partial<Record<Unit, number>>;
  allergens: Allergen[];
  /** True once a person has checked the allergen tags against the package. Unset means the tags are a guess. */
  allergensReviewed?: boolean;
  /** Milk, formula or solid. Left unset on older foods, where it is worked out from the name. */
  category?: FoodCategory;
  /** Formula only. Left unset on older foods, where it is worked out from the name. */
  prep?: PrepState;
  /** True for generic values that are not from this family's own product label. */
  estimated?: boolean;
  favorite?: boolean;
  /** The label values the calories were entered from, kept for display. */
  label?: LabelBasis;
  /** Calories per pouch, jar, piece and so on, used when the label gives no weight. */
  perUnit?: PerUnitBasis;
  /** True when kcalPer100g is not known (it is stored as 0 and must not be used): only perUnit says what this food has. */
  noWeightBasis?: boolean;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type FoodInput = Omit<Food, '_id' | 'createdAt' | 'updatedAt'>;

export type Who = 'baby' | 'mom';
export type EntryKind = 'meal' | 'nursing';

/** Where the gram weight of an amount came from. */
export type GramsSource = 'weight' | 'portion' | 'measured_density' | 'density' | 'per_unit' | 'per_unit_volume';

/** The numbers a line's calories were worked out from, frozen when the meal was logged. */
export interface KcalBasis {
  kcalPer100g: number;
  /** Grams in one of the item's unit, as used at the time. */
  gramsPerUnit: number;
  gramsSource: GramsSource;
  /** Density in g/ml, when one was used. */
  density?: number;
  /** Set when the calories came straight from a per-unit label value and no weight was involved (gramsSource per_unit or per_unit_volume). */
  kcalPerUnit?: number;
  /** The label value behind kcalPerUnit, for the explanation. */
  perUnit?: PerUnitBasis;
}

export interface EntryItem {
  /** Original text line, e.g. "3.5 tbsp formula". */
  raw: string;
  foodId?: string;
  foodName: string;
  qty: number;
  unit: Unit;
  grams?: number;
  /** Calories for the full amount listed (before fraction eaten). 0 when not known: check kcalKnown. */
  kcal: number;
  /** False when the calories could not be worked out and nobody typed them. Unset on older entries. */
  kcalKnown?: boolean;
  /** True when calories were typed by hand. */
  manualKcal?: boolean;
  /** True when the food's values are generic estimates. */
  estimated?: boolean;
  category?: FoodCategory;
  prep?: PrepState;
  basis?: KcalBasis;
  /** Index into the entry's groups. Unset means the first group. */
  group?: number;
  allergens: Allergen[];
  /** What the app guessed from the words, before any correction (mom's meals). */
  allergensInferred?: Allergen[];
  /** True when a person confirmed or corrected the tags on this line. */
  allergensReviewed?: boolean;
  /** True when the person marked this line "not sure". */
  allergensUnsure?: boolean;
  /**
   * How sure the tags were when this was logged. checked: a person reviewed them, on this line or on the food.
   * guessed: worked out from the name only. unsure: the person marked the line "not sure".
   * Unset on entries logged before this was recorded: their status is not known and is never filled in later.
   */
  allergenStatus?: AllergenStatus;
}

export type AllergenStatus = 'checked' | 'guessed' | 'unsure';

/** A part of a meal with its own "how much was eaten": the bowl, or a bottle given alongside it. */
export interface ConsumptionGroup {
  kind: 'bowl' | 'separate';
  /** Share eaten, 0-1. */
  fraction: number;
  /** Measured amount prepared and eaten, in the same unit, when the person entered amounts. */
  prepared?: { qty: number; unit: Unit };
  eaten?: { qty: number; unit: Unit };
}

export type KcalStatus = 'complete' | 'partial' | 'unknown';

export interface Entry {
  _id: string;
  who: Who;
  kind: EntryKind;
  time: string;
  label?: string;
  items: EntryItem[];
  /** Share of the meal actually eaten (baby meals), 0-1. */
  fractionEaten: number;
  /** Parts of the meal with their own share eaten. Unset on older entries (one group at fractionEaten). */
  groups?: ConsumptionGroup[];
  /** Direct nursing. Calories are only counted when a volume was actually measured. */
  nursing?: { side?: 'left' | 'right' | 'both'; minutes?: number; volumeMl?: number };
  /** A bottle of expressed milk or prepared formula. */
  feed?: { type: 'breast_milk' | 'formula'; offered?: number; unit: Unit };
  /** Known calories actually eaten. Unknown items add nothing: check kcalStatus. */
  totalKcal: number;
  /** Known calories of everything prepared, before the share eaten. */
  wholeKcal?: number;
  /** Known calories eaten, split by milk, formula and solids. */
  kcalBy?: Record<FoodCategory, number>;
  /** complete: every item has calories. partial: some do. unknown: none do. Unset on older entries. */
  kcalStatus?: KcalStatus;
  unknownCount?: number;
  kcalEstimated?: boolean;
  allergens: Allergen[];
  notes?: string;
  /** Made up by the phone for each new entry, so a repeated save is not stored twice. */
  clientId?: string;
  /** Set when this entry is a portion taken from a prepared batch. */
  batchId?: string;
  createdAt?: string;
}

export type EntryInput = Omit<Entry, '_id' | 'totalKcal' | 'allergens' | 'createdAt' | 'kcalEstimated'>;

export const REACTION_TYPES = [
  'rash',
  'hives',
  'vomiting',
  'fussy',
  'diarrhea',
  'mucus_stool',
  'blood_stool',
  'congestion',
  'constipation',
  'other',
] as const;
export type ReactionType = (typeof REACTION_TYPES)[number];

export const REACTION_LABELS: Record<ReactionType, string> = {
  rash: 'Rash / eczema',
  hives: 'Hives',
  vomiting: 'Vomiting',
  fussy: 'Fussy / gassy',
  diarrhea: 'Diarrhea',
  mucus_stool: 'Mucus in stool',
  blood_stool: 'Blood in stool',
  congestion: 'Congestion',
  constipation: 'Constipation',
  other: 'Other',
};

export interface Reaction {
  _id: string;
  time: string;
  types: ReactionType[];
  severity: 1 | 2 | 3 | 4 | 5;
  /** What "Other" was, in the parent's words. */
  otherText?: string;
  /** When the symptoms settled, if recorded. */
  endTime?: string;
  notes?: string;
  clientId?: string;
  /** Each vomit (or other repeated event) during this reaction, oldest first. */
  episodes?: ReactionEpisode[];
  createdAt?: string;
}
export interface ReactionEpisode {
  _id: string;
  time: string;
  note?: string;
}
export type ReactionInput = Omit<Reaction, '_id' | 'createdAt' | 'episodes'>;

/** Plain-language names for the 1-5 scale. Descriptive only: not a clinical grading. */
export const SEVERITY_LABELS: Record<number, string> = { 1: 'Very mild', 2: 'Mild', 3: 'Moderate', 4: 'Strong', 5: 'Severe' };

export interface Growth {
  _id: string;
  date: string;
  weightKg?: number;
  lengthCm?: number;
  notes?: string;
}
export type GrowthInput = Omit<Growth, '_id'>;

export interface SavedMeal {
  _id: string;
  name: string;
  who: Who;
  /** Ingredient lines, one per line. */
  text: string;
  useCount: number;
  lastUsedAt?: string;
  /** Measured amount the finished recipe makes, e.g. 200 g or 6 tbsp. */
  yield?: { qty: number; unit: Unit };
  /** Food chosen for a line (line text -> food id), e.g. which formula "formula" means. */
  pins?: Record<string, string>;
  favorite?: boolean;
}
export type SavedMealInput = Pick<SavedMeal, 'name' | 'who' | 'text'> & Partial<Pick<SavedMeal, 'yield' | 'pins' | 'favorite'>>;

export interface Settings {
  babyName: string;
  birthDate?: string;
  sex?: 'male' | 'female';
  dailyKcalTarget: number;
  /** Show progress against the daily target on Today and Insights. */
  showKcalTarget?: boolean;
  /** No longer used: nursing calories are never worked out from minutes. Kept so old settings still load. */
  nursingKcalPerMinute: number;
  reactionWindowHours: { min: number; max: number };
  /**
   * What a spoon or cup of "formula" means when the line does not say. 'ask' (default): the meal form asks each time.
   * 'prepared': the family always spoons formula that is already mixed with water, so it is read that way.
   * Lines that say "powder" or use scoops are powder regardless.
   */
  formulaSpoons?: 'ask' | 'prepared';
}

/** One day of the baby's logged intake. */
export interface DayTotals {
  /** none: nothing logged. partial: something logged has unknown calories. complete: every logged item is known. */
  status: 'none' | 'complete' | 'partial';
  /** Known calories eaten (full precision). */
  kcal: number;
  by: Record<FoodCategory, number>;
  /** Items or nursing sessions whose calories are not known. */
  unknownItems: number;
  /** True when part of the total uses generic estimates (for example typical breast milk values). */
  estimated: boolean;
  /** Expressed breast milk and prepared formula drunk, in ml. */
  milkMl: number;
  formulaMl: number;
  bottles: number;
  nursingSessions: number;
  nursingMinutes: number;
  solidMeals: number;
  solidKcal: number;
  feeds: number;
  /** Solid meals whose every item has known calories, and the solid calories in those meals. Used for the per-meal mean. */
  knownSolidMeals: number;
  knownSolidMealKcal: number;
  /** Milk and formula drunk from bottles (feeds that are only milk or only formula), in ml. */
  bottleMilkMl: number;
  bottleFormulaMl: number;
  /** Milk and prepared formula eaten as an ingredient of a solid meal, in ml. Bottle plus bowl equals milkMl / formulaMl. */
  bowlMilkMl: number;
  bowlFormulaMl: number;
}
export interface RangeDay extends DayTotals {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  reactions: number;
}

export interface DaySummary {
  date: string;
  target: number;
  babyKcal: number;
  babyKcalMeals: number;
  babyKcalNursing: number;
  totals: DayTotals;
  entries: Entry[];
  reactions: Reaction[];
}

export interface ParsedLine {
  raw: string;
  label?: string;
  qty: number;
  unit: Unit;
  /** True when no unit was written and "serving" was assumed. */
  unitAssumed: boolean;
  foodText: string;
}

export interface ResolvedLine extends ParsedLine {
  food?: Pick<Food, '_id' | 'name' | 'kcalPer100g' | 'density' | 'gramsPer' | 'allergens' | 'category' | 'prep' | 'estimated' | 'perUnit' | 'noWeightBasis'> & { source?: FoodSource };
  matchScore: number;
  grams?: number;
  kcal?: number;
  allergens: Allergen[];
  /**
   * Why calories could not be worked out, if they couldn't.
   * needs_prep: "formula" was written without saying prepared or powder, so a person has to choose.
   */
  problem?: 'no_food' | 'unit_unknown' | 'needs_prep';
}

/** A product found by barcode that is not saved as a food yet. */
export interface BarcodeProduct {
  barcode: string;
  name: string;
  brand?: string;
  kcalPer100g?: number;
  /** Calories per 100 ml, when the product is measured by volume. Kept apart from kcalPer100g: ml are not grams. */
  kcalPer100ml?: number;
  /** Calories in one serving (one pouch, one jar), as printed. */
  kcalPerServing?: number;
  /** Grams in one serving, when the label gives a weight. */
  servingGrams?: number;
  /** Millilitres in one serving, when the label gives a volume. */
  servingMl?: number;
  servingText?: string;
  allergens: Allergen[];
  source: 'openfoodfacts' | 'usda' | 'label';
  /** Ingredient list read from a label photo */
  ingredients?: string;
  /** Infant formula, when the source says so. A tin of powder prints two columns: per 100 g of powder (kcalPer100g) and per 100 ml once mixed (kcalPer100ml). */
  category?: FoodCategory;
  /** For formula: what is in the package, dry powder or ready-to-drink liquid. */
  prep?: PrepState;
  /** Grams in one level scoop, when printed. */
  scoopGrams?: number;
}

export type BarcodeLookup = { found: 'food'; food: Food } | { found: 'product'; product: BarcodeProduct };

/** Digits only; UPC-A (12) is stored as EAN-13 with a leading zero so both scans match. */
export function normalizeBarcode(code: string): string {
  const d = code.replace(/\D/g, '');
  return d.length === 12 ? '0' + d : d;
}

/**
 * One specific preparation of food with a measured amount, eaten in several portions at different times.
 * Preparing a batch adds nothing to any day: only the portions logged from it count, each as its own entry.
 * "Remaining" is bookkeeping (prepared minus logged minus discarded). It says nothing about whether food is safe to keep.
 */
export interface Batch {
  _id: string;
  name: string;
  preparedAt: string;
  /** The ingredients as they were worked out when the batch was made. Later edits to a food do not change them. */
  items: EntryItem[];
  /** Calories in the whole batch that are known. */
  wholeKcal: number;
  kcalStatus: 'complete' | 'partial' | 'unknown';
  kcalEstimated?: boolean;
  allergens: Allergen[];
  /** The measured amount that was made. */
  yield: { qty: number; unit: Unit };
  discards: Array<{ qty: number; at: string; note?: string }>;
  notes?: string;
  /** Filled in by the server when listing: the portions logged from this batch, newest first. */
  portions?: Array<{ entryId: string; time: string; qty: number; kcal: number }>;
  createdAt?: string;
}

/** How much of a batch one portion entry took: its eaten share of the bowl times the batch's prepared amount. */
export function portionQty(entry: Pick<Entry, 'groups'>, batchYield: { qty: number }): number {
  const f = entry.groups?.[0]?.fraction ?? 1;
  return Math.round(f * batchYield.qty * 1000) / 1000;
}

/** Prepared minus logged minus discarded, never below zero. */
export function batchBalance(b: Pick<Batch, 'yield' | 'discards' | 'portions'>): { logged: number; discarded: number; remaining: number } {
  const logged = (b.portions ?? []).reduce((s, p) => s + p.qty, 0);
  const discarded = b.discards.reduce((s, d) => s + d.qty, 0);
  return { logged, discarded, remaining: Math.max(0, Math.round((b.yield.qty - logged - discarded) * 1000) / 1000) };
}
