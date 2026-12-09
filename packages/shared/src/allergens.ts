import type { Allergen } from './types.js';

// Keywords that suggest an allergen. Checked against lower-cased food names.
const RULES: Array<{ allergen: Allergen; include: RegExp; exclude?: RegExp }> = [
  { allergen: 'soy', include: /\b(soy|soya|soybeans?|tofu|edamame|miso|tempeh|natto|shoyu|tamari|soy lecithin)\b/ },
  {
    allergen: 'dairy',
    include: /\b(milk|cheese|yog(h)?urt|butter|cream|whey|casein|ghee|paneer|curd|kefir|formula|custard|ice cream)\b/,
    exclude:
      /\b(breast ?milk|coconut milk|almond milk|oat milk|rice milk|soy milk|cashew milk|(almond|peanut|cashew|nut|seed|sunflower|apple|shea|cocoa) butter|soy formula|amino acid formula)\b/,
  },
  { allergen: 'egg', include: /\b(eggs?|egg yolk|mayo|mayonnaise|omelet(te)?|meringue)\b/ },
  { allergen: 'wheat', include: /\b(wheat|bread|pasta|noodles?|flour|crackers?|roti|chapati|naan|couscous|semolina|cereal bar|toast|biscuits?|teething biscuits?|puffs?)\b/, exclude: /\b(rice noodles?|rice crackers?|buckwheat)\b/ },
  { allergen: 'gluten', include: /\b(wheat|barley|rye|malt|spelt|bread|pasta|flour|couscous|semolina|roti|naan|toast)\b/, exclude: /\bbuckwheat\b/ },
  { allergen: 'peanut', include: /\b(peanuts?|groundnuts?|peanut butter|satay)\b/ },
  { allergen: 'tree_nut', include: /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|nut butter|praline|marzipan|nutella)\b/ },
  { allergen: 'fish', include: /\b(fish|salmon|tuna|cod|tilapia|sardines?|mackerel|anchov(y|ies)|halibut|trout|haddock)\b/ },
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
