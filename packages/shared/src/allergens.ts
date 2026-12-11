import type { Allergen, AllergenStatus, EntryItem } from './types.js';

// Dishes that normally contain wheat (and so gluten). Mom's meals are free text, so common dishes are listed too.
const WHEATY =
  'pizza|bagels?|sandwich(es)?|burgers?|buns?|wraps?|flour tortillas?|muffins?|pancakes?|waffles?|cakes?|cookies?|croissants?|pastr(y|ies)|donuts?|doughnuts?|dumplings?|ramen|udon|spaghetti|macaroni|lasagn[ae]|pita|paratha|samosas?|french toast|soy sauce|breaded';

// Keywords that suggest an allergen. Checked against lower-cased food names.
const RULES: Array<{ allergen: Allergen; include: RegExp; exclude?: RegExp }> = [
  { allergen: 'soy', include: /\b(soy|soya|soybeans?|tofu|bean curd|edamame|miso|tempeh|natto|shoyu|tamari|teriyaki|soy lecithin)\b/ },
  {
    allergen: 'dairy',
    include:
      /\b(milk|cheese|yog(h)?urt|butter|cream|whey|casein|ghee|paneer|curd|kefir|formula|custard|ice cream|gelato|latte|cappuccino|mocha|flat white|milkshake|lassi|raita|tzatziki|pizza|alfredo|ricotta|mozzarella|parmesan|cheddar|feta|queso|cheesecake)\b/,
    exclude:
      /\b((coconut|almond|oat|rice|soy|cashew|vegan|dairy[- ]free)( milk)? (latte|cappuccino|mocha|flat white|yog(h)?urt|ice cream|cream|cheese|pizza)|breast ?milk|bean curd|almond milk|oat milk|rice milk|soy milk|cashew milk|(almond|peanut|cashew|nut|seed|sunflower|apple|shea|cocoa) butter|soy formula|amino acid formula)\b/,
  },
  { allergen: 'egg', include: /\b(eggs?|egg yolk|mayo|mayonnaise|aioli|omelet(te)?|frittata|quiche|french toast|meringue)\b/ },
  { allergen: 'wheat', include: new RegExp(`\\b(wheat|bread|pasta|noodles?|flour|crackers?|roti|chapati|naan|couscous|semolina|cereal bar|toast|biscuits?|teething biscuits?|puffs?|${WHEATY})\\b`), exclude: /\b(rice noodles?|rice crackers?|rice cakes?|buckwheat|corn tortillas?)\b/ },
  { allergen: 'gluten', include: new RegExp(`\\b(wheat|barley|rye|malt|spelt|bread|pasta|flour|couscous|semolina|roti|naan|toast|${WHEATY})\\b`), exclude: /\b(buckwheat|rice cakes?|corn tortillas?)\b/ },
  { allergen: 'peanut', include: /\b(peanuts?|groundnuts?|peanut butter|satay|pad thai|kung pao)\b/ },
  { allergen: 'tree_nut', include: /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|nut butter|praline|marzipan|nutella)\b/ },
  { allergen: 'fish', include: /\b(fish|sushi|sashimi|salmon|tuna|cod|tilapia|sardines?|mackerel|anchov(y|ies)|halibut|trout|haddock)\b/ },
  { allergen: 'shellfish', include: /\b(shrimp|prawns?|crab|lobster|clams?|mussels?|oysters?|scallops?|crayfish)\b/ },
  { allergen: 'sesame', include: /\b(sesame|tahini|hummus|halva)\b/ },
  { allergen: 'corn', include: /\b(corn|maize|polenta|cornmeal|cornstarch|grits)\b/ },
];

/** Guess allergen tags from a food name. The user can always correct them. */
export function guessAllergens(name: string): Allergen[] {
  const n = name.toLowerCase();
  const out: Allergen[] = [];
  for (const r of RULES) {
    if (!r.include.test(n)) continue;
    if (r.exclude) {
      // Remove excluded phrases and re-test, so "almond butter with cheese" still counts as dairy
      const stripped = n.replace(new RegExp(r.exclude.source, 'g'), ' ');
      if (!r.include.test(stripped)) continue;
    }
    out.push(r.allergen);
  }
  return out;
}

/** How sure one logged line's tags were. Older entries only say so when a person reviewed the line. */
export function itemAllergenStatus(it: Pick<EntryItem, 'allergenStatus' | 'allergensReviewed' | 'allergensUnsure'>): AllergenStatus | 'not_recorded' {
  if (it.allergenStatus) return it.allergenStatus;
  if (it.allergensUnsure) return 'unsure';
  if (it.allergensReviewed) return 'checked';
  return 'not_recorded';
}

export interface AllergenCertainty {
  /** Tags on at least one line a person checked. Checked means the tags were reviewed, not that an allergy is confirmed. */
  checked: Allergen[];
  /** Tags that only appear on lines nobody checked: a guess from the name, or status not recorded. */
  suggested: Allergen[];
  /** Lines the person marked "not sure". */
  unsureLines: number;
  /** Lines with no tags that nobody checked: nothing was found, which does not show the food is free of allergens. */
  uncheckedEmptyLines: number;
  /** Lines a person checked and found no allergens on. */
  checkedEmptyLines: number;
  lines: number;
}

/** Split an entry's tags by how sure they were when logged, so a summary never presents a guess as checked. */
export function allergenCertainty(items: Array<Pick<EntryItem, 'allergens' | 'allergenStatus' | 'allergensReviewed' | 'allergensUnsure'>>): AllergenCertainty {
  const checked = new Set<Allergen>();
  const other = new Set<Allergen>();
  let unsureLines = 0;
  let uncheckedEmptyLines = 0;
  let checkedEmptyLines = 0;
  for (const it of items) {
    const st = itemAllergenStatus(it);
    if (st === 'unsure') unsureLines++;
    if (st === 'checked') {
      if (it.allergens.length === 0) checkedEmptyLines++;
      it.allergens.forEach((a) => checked.add(a));
    } else {
      if (it.allergens.length === 0 && st !== 'unsure') uncheckedEmptyLines++;
      it.allergens.forEach((a) => other.add(a));
    }
  }
  return { checked: [...checked], suggested: [...other].filter((a) => !checked.has(a)), unsureLines, uncheckedEmptyLines, checkedEmptyLines, lines: items.length };
}

/** One line of plain text for exports: "Checked: Dairy. Suggested, not checked: Soy, Wheat." */
export function allergenCertaintyText(c: AllergenCertainty, label: (a: Allergen) => string): string {
  const parts: string[] = [];
  if (c.checked.length) parts.push(`Checked: ${c.checked.map(label).join(', ')}`);
  if (c.suggested.length) parts.push(`Suggested, not checked: ${c.suggested.map(label).join(', ')}`);
  if (c.unsureLines) parts.push(`${c.unsureLines} item${c.unsureLines === 1 ? '' : 's'} marked not sure`);
  if (!c.checked.length && !c.suggested.length) {
    if (c.lines > 0 && c.checkedEmptyLines === c.lines) parts.push('No allergens, checked');
    else if (!c.unsureLines) parts.push('None found, not checked');
  }
  return parts.join('. ');
}
