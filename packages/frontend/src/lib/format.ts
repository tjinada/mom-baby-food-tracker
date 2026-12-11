import { ALLERGEN_LABELS, UNIT_LABELS, VOLUME_ML, type Allergen, type Unit } from '@mbft/shared';

/** Calories for display: rounded once, here. "?" when not known. */
export const kcal = (n?: number) => (n === undefined ? '?' : `${Math.round(n)}`);

/** Up to `places` decimals without trailing zeros: 1.5, 120, 6.91. */
export function num(n: number, places = 1): string {
  const f = 10 ** places;
  return String(Math.round(n * f) / f);
}

export function qtyText(qty: number, unit: Unit): string {
  const fr: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾', '0.333': '⅓', '0.667': '⅔' };
  const whole = Math.floor(qty);
  const rest = Math.round((qty - whole) * 1000) / 1000;
  const q = fr[String(rest)] ? `${whole || ''}${fr[String(rest)]}` : String(Math.round(qty * 100) / 100);
  if (unit === 'serving') return q;
  const plural: Partial<Record<Unit, string>> = { cup: 'cups', scoop: 'scoops', pouch: 'pouches', jar: 'jars', piece: 'pieces', slice: 'slices' };
  return `${q} ${qty > 1 && plural[unit] ? plural[unit] : unitLabel(unit)}`;
}

/** "fl oz" for the volume ounce, so it is never read as a weight. */
export const unitLabel = (u: Unit) => (u === 'oz' ? 'fl oz' : UNIT_LABELS[u]);

export const allergenLabel = (a: Allergen) => ALLERGEN_LABELS[a];

/** Parse what a person typed in an amount box: "1.5", "1,5", "½", "1 1/2". Undefined when it is not a number. */
export function parseAmount(text: string): number | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return undefined;
  const fr: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
  let m = /^(\d+)?\s*([½¼¾⅓⅔])$/.exec(t);
  if (m) return (m[1] ? parseInt(m[1], 10) : 0) + fr[m[2]];
  m = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(t);
  if (m && Number(m[3]) > 0) return (m[1] ? parseInt(m[1], 10) : 0) + parseInt(m[2], 10) / parseInt(m[3], 10);
  if (/^\d*\.?\d+$/.test(t) || /^\d+\.$/.test(t)) return parseFloat(t);
  return undefined;
}

/** The spoon and cup sizes every volume is worked out with. Stated wherever a spoon is turned into ml. */
export const MEASURE_NOTE = `Spoons and cups are US measures: 1 tbsp = ${num(VOLUME_ML.tbsp!, 2)} ml, 1 tsp = ${num(VOLUME_ML.tsp!, 2)} ml, 1 cup = ${num(VOLUME_ML.cup!, 1)} ml. A 15 ml metric spoon holds about 1.4% more. When a food has its own spoon weight saved, that weight is used instead.`;
