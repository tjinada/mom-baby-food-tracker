import type { Unit } from './types.js';

const UNIT_ALIASES: Array<[RegExp, Unit]> = [
  [/^(tbsps?|tbs|tbl|tablespoons?|T)$/, 'tbsp'],
  [/^(tsps?|teaspoons?|t)$/, 'tsp'],
  [/^(cups?|c)$/, 'cup'],
  [/^(ml|mls|millilit(er|re)s?)$/i, 'ml'],
  [/^(l|lit(er|re)s?)$/i, 'l'],
  [/^(fl\.?\s?oz|oz|ounces?)$/i, 'oz'],
  [/^(g|gr|grams?|gms?)$/i, 'g'],
  [/^(kg|kgs|kilograms?)$/i, 'kg'],
  [/^(scoops?)$/i, 'scoop'],
  [/^(pouch|pouches)$/i, 'pouch'],
  [/^(jars?)$/i, 'jar'],
  [/^(pieces?|pcs?)$/i, 'piece'],
  [/^(slices?)$/i, 'slice'],
  [/^(servings?|portions?)$/i, 'serving'],
];

/** Map a written unit to a known unit. Case matters only for T (tbsp) vs t (tsp). */
export function normalizeUnit(word: string): Unit | undefined {
  const w = word.trim().replace(/\.$/, '');
  for (const [re, unit] of UNIT_ALIASES) {
    if (re.flags.includes('i') ? re.test(w) : re.test(w) || (w.length > 1 && re.test(w.toLowerCase()))) {
      return unit;
    }
  }
  return undefined;
}

export const UNIT_LABELS: Record<Unit, string> = {
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'L',
  tsp: 'tsp',
  tbsp: 'tbsp',
  cup: 'cup',
  oz: 'oz',
  scoop: 'scoop',
  pouch: 'pouch',
  jar: 'jar',
  piece: 'piece',
  slice: 'slice',
  serving: 'serving',
};
