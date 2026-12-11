import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { ALLERGENS, UNITS, batchBalance, portionQty, type Entry } from '@mbft/shared';
import { asyncHandler, BadRequestError, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { BatchModel } from '../batches/batch.model.js';
import { withPortions, type Lean } from '../batches/batches.routes.js';
import { EntryModel } from './entry.model.js';
import { computeEntry, type EntryBody } from './entries.service.js';

const router: RouterType = Router();

const allergens = z.array(z.enum(ALLERGENS));
const amount = z.object({ qty: z.number().min(0).max(100000), unit: z.enum(UNITS) });

const itemSchema = z.object({
  raw: z.string().max(300).default(''),
  foodId: z.string().optional(),
  foodName: z.string().trim().min(1).max(160),
  qty: z.number().min(0).max(100000),
  unit: z.enum(UNITS),
  kcal: z.number().min(0).max(10000).optional(),
  manualKcal: z.boolean().optional(),
  allergens: allergens.optional(),
  allergensInferred: allergens.optional(),
  allergensReviewed: z.boolean().optional(),
  allergensUnsure: z.boolean().optional(),
  group: z.number().int().min(0).max(20).optional(),
});

// Shares above 100% and eaten amounts above prepared are checked by the shared engine, which explains what is wrong
const groupSchema = z.object({
  kind: z.enum(['bowl', 'separate']),
  fraction: z.number().min(0).max(1000),
  prepared: amount.optional(),
  eaten: amount.optional(),
});

const entrySchema = z.object({
  who: z.enum(['baby', 'mom']),
  kind: z.enum(['meal', 'nursing']),
  time: z.string().datetime({ offset: true }),
  label: z.string().max(60).optional(),
  items: z.array(itemSchema).max(40).default([]),
  fractionEaten: z.number().min(0).max(1).optional(),
  groups: z.array(groupSchema).max(20).optional(),
  nursing: z
    .object({ side: z.enum(['left', 'right', 'both']).optional(), minutes: z.number().min(0).max(600).optional(), volumeMl: z.number().min(0).max(1000).optional() })
    .optional(),
  feed: z.object({ type: z.enum(['breast_milk', 'formula']), offered: z.number().min(0).max(100000).optional(), unit: z.enum(UNITS) }).optional(),
  notes: z.string().max(1000).optional(),
  clientId: z.string().min(8).max(80).optional(),
  acknowledgeUnknown: z.boolean().optional(),
  refreshBasis: z.boolean().optional(),
});

// List entries in a time range: ?from=ISO&to=ISO (defaults to last 7 days)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 7 * 864e5);
    const filter: Record<string, unknown> = { time: { $gte: from, $lt: to } };
    if (req.query.who) filter.who = String(req.query.who);
    sendSuccess(res, await EntryModel.find(filter).sort({ time: -1 }).limit(2000).lean());
  })
);

// Every logged meal that used one food, newest first: for the food's history. Matched by the food's id, so a renamed food is still found.
router.get(
  '/food/:foodId',
  asyncHandler(async (req, res) => {
    sendSuccess(res, await EntryModel.find({ 'items.foodId': String(req.params.foodId) }).sort({ time: -1 }).limit(500).lean());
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
    const body = req.body as EntryBody;
    // The same save sent twice (double tap, or a retry after a dropped connection) returns the first copy
    if (body.clientId) {
      const existing = await EntryModel.findOne({ clientId: body.clientId }).lean();
      if (existing) return sendSuccess(res, existing);
    }
    const computed = await computeEntry(body);
    try {
      const doc = await EntryModel.create(computed);
      sendCreated(res, doc.toObject());
    } catch (e) {
      // Two copies raced: the unique index let one in, hand back that one
      if (body.clientId && (e as { code?: number }).code === 11000) {
        const existing = await EntryModel.findOne({ clientId: body.clientId }).lean();
        if (existing) return sendSuccess(res, existing);
      }
      throw e;
    }
  })
);

router.put(
  '/:id',
  validateBody(entrySchema),
  asyncHandler(async (req, res) => {
    const previous = (await EntryModel.findById(req.params.id).lean()) as unknown as Entry | null;
    if (!previous) throw NotFoundError('Entry not found');
    const computed = await computeEntry({ ...(req.body as EntryBody), clientId: previous.clientId }, previous);
    const createdAt = (previous as unknown as { createdAt?: Date }).createdAt;
    // An edited portion cannot take more than its batch has left
    if (previous.batchId) {
      const found = (await BatchModel.findById(previous.batchId).lean()) as unknown as Lean | null;
      if (found) {
        const batch = (await withPortions([found]))[0];
        const mine = (batch.portions ?? []).find((p) => p.entryId === String(previous._id))?.qty ?? 0;
        const room = batchBalance(batch).remaining + mine;
        const wanted = portionQty(computed as unknown as Entry, batch.yield);
        if (wanted > room + 1e-9) throw BadRequestError(`Only ${room} ${batch.yield.unit} of the batch “${batch.name}” is available for this portion.`);
      }
    }
    // A portion of a prepared batch stays linked to its batch when it is edited
    const keep = { ...computed, ...(previous.batchId ? { batchId: previous.batchId } : {}) };
    const entry = await EntryModel.findOneAndReplace({ _id: req.params.id }, createdAt ? { ...keep, createdAt } : keep, { new: true, runValidators: true }).lean();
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
