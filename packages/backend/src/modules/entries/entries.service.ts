import { computeEntry as compute, type Entry, type EntryBody, type Food } from '@mbft/shared';
import { AppError } from '../../middleware/index.js';
import { allFoodsLean } from '../foods/food.model.js';

export type { EntryBody };

/**
 * Work out calories and allergen tags on the server with the same shared engine the form previews with.
 * Throws 400 with the first problem (for example an unknown item that was not acknowledged).
 */
export async function computeEntry(body: EntryBody, previous?: Pick<Entry, 'items'>) {
  const foods: Food[] = await allFoodsLean();
  const { entry, problems } = compute(body, foods, previous);
  if (problems.length) throw new AppError(problems[0].message, 400);
  return { ...entry, time: new Date(entry.time) };
}
