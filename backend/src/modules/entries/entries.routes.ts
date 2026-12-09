import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { ALLERGENS, UNITS } from '@mbft/shared';
import { asyncHandler, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { EntryModel } from './entry.model.js';
import { computeEntry, type EntryBody } from './entries.service.js';

const router: RouterType = Router();

const itemSchema = z.object({
  raw: z.string().max(300).default(''),
  foodId: z.string().optional(),
  foodName: z.string().trim().min(1).max(160),
  qty: z.number().min(0).max(100000),
  unit: z.enum(UNITS),
  kcal: z.number().min(0).max(10000).optional(),
  manualKcal: z.boolean().optional(),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
});

const entrySchema = z
  .object({
    who: z.enum(['baby', 'mom']),
    kind: z.enum(['meal', 'nursing']),
    time: z.string().datetime({ offset: true }),
    label: z.string().max(60).optional(),
    items: z.array(itemSchema).max(40).default([]),
    fractionEaten: z.number().min(0).max(1).default(1),
    nursing: z.object({ side: z.enum(['left', 'right', 'both']), minutes: z.number().min(0).max(180) }).optional(),
    notes: z.string().max(1000).optional(),
  })
  .refine((e) => (e.kind === 'nursing' ? !!e.nursing : e.items.length > 0), {
    message: 'A meal needs at least one item; nursing needs side and minutes',
  });

// List entries in a time range: ?from=ISO&to=ISO (defaults to last 7 days)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 7 * 864e5);
    const filter: Record<string, unknown> = { time: { $gte: from, $lt: to } };
    if (req.query.who) filter.who = String(req.query.who);
    sendSuccess(res, await EntryModel.find(filter).sort({ time: -1 }).lean());
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const entry = await EntryModel.findById(req.params.id).lean();
    if (!entry) throw NotFoundError('Entry not found');
    sendSuccess(res, entry);
  })
);

router.post(
  '/',
  validateBody(entrySchema),
  asyncHandler(async (req, res) => {
    const doc = await EntryModel.create(await computeEntry(req.body as EntryBody));
    sendCreated(res, doc.toObject());
  })
);

router.put(
  '/:id',
  validateBody(entrySchema),
  asyncHandler(async (req, res) => {
    const entry = await EntryModel.findByIdAndUpdate(req.params.id, await computeEntry(req.body as EntryBody), {
      new: true,
      overwrite: true,
      runValidators: true,
    }).lean();
    if (!entry) throw NotFoundError('Entry not found');
    sendSuccess(res, entry);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const entry = await EntryModel.findByIdAndDelete(req.params.id);
    if (!entry) throw NotFoundError('Entry not found');
    sendNoContent(res);
  })
);

export default router;
