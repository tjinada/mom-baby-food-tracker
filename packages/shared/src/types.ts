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
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type FoodInput = Omit<Food, '_id' | 'createdAt' | 'updatedAt'>;

export type Who = 'baby' | 'mom';
export type EntryKind = 'meal' | 'nursing';

export interface EntryItem {
  /** Original text line, e.g. "3.5 tbsp formula". */
  raw: string;
  foodId?: string;
  foodName: string;
  qty: number;
  unit: Unit;
  grams?: number;
  /** Calories for the full amount listed (before fraction eaten). */
  kcal: number;
  /** True when calories were typed by hand. */
  manualKcal?: boolean;
  allergens: Allergen[];
}

export interface Entry {
  _id: string;
  who: Who;
  kind: EntryKind;
  time: string;
  label?: string;
  items: EntryItem[];
  /** Share of the meal actually eaten (baby meals), 0-1. */
  fractionEaten: number;
  nursing?: { side: 'left' | 'right' | 'both'; minutes: number };
  /** Calories actually eaten (sum of items × fractionEaten, or nursing estimate). */
  totalKcal: number;
  kcalEstimated?: boolean;
  allergens: Allergen[];
  notes?: string;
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
  notes?: string;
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
}
export type SavedMealInput = Pick<SavedMeal, 'name' | 'who' | 'text'>;

export interface Settings {
  babyName: string;
  birthDate?: string;
  sex?: 'male' | 'female';
  dailyKcalTarget: number;
  /** Estimated calories per minute of nursing (shown as an estimate). */
  nursingKcalPerMinute: number;
  reactionWindowHours: { min: number; max: number };
}

export interface DaySummary {
  date: string;
  target: number;
  babyKcal: number;
  babyKcalMeals: number;
  babyKcalNursing: number;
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
  food?: Pick<Food, '_id' | 'name' | 'kcalPer100g' | 'density' | 'gramsPer' | 'allergens'>;
  matchScore: number;
  grams?: number;
  kcal?: number;
  allergens: Allergen[];
  /** Why calories could not be worked out, if they couldn't. */
  problem?: 'no_food' | 'unit_unknown';
}

/** A product found by barcode that is not saved as a food yet. */
export interface BarcodeProduct {
  barcode: string;
  name: string;
  brand?: string;
  kcalPer100g?: number;
  /** Grams in one serving, when the label gives it. */
  servingGrams?: number;
  servingText?: string;
  allergens: Allergen[];
  source: 'openfoodfacts' | 'usda' | 'label';
  /** Ingredient list read from a label photo */
  ingredients?: string;
}

export type BarcodeLookup = { found: 'food'; food: Food } | { found: 'product'; product: BarcodeProduct };

/** Digits only; UPC-A (12) is stored as EAN-13 with a leading zero so both scans match. */
export function normalizeBarcode(code: string): string {
  const d = code.replace(/\D/g, '');
  return d.length === 12 ? '0' + d : d;
}
