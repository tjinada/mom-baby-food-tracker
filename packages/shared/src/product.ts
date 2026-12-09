import type { BarcodeProduct, LabelBasis, Unit } from './types.js';
import { normalizeUnit } from './units.js';
import { parseQuantity } from './parser.js';

export interface ServingText {
  /** The household part: "1 pouch", "2 tbsp", "1/4 cup". */
  household?: { qty: number; unit: Unit };
  /** Grams, when the text gives a weight. */
  grams?: number;
  /** Millilitres, when the text gives a volume. Never treated as grams. */
  ml?: number;
}

const number = (s: string) => parseFloat(s.replace(',', '.'));

/** Read a printed serving size such as "1 pouch (128 mL)", "2 tbsp (32 g)" or "128 ml". */
export function parseServingText(text?: string): ServingText {
  if (!text) return {};
  const out: ServingText = {};
  const g = /(\d+(?:[.,]\d+)?)\s*(g|grams?|grammes?)\b/i.exec(text);
  if (g && number(g[1]) > 0) out.grams = number(g[1]);
  const ml = /(\d+(?:[.,]\d+)?)\s*(ml|millilit(?:er|re)s?)\b/i.exec(text);
  const l = /(\d+(?:[.,]\d+)?)\s*(l|lit(?:er|re)s?)\b/i.exec(text);
  if (ml && number(ml[1]) > 0) out.ml = number(ml[1]);
  else if (l && number(l[1]) > 0) out.ml = number(l[1]) * 1000;
  // Labels often print it as "Per 1 pouch (128 mL)" or "Serving size: 2 tbsp (32 g)"
  const lead = /^\s*(?:(?:per|pour|serving size|serving|portion)\b\s*:?\s*)?([\d.,/\s½¼¾⅓⅔]+?)\s*([a-zA-Z]+)/i.exec(text);
  if (lead) {
    const qty = parseQuantity(lead[1].trim().replace(',', '.'));
    const unit = normalizeUnit(lead[2]);
    if (qty && qty > 0 && unit && !['g', 'kg', 'ml', 'l'].includes(unit)) out.household = { qty, unit };
  }
  return out;
}

/**
 * The calories of a scanned product as they would be typed from its label, when the data allows it:
 * "120 kcal per 1 pouch (128 ml)". Undefined when only a per-100 g figure is known.
 * A volume is carried as a volume; nothing here turns ml into grams.
 */
export function productLabel(p: Pick<BarcodeProduct, 'kcalPerServing' | 'kcalPer100ml' | 'servingGrams' | 'servingMl' | 'servingText'>): LabelBasis | undefined {
  const sv = parseServingText(p.servingText);
  const grams = p.servingGrams ?? sv.grams;
  const ml = p.servingMl ?? sv.ml;
  let kcal = p.kcalPerServing;
  // Per 100 ml and a serving in ml give the serving's calories exactly, with no density involved
  if (kcal === undefined && p.kcalPer100ml !== undefined && ml) kcal = (p.kcalPer100ml * ml) / 100;
  if (kcal === undefined || !(kcal >= 0)) return undefined;
  if (sv.household) return { kcal, qty: sv.household.qty, unit: sv.household.unit, ...(grams ? { grams } : {}), ...(ml && !grams ? { ml } : {}) };
  if (grams) return { kcal, qty: grams, unit: 'g' };
  if (ml) return { kcal, qty: 1, unit: 'serving', ml };
  return undefined;
}
