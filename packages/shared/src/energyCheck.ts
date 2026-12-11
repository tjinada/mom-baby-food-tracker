/**
 * Plausibility checks for an energy value that came from outside (USDA, a barcode database, a label photo).
 * Nothing here changes a value: a flag only says why a person should look at the label before using it.
 */

/** Pure fat has about 900 kcal per 100 g, so no food can have more. */
export const MAX_KCAL_PER_100G = 900;
/** The standard conversion, used only when the source itself says its value is in kilojoules. */
export const KJ_PER_KCAL = 4.184;

export interface EnergyFacts {
  /** Energy the source lists in kcal, per 100 g (or per 100 ml). */
  kcalPer100?: number;
  /** Energy the source lists in kJ, per 100 g (or per 100 ml). */
  kjPer100?: number;
  fatG?: number;
  carbG?: number;
  proteinG?: number;
}

export type EnergyFlagCode = 'missing' | 'from_kj' | 'impossible' | 'kj_mismatch' | 'macro_mismatch';

export interface EnergyFlag {
  code: EnergyFlagCode;
  /** True when the value must not be used until a person has entered the figure from the label. */
  blocking: boolean;
  message: string;
}

export interface EnergyReview {
  /** The kcal figure to show: the source's kcal value, or its kJ value converted when kJ is all it gives. */
  kcalPer100?: number;
  flags: EnergyFlag[];
  /** True when any flag is blocking. */
  needsReview: boolean;
}

const n1 = (v: number) => String(Math.round(v * 10) / 10);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function reviewEnergy(f: EnergyFacts): EnergyReview {
  const flags: EnergyFlag[] = [];
  const kcalGiven = fin(f.kcalPer100) && f.kcalPer100 >= 0 ? f.kcalPer100 : undefined;
  const kjGiven = fin(f.kjPer100) && f.kjPer100 >= 0 ? f.kjPer100 : undefined;
  let kcal = kcalGiven;

  if (kcal === undefined && kjGiven !== undefined) {
    kcal = kjGiven / KJ_PER_KCAL;
    flags.push({ code: 'from_kj', blocking: false, message: `The source lists energy only in kilojoules (${n1(kjGiven)} kJ per 100 g). It is shown as ${n1(kcal)} kcal using 1 kcal = 4.184 kJ.` });
  }
  if (kcal === undefined) {
    flags.push({ code: 'missing', blocking: true, message: 'The source lists no energy value for this food.' });
    return { flags, needsReview: true };
  }
  if (kcal > MAX_KCAL_PER_100G) {
    flags.push({
      code: 'impossible',
      blocking: true,
      message: `${n1(kcal)} kcal per 100 g is higher than any food can have (pure fat is about ${MAX_KCAL_PER_100G}). The source may have the wrong unit or serving size. Check the product label.`,
    });
  }
  if (kcalGiven !== undefined && kjGiven !== undefined) {
    const fromKj = kjGiven / KJ_PER_KCAL;
    if (Math.abs(fromKj - kcalGiven) > Math.max(5, 0.1 * Math.max(fromKj, kcalGiven))) {
      flags.push({ code: 'kj_mismatch', blocking: true, message: `The source gives ${n1(kcalGiven)} kcal and ${n1(kjGiven)} kJ per 100 g, which do not agree (${n1(kjGiven)} kJ is ${n1(fromKj)} kcal). Check the product label.` });
    }
  }
  // Fat 9, carbohydrate 4 and protein 4 kcal per gram. Fibre, sugar alcohols and rounding make this rough,
  // so only a large gap is flagged, and "too high" only when all three are listed.
  const have = [f.fatG, f.carbG, f.proteinG].filter(fin).length;
  if (have > 0 && !flags.some((x) => x.code === 'impossible')) {
    const macro = 9 * (fin(f.fatG) ? f.fatG : 0) + 4 * (fin(f.carbG) ? f.carbG : 0) + 4 * (fin(f.proteinG) ? f.proteinG : 0);
    const tooLow = macro > 40 && kcal < 0.5 * macro;
    const tooHigh = have === 3 && kcal > 40 && kcal > 1.6 * macro + 20;
    if (tooLow || tooHigh) {
      flags.push({
        code: 'macro_mismatch',
        blocking: true,
        message: `The listed energy (${n1(kcal)} kcal per 100 g) does not fit the listed fat, carbohydrate and protein, which add up to about ${Math.round(macro)} kcal. Check the product label.`,
      });
    }
  }
  return { kcalPer100: kcal, flags, needsReview: flags.some((x) => x.blocking) };
}

/** USDA nutrient ids. 1008 (number 208) is energy in kcal, 1062 (268) energy in kJ, 2047/2048 Atwater energy in kcal. */
export interface UsdaNutrientLike {
  nutrientId?: number;
  nutrientNumber?: string;
  unitName?: string;
  value?: number;
  amount?: number;
  nutrient?: { id?: number; number?: string; unitName?: string };
}

export interface UsdaEnergy extends EnergyFacts {
  /** Which USDA nutrient the kcal figure was read from. */
  kcalNutrientId?: number;
}

/**
 * Read energy and the three macronutrients from a USDA nutrient list (search hit or food detail shape).
 * A nutrient only counts as kcal when USDA labels its unit kcal, and as kJ when labelled kJ. An energy entry
 * with no unit is ignored: the unit is never assumed.
 */
export function readUsdaEnergy(nutrients: UsdaNutrientLike[] = []): UsdaEnergy {
  const id = (x: UsdaNutrientLike) => x.nutrientId ?? x.nutrient?.id ?? ({ '208': 1008, '268': 1062, '204': 1004, '205': 1005, '203': 1003 } as Record<string, number>)[x.nutrientNumber ?? x.nutrient?.number ?? ''];
  const unit = (x: UsdaNutrientLike) => (x.unitName ?? x.nutrient?.unitName ?? '').toUpperCase();
  const val = (x?: UsdaNutrientLike) => {
    const v = x?.value ?? x?.amount;
    return fin(v) ? v : undefined;
  };
  const out: UsdaEnergy = {};
  for (const want of [1008, 2047, 2048]) {
    const hit = nutrients.find((x) => id(x) === want && unit(x) === 'KCAL' && val(x) !== undefined);
    if (hit) {
      out.kcalPer100 = val(hit);
      out.kcalNutrientId = want;
      break;
    }
  }
  // Energy filed under the kcal nutrient but labelled kJ is treated as kJ, as labelled
  const kj = nutrients.find((x) => [1062, 1008].includes(id(x) as number) && unit(x) === 'KJ' && val(x) !== undefined);
  if (kj) out.kjPer100 = val(kj);
  const gram = (want: number) => val(nutrients.find((x) => id(x) === want && (unit(x) === 'G' || unit(x) === '')));
  out.fatG = gram(1004);
  out.carbG = gram(1005);
  out.proteinG = gram(1003);
  return out;
}
