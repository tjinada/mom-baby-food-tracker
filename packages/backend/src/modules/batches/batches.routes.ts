import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { UNITS, batchBalance, portionQty, entryStatus, type Batch, type Entry, type EntryItem } from '@mbft/shared';
import { asyncHandler, BadRequestError, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { EntryModel } from '../entries/entry.model.js';
import { computeEntry } from '../entries/entries.service.js';
import { BatchModel } from './batch.model.js';

const router: RouterType = Router();

const itemSchema = z.object({
  raw: z.string().max(300).default(''),
  foodId: z.string().optional(),
  foodName: z.string().trim().min(1).max(160),
  qty: z.number().min(0).max(100000),
  unit: z.enum(UNITS),
  kcal: z.number().min(0).max(10000).optional(),
  manualKcal: z.boolean().optional(),
});
const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  preparedAt: z.string().datetime({ offset: true }),
  items: z.array(itemSchema).min(1).max(40),
  yield: z.object({ qty: z.number().positive().max(100000), unit: z.enum(UNITS) }),
  notes: z.string().max(1000).optional(),
});
const portionSchema = z.object({
  qty: z.number().positive().max(100000),
  time: z.string().datetime({ offset: true }),
  notes: z.string().max(1000).optional(),
  clientId: z.string().min(8).max(80).optional(),
});
const discardSchema = z.object({ qty: z.number().positive().max(100000), note: z.string().max(300).optional() });

export type Lean = Omit<Batch, '_id' | 'portions'> & { _id: unknown };

/** The portions logged from each batch, read from the entries themselves so a deleted or edited portion is always reflected. */
export async function withPortions(batches: Lean[]): Promise<Batch[]> {
  const ids = batches.map((b) => String(b._id));
  const entries = (await EntryModel.find({ batchId: { $in: ids } }).sort({ time: -1 }).lean()) as unknown as Entry[];
  return batches.map((b) => ({
    ...(b as unknown as Batch),
    _id: String(b._id),
    portions: entries
      .filter((e) => e.batchId === String(b._id))
      .map((e) => ({ entryId: String(e._id), time: new Date(e.time).toISOString(), qty: portionQty(e, b.yield), kcal: e.totalKcal })),
  }));
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const batches = (await BatchModel.find().sort({ preparedAt: -1 }).limit(30).lean()) as unknown as Lean[];
    sendSuccess(res, await withPortions(batches));
  })
);

// Make a batch. This stores the preparation only: no entry is created and no day's total changes.
router.post(
  '/',
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createSchema>;
    const computed = await computeEntry({ who: 'baby', kind: 'meal', time: body.preparedAt, items: body.items, groups: [{ kind: 'bowl', fraction: 1 }], acknowledgeUnknown: true });
    const doc = await BatchModel.create({
      name: body.name,
      preparedAt: new Date(body.preparedAt),
      items: computed.items,
      wholeKcal: computed.wholeKcal ?? computed.totalKcal,
      kcalStatus: entryStatus(computed as unknown as Entry),
      kcalEstimated: computed.kcalEstimated,
      allergens: computed.allergens,
      yield: body.yield,
      discards: [],
      notes: body.notes,
    });
    sendCreated(res, (await withPortions([doc.toObject() as unknown as Lean]))[0]);
  })
);

// Log one portion eaten from the batch, as an ordinary entry at its own time.
router.post(
  '/:id/portions',
  validateBody(portionSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof portionSchema>;
    if (body.clientId) {
      const existing = await EntryModel.findOne({ clientId: body.clientId }).lean();
      if (existing) return sendSuccess(res, existing);
    }
    const found = (await BatchModel.findById(req.params.id).lean()) as unknown as Lean | null;
    if (!found) throw NotFoundError('Batch not found');
    const batch = (await withPortions([found]))[0];
    const { remaining } = batchBalance(batch);
    if (body.qty > remaining + 1e-9) throw BadRequestError(`Only ${remaining} ${batch.yield.unit} of this batch is left to log.`);
    const items = batch.items as EntryItem[];
    // The batch's own worked-out lines are kept: a food edited since then does not change this portion
    const computed = await computeEntry(
      {
        who: 'baby',
        kind: 'meal',
        time: body.time,
        label: batch.name,
        items: items.map((i) => ({ raw: i.raw, foodId: i.foodId, foodName: i.foodName, qty: i.qty, unit: i.unit, ...(i.manualKcal ? { kcal: i.kcal, manualKcal: true } : {}), allergens: i.allergens })),
        groups: [{ kind: 'bowl', fraction: 1, prepared: batch.yield, eaten: { qty: body.qty, unit: batch.yield.unit } }],
        notes: body.notes,
        clientId: body.clientId,
        acknowledgeUnknown: true,
      },
      { items }
    );
    const doc = await EntryModel.create({ ...computed, batchId: batch._id });
    sendCreated(res, doc.toObject());
  })
);

// Record food from the batch that was thrown away or spilled, so the balance stays honest.
router.post(
  '/:id/discards',
  validateBody(discardSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof discardSchema>;
    const found = (await BatchModel.findById(req.params.id).lean()) as unknown as Lean | null;
    if (!found) throw NotFoundError('Batch not found');
    const { remaining } = batchBalance((await withPortions([found]))[0]);
    if (body.qty > remaining + 1e-9) throw BadRequestError(`Only ${remaining} ${found.yield.unit} of this batch is left.`);
    const updated = (await BatchModel.findByIdAndUpdate(req.params.id, { $push: { discards: { qty: body.qty, at: new Date(), ...(body.note ? { note: body.note } : {}) } } }, { new: true }).lean()) as unknown as Lean;
    sendSuccess(res, (await withPortions([updated]))[0]);
  })
);

// Remove the batch record. Portions already logged stay in the timeline as they are.
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const batch = await BatchModel.findByIdAndDelete(req.params.id);
    if (!batch) throw NotFoundError('Batch not found');
    sendNoContent(res);
  })
);

export default router;
