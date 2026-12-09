import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { UNITS, guessAllergens, parseMealText, resolveLines } from '@mbft/shared';
import { asyncHandler, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { allFoodsLean } from '../foods/food.model.js';
import { SavedMealModel } from './savedMeal.model.js';
import { getSettings } from '../settings/settings.model.js';

const router: RouterType = Router();

// Parse pasted ingredient lines and match each to a food with calories
router.post(
  '/parse',
  validateBody(z.object({ text: z.string().max(5000), overrides: z.record(z.string()).optional() })),
  asyncHandler(async (req, res) => {
    const { text, overrides } = req.body as { text: string; overrides?: Record<string, string> };
    const foods = await allFoodsLean();
    const pins = Object.fromEntries(Object.entries(overrides ?? {}).map(([k, v]) => [Number(k), v]));
    const { formulaSpoons } = await getSettings();
    const lines = resolveLines(parseMealText(text), foods, pins, { formulaSpoons }).map((l) => ({
      ...l,
      allergens: l.food ? l.allergens : guessAllergens(l.foodText),
    }));
    sendSuccess(res, lines);
  })
);

const savedSchema = z.object({
  name: z.string().trim().min(1).max(80),
  who: z.enum(['baby', 'mom']).default('baby'),
  text: z.string().trim().min(1).max(5000),
  // Measured amount the finished recipe makes. null clears it.
  yield: z.object({ qty: z.number().positive().max(100000), unit: z.enum(UNITS) }).nullable().optional(),
  pins: z.record(z.string()).optional(),
  favorite: z.boolean().optional(),
});

router.get(
  '/saved',
  asyncHandler(async (req, res) => {
    const filter = req.query.who ? { who: String(req.query.who) } : {};
    sendSuccess(res, await SavedMealModel.find(filter).sort({ lastUsedAt: -1, useCount: -1, name: 1 }).lean());
  })
);

router.post(
  '/saved',
  validateBody(savedSchema),
  asyncHandler(async (req, res) => {
    const { yield: y, ...rest } = req.body;
    sendCreated(res, (await SavedMealModel.create(y ? { ...rest, yield: y } : rest)).toObject());
  })
);

router.put(
  '/saved/:id',
  validateBody(savedSchema.partial()),
  asyncHandler(async (req, res) => {
    const { yield: y, ...rest } = req.body;
    const update = y === null ? { $set: rest, $unset: { yield: 1 } } : { $set: y ? { ...rest, yield: y } : rest };
    const meal = await SavedMealModel.findByIdAndUpdate(req.params.id, update, { new: true }).lean();
    if (!meal) throw NotFoundError('Saved meal not found');
    sendSuccess(res, meal);
  })
);

router.post(
  '/saved/:id/used',
  asyncHandler(async (req, res) => {
    const meal = await SavedMealModel.findByIdAndUpdate(
      req.params.id,
      { $inc: { useCount: 1 }, $set: { lastUsedAt: new Date() } },
      { new: true }
    ).lean();
    if (!meal) throw NotFoundError('Saved meal not found');
    sendSuccess(res, meal);
  })
);

router.delete(
  '/saved/:id',
  asyncHandler(async (req, res) => {
    const meal = await SavedMealModel.findByIdAndDelete(req.params.id);
    if (!meal) throw NotFoundError('Saved meal not found');
    sendNoContent(res);
  })
);

export default router;
