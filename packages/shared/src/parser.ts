import type { ParsedLine, Unit } from './types.js';
import { normalizeUnit } from './units.js';

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};
const UF = Object.keys(UNICODE_FRACTIONS).join('');

// A quantity: "1", "3.5", "1/2", "1 1/2", "½", "1½", "1 ½"
const QTY = `(?:\\d+(?:[.,]\\d+)?\\s*[${UF}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?|[${UF}])`;
const QTY_RE = new RegExp(`^(${QTY})`);
// Split "½ tbsp almond butter with ½ tbsp water" into two ingredients
const SPLIT_RE = new RegExp(`\\s*(?:\\bwith\\b|\\band\\b|\\+|,(?=\\s)|;|&)\\s*(?=${QTY})`, 'i');

export function parseQuantity(text: string): number | undefined {
  const t = text.trim().replace(',', '.');
  let m = t.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*([${UF}])$`));
  if (m) return parseFloat(m[1]) + UNICODE_FRACTIONS[m[2]];
  m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / parseInt(m[3], 10);
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return parseInt(m[1], 10) / parseInt(m[2], 10);
  if (t.length === 1 && UNICODE_FRACTIONS[t] !== undefined) return UNICODE_FRACTIONS[t];
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  return undefined;
}

function round(n: number, places = 3): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/**
 * Parse one ingredient written the way people text it:
 *   "3.5 tbsp formula", "½ tbsp almond butter", "Snack 1tbsp banana puree", "3 tbsp barley pouch"
 */
export function parseIngredient(input: string): ParsedLine | undefined {
  let raw = input.trim().replace(/^[-*•·]\s*/, '');
  if (!raw) return undefined;

  // Leading words before the first number are a label ("Snack", "Breakfast:")
  let label: string | undefined;
  let trailingName: string | undefined;
  const firstQty = raw.search(new RegExp(`(?:^|\\s)${QTY}`));
  if (firstQty > 0) {
    const lead = raw.slice(0, firstQty).trim().replace(/[:\-–,]+$/, '').trim();
    const tail = raw.slice(firstQty).trim();
    // "Breast milk 100ml": the name comes first and only an amount follows
    const tailOnlyAmount = new RegExp(`^${QTY}\\s*(fl\\.?\\s?oz|[A-Za-z]+\\.?)?$`).exec(tail);
    if (lead && tailOnlyAmount && (!tailOnlyAmount[1] || normalizeUnit(tailOnlyAmount[1]))) {
      trailingName = lead;
      raw = tail;
    } else if (lead && lead.split(/\s+/).length <= 3) {
      label = lead;
      raw = tail;
    }
  }

  let qty = 1;
  let rest = raw;
  const qm = raw.match(QTY_RE);
  if (qm) {
    qty = parseQuantity(qm[1]) ?? 1;
    rest = raw.slice(qm[1].length).trim();
  }

  // Unit: "tbsp", "1tbsp" (no space handled since QTY stops at letters), "fl oz"
  let unit: Unit | undefined;
  const um = rest.match(/^(fl\.?\s?oz|[A-Za-z]+\.?)(?=\s|$)/);
  if (um) {
    unit = normalizeUnit(um[1]);
    if (unit) rest = rest.slice(um[1].length).trim();
  }
  rest = rest.replace(/^of\s+/i, '').trim();
  if (!rest && trailingName) rest = trailingName;
  if (!rest) return undefined;

  return {
    raw: input.trim(),
    label,
    qty: round(qty),
    unit: unit ?? 'serving',
    unitAssumed: !unit,
    foodText: rest,
  };
}

/** Parse a whole pasted meal: one ingredient per line; "x with y" splits into two. */
export function parseMealText(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(SPLIT_RE).filter((p) => p.trim());
    let label: string | undefined;
    parts.forEach((part, i) => {
      const parsed = parseIngredient(part);
      if (!parsed) return;
      if (i === 0) label = parsed.label;
      else if (!parsed.label && label) parsed.label = label;
      if (parts.length > 1) parsed.raw = part.trim();
      out.push(parsed);
    });
  }
  return out;
}
