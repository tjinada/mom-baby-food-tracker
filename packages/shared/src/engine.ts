import type {
  Allergen,
  AllergenStatus,
  ConsumptionGroup,
  Entry,
  EntryItem,
  Food,
  FoodCategory,
  KcalStatus,
  Unit,
  Who,
} from './types.js';
import { VOLUME_ML } from './types.js';
import { guessAllergens } from './allergens.js';
import { categoryFromName, foodCategory, foodPrep, isEstimatedFood, kcalFor } from './calories.js';

/**
 * The one place a logged entry's calories are worked out. The meal form uses it for its live preview
 * and the server uses it to store the entry, so the two can never disagree.
 */

export interface EntryItemInput {
  raw?: string;
  foodId?: string;
  foodName: string;
  qty: number;
  unit: Unit;
  /** Calories typed by hand for the full amount. */
  kcal?: number;
  manualKcal?: boolean;
  allergens?: Allergen[];
  allergensInferred?: Allergen[];
  allergensReviewed?: boolean;
  allergensUnsure?: boolean;
  group?: number;
}

export interface EntryBody {
  who: Who;
  kind: 'meal' | 'nursing';
  time: string;
  label?: string;
  items: EntryItemInput[];
  /** Older clients: one share eaten for the whole meal. */
  fractionEaten?: number;
  groups?: ConsumptionGroup[];
  nursing?: { side?: 'left' | 'right' | 'both'; minutes?: number; volumeMl?: number };
  feed?: { type: 'breast_milk' | 'formula'; offered?: number; unit: Unit };
  notes?: string;
  clientId?: string;
  /** The person saw that some calories are unknown and chose to save anyway. */
  acknowledgeUnknown?: boolean;
  /** When editing: recalculate unchanged lines from the foods as they are now, instead of keeping the logged values. */
  refreshBasis?: boolean;
}

export interface EntryProblem {
  code: 'empty' | 'fraction' | 'eaten_over_prepared' | 'unit_mismatch' | 'offered_under_consumed' | 'unknown_unacknowledged' | 'nursing_empty' | 'quantity';
  message: string;
  /** Group the problem belongs to, when it is about one. */
  group?: number;
}

export type ComputedEntry = Omit<Entry, '_id' | 'createdAt' | 'time'> & { time: string };

export interface EntryResult {
  entry: ComputedEntry;
  /** Anything that stops the entry from being saved as it is. Empty when it can be saved. */
  problems: EntryProblem[];
}

type FoodLike = Pick<Food, '_id' | 'name' | 'kcalPer100g' | 'density' | 'gramsPer' | 'allergens'> &
  Partial<Pick<Food, 'category' | 'prep' | 'estimated' | 'source' | 'perUnit' | 'noWeightBasis' | 'allergensReviewed'>>;

const sameSet = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every((x) => b.includes(x));

const EMPTY_BY = (): Record<FoodCategory, number> => ({ breast_milk: 0, formula: 0, solid: 0 });

/** Share eaten for one group, from measured amounts when given, else its fraction. */
export function groupFraction(g: ConsumptionGroup, index = 0): { fraction: number; problem?: EntryProblem } {
  if (g.prepared && g.eaten) {
    if (g.prepared.unit !== g.eaten.unit) {
      return { fraction: 0, problem: { code: 'unit_mismatch', group: index, message: 'Enter the prepared and eaten amounts in the same unit.' } };
    }
    if (!(g.prepared.qty > 0) || !(g.eaten.qty >= 0)) {
      return { fraction: 0, problem: { code: 'quantity', group: index, message: 'Enter a prepared amount above 0 and an eaten amount of 0 or more.' } };
    }
    if (g.eaten.qty > g.prepared.qty) {
      return {
        fraction: 0,
        problem: {
          code: 'eaten_over_prepared',
          group: index,
          message: `The eaten amount (${g.eaten.qty} ${g.eaten.unit}) is more than the prepared amount (${g.prepared.qty} ${g.prepared.unit}).`,
        },
      };
    }
    return { fraction: g.eaten.qty / g.prepared.qty };
  }
  if (!(g.fraction >= 0 && g.fraction <= 1)) {
    return { fraction: 0, problem: { code: 'fraction', group: index, message: 'The share eaten has to be between 0% and 100%.' } };
  }
  return { fraction: g.fraction };
}

