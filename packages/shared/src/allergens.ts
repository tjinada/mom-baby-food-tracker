import type { Allergen } from './types.js';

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
