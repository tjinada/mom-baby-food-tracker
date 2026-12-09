import { ALLERGEN_LABELS, UNIT_LABELS, type Allergen, type Unit } from '@mbft/shared';

export const kcal = (n?: number) => (n === undefined ? '?' : `${Math.round(n)}`);

export function qtyText(qty: number, unit: Unit): string {
  const fr: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾', '0.333': '⅓', '0.667': '⅔' };
  const whole = Math.floor(qty);
  const rest = Math.round((qty - whole) * 1000) / 1000;
  const q = fr[String(rest)] ? `${whole || ''}${fr[String(rest)]}` : String(Math.round(qty * 100) / 100);
  if (unit === 'serving') return q;
  const plural: Partial<Record<Unit, string>> = { cup: 'cups', scoop: 'scoops', pouch: 'pouches', jar: 'jars', piece: 'pieces', slice: 'slices' };
  return `${q} ${qty > 1 && plural[unit] ? plural[unit] : UNIT_LABELS[unit]}`;
}

export const allergenLabel = (a: Allergen) => ALLERGEN_LABELS[a];