const sameLine = (a: EntryItemInput, b: EntryItem) => a.foodId !== undefined && a.foodId === b.foodId && a.qty === b.qty && a.unit === b.unit;

/**
 * Work out a full entry from what the form sends.
 * `previous` is the stored entry when editing: lines that did not change keep the calories and basis
 * they were logged with, so correcting a food later never silently rewrites history.
 */
export function computeEntry(body: EntryBody, foods: FoodLike[], previous?: Pick<Entry, 'items'>): EntryResult {
  const problems: EntryProblem[] = [];
  const byId = new Map(foods.map((f) => [String(f._id), f]));
  const isBaby = body.who === 'baby';

  let inputs = body.items ?? [];
  let nursing = body.nursing;
  if (body.kind === 'nursing') {
    inputs = [];
    const hasMinutes = (nursing?.minutes ?? 0) > 0;
    const hasVolume = (nursing?.volumeMl ?? 0) > 0;
    if (!hasMinutes && !hasVolume) problems.push({ code: 'nursing_empty', message: 'Enter how long the feed lasted, or a measured volume.' });
    // Calories only when a volume was really measured (for example by weighing before and after). Minutes are never converted.
    if (hasVolume) {
      const milk = foods.find((f) => foodCategory(f) === 'breast_milk');
      inputs = [{ raw: '', foodId: milk?._id, foodName: milk?.name ?? 'Breast milk', qty: nursing!.volumeMl!, unit: 'ml' }];
    }
    nursing = nursing && { ...(nursing.side ? { side: nursing.side } : {}), ...(hasMinutes ? { minutes: nursing.minutes } : {}), ...(hasVolume ? { volumeMl: nursing.volumeMl } : {}) };
  } else if (!inputs.length) {
    problems.push({ code: 'empty', message: 'Add at least one food.' });
  }

  // Groups: what the form sent, or one bowl at the legacy fraction
  const groupsIn: ConsumptionGroup[] = body.groups?.length ? body.groups : [{ kind: 'bowl', fraction: body.fractionEaten ?? 1 }];
  const fractions = groupsIn.map((g, i) => {
    if (!isBaby) return 1;
    const r = groupFraction(g, i);
    if (r.problem) problems.push(r.problem);
    return r.fraction;
  });
  const groups: ConsumptionGroup[] = groupsIn.map((g, i) => ({
    kind: g.kind,
    fraction: fractions[i],
    ...(g.prepared && g.eaten ? { prepared: g.prepared, eaten: g.eaten } : {}),
  }));

  const items: EntryItem[] = inputs.map((it) => {
    const food = it.foodId ? byId.get(String(it.foodId)) : undefined;
    const kept = !body.refreshBasis && previous?.items.find((p) => sameLine(it, p) && !p.manualKcal && p.kcalKnown !== false && (p.basis || p.grams !== undefined));
    const calc = kept ? { grams: kept.grams, kcal: kept.kcal, basis: kept.basis } : food ? kcalFor(food, it.qty, it.unit) : {};
    const typed = typeof it.kcal === 'number' && it.kcal >= 0 && (it.manualKcal || calc.kcal === undefined);
    const known = typed || calc.kcal !== undefined;
    const group = Math.min(Math.max(it.group ?? 0, 0), groups.length - 1);
    const category = food ? foodCategory(food) : categoryFromName(it.foodName);
    const prep = food ? foodPrep(food) : undefined;
    const inferred = it.allergensInferred ?? (food ? undefined : guessAllergens(it.foodName));
    const allergens = it.allergens ?? food?.allergens ?? guessAllergens(it.foodName);
    // How sure the tags are, frozen now. An unchanged line of an edited entry keeps what was recorded then,
    // so checking a food later never turns an old guess into a checked record.
    const before = previous?.items.find((p) => sameLine(it, p) && sameSet(p.allergens, allergens) && !!p.allergensReviewed === !!it.allergensReviewed && !!p.allergensUnsure === !!it.allergensUnsure);
    const allergenStatus: AllergenStatus | undefined = before
      ? before.allergenStatus
      : it.allergensUnsure
        ? 'unsure'
        : it.allergensReviewed || (!!food?.allergensReviewed && sameSet(allergens, food.allergens))
          ? 'checked'
          : 'guessed';
    return {
      raw: it.raw ?? '',
      ...(food ? { foodId: String(food._id) } : {}),
      // Mom's lines keep her own words ("tofu stir fry with soy sauce"), which say more than the matched food
      foodName: body.who === 'mom' ? it.foodName || food?.name || '' : (food?.name ?? it.foodName),
      qty: it.qty,
      unit: it.unit,
      ...(typed ? {} : calc.grams !== undefined ? { grams: calc.grams } : {}),
      kcal: typed ? (it.kcal as number) : (calc.kcal ?? 0),
      kcalKnown: known,
      manualKcal: typed,
      estimated: !typed && !!food && (kept ? !!kept.estimated : isEstimatedFood(food)),
      category,
      ...(prep ? { prep } : {}),
      ...(!typed && calc.basis ? { basis: calc.basis } : {}),
      ...(group ? { group } : {}),
      allergens,
      ...(inferred ? { allergensInferred: inferred } : {}),
      ...(allergenStatus ? { allergenStatus } : {}),
      ...(it.allergensReviewed ? { allergensReviewed: true } : {}),
      ...(it.allergensUnsure ? { allergensUnsure: true } : {}),
    };
  });

  // A bottle: what was offered cannot be less than what was drunk
  if (body.feed?.offered !== undefined && items[0] && body.feed.offered < items[0].qty) {
    problems.push({ code: 'offered_under_consumed', message: `The amount offered (${body.feed.offered} ${body.feed.unit}) is less than the amount drunk (${items[0].qty} ${items[0].unit}).` });
  }
  for (const it of items) {
    if (!(it.qty > 0)) {
      problems.push({ code: 'quantity', message: `Enter an amount above 0 for ${it.foodName}.` });
      break;
    }
  }

  let totalKcal = 0;
  let wholeKcal = 0;
  let unknownCount = 0;
  let estimated = false;
  const kcalBy = EMPTY_BY();
  for (const it of items) {
    if (it.kcalKnown === false) {
      unknownCount++;
      continue;
    }
    const eaten = it.kcal * fractions[it.group ?? 0];
    totalKcal += eaten;
    wholeKcal += it.kcal;
    kcalBy[it.category ?? 'solid'] += eaten;
    if (it.estimated && eaten > 0) estimated = true;
  }
  // Direct nursing with no measured volume: a feed happened, the calories are not known
  if (body.kind === 'nursing' && !items.length) unknownCount = 1;

  const known = items.length - items.filter((i) => i.kcalKnown === false).length;
  const kcalStatus: KcalStatus = unknownCount === 0 ? 'complete' : known > 0 ? 'partial' : 'unknown';

  if (isBaby && body.kind === 'meal' && unknownCount > 0 && !body.acknowledgeUnknown) {
    problems.push({
      code: 'unknown_unacknowledged',
      message: `${unknownCount} item${unknownCount === 1 ? ' has' : 's have'} no calories yet. Resolve ${unknownCount === 1 ? 'it' : 'them'}, or choose to save with unknown calories.`,
    });
  }

  const entry: ComputedEntry = {
    who: body.who,
    kind: body.kind,
    time: body.time,
    ...(body.label ? { label: body.label } : {}),
    items,
    groups,
    fractionEaten: wholeKcal > 0 ? totalKcal / wholeKcal : fractions[0] ?? 1,
    ...(body.kind === 'nursing' && nursing ? { nursing } : {}),
    ...(body.kind === 'meal' && body.feed ? { feed: body.feed } : {}),
    totalKcal,
    wholeKcal,
    kcalBy,
    kcalStatus,
    unknownCount,
    kcalEstimated: estimated,
    allergens: [...new Set(items.flatMap((i) => i.allergens))],
    ...(body.notes ? { notes: body.notes } : {}),
    ...(body.clientId ? { clientId: body.clientId } : {}),
  };
  return { entry, problems };
}

// ---------------------------------------------------------------------------
// Reading entries, including ones logged before these fields existed
// ---------------------------------------------------------------------------

/** False when an item's calories are not known. Older items have no flag: unknown if nothing was matched or typed. */
export function itemKnown(it: EntryItem): boolean {
  if (it.kcalKnown !== undefined) return it.kcalKnown;
  return !!it.foodId || !!it.manualKcal;
}
export function itemCategory(it: EntryItem): FoodCategory {
  return it.category ?? categoryFromName(it.foodName);
}

export function entryStatus(e: Pick<Entry, 'kind' | 'items' | 'kcalStatus' | 'totalKcal' | 'nursing'>): KcalStatus {
  if (e.kcalStatus) return e.kcalStatus;
  if (e.kind === 'nursing') return e.totalKcal > 0 ? 'complete' : 'unknown';
  const unknown = e.items.filter((i) => !itemKnown(i)).length;
  return unknown === 0 ? 'complete' : unknown < e.items.length ? 'partial' : 'unknown';
}
export function entryUnknownCount(e: Pick<Entry, 'kind' | 'items' | 'unknownCount' | 'totalKcal'>): number {
  if (e.unknownCount !== undefined) return e.unknownCount;
  if (e.kind === 'nursing') return e.totalKcal > 0 ? 0 : 1;
  return e.items.filter((i) => !itemKnown(i)).length;
}

/** Known calories eaten, by milk, formula and solids. Works for entries logged before the split was stored. */
export function entryKcalBy(e: Pick<Entry, 'kind' | 'items' | 'kcalBy' | 'totalKcal' | 'fractionEaten' | 'groups'>): Record<FoodCategory, number> {
  if (e.kcalBy) return e.kcalBy;
  const by = EMPTY_BY();
  if (e.kind === 'nursing') {
    by.breast_milk = e.totalKcal;
    return by;
  }
  for (const it of e.items) if (itemKnown(it)) by[itemCategory(it)] += it.kcal * (e.groups?.[it.group ?? 0]?.fraction ?? e.fractionEaten ?? 1);
  return by;
}

/** What kind of feed an entry is, for icons and labels. */
export type FeedKind = 'breast_milk' | 'formula' | 'nursing' | 'solid' | 'mom';
export function entryFeedKind(e: Pick<Entry, 'who' | 'kind' | 'items' | 'feed'>): FeedKind {
  if (e.who === 'mom') return 'mom';
  if (e.kind === 'nursing') return 'nursing';
  if (e.feed) return e.feed.type;
  if (e.items.length && e.items.every((i) => itemCategory(i) === 'breast_milk')) return 'breast_milk';
  if (e.items.length && e.items.every((i) => itemCategory(i) === 'formula' && i.prep !== 'powder')) return 'formula';
  return 'solid';
}

/** Millilitres for an item written in a volume unit, else undefined. */
export function itemMl(it: Pick<EntryItem, 'qty' | 'unit'>): number | undefined {
  const ml = VOLUME_ML[it.unit];
  return ml === undefined ? undefined : it.qty * ml;
}
