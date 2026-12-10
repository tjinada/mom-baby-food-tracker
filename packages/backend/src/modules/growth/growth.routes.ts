import mongoose, { Schema } from 'mongoose';
import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { localDateFor, type Growth } from '@mbft/shared';
import { asyncHandler, BadRequestError, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';

const GrowthSchema = new Schema<Omit<Growth, '_id'>>(
  {
    date: { type: String, required: true },
    weightKg: { type: Number, min: 0, max: 50 },
    lengthCm: { type: Number, min: 0, max: 150 },
    notes: { type: String },
  },
  { versionKey: false, timestamps: true }
);
export const GrowthModel = mongoose.model('Growth', GrowthSchema);

const router: RouterType = Router();

const growthSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    weightKg: z.number().positive().max(50).optional(),
    lengthCm: z.number().positive().max(150).optional(),
    notes: z.string().max(500).optional(),
    /** Date.getTimezoneOffset() on the device, so the server can tell which calendar day it is there. */
    tzOffset: z.number().min(-840).max(840).optional(),
  })
  .refine((g) => g.weightKg !== undefined || g.lengthCm !== undefined, { message: 'Enter a weight or a length' });

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await GrowthModel.find().sort({ date: 1 }).lean());
  })
);

/**
 * A measurement cannot be dated after today on the family's calendar. Without an offset from the device the check
 * allows the latest "today" anywhere on Earth, so a correct date is never refused by a server running in another zone.
 */
function checkDate(body: { date: string; tzOffset?: number }) {
  const today = localDateFor(body.tzOffset ?? -840);
  if (body.date > today) throw BadRequestError('A measurement cannot be dated in the future. Check the date.');
  if (body.date < '2000-01-01') throw BadRequestError('Check the year of the date.');
}
const fields = (b: { date: string; weightKg?: number; lengthCm?: number; notes?: string }) => ({ date: b.date, weightKg: b.weightKg, lengthCm: b.lengthCm, notes: b.notes });

router.post(
  '/',
  validateBody(growthSchema),
  asyncHandler(async (req, res) => {
    checkDate(req.body);
    sendCreated(res, (await GrowthModel.create(fields(req.body))).toObject());
  })
);

// Correct a measurement in place: the record keeps its id. Fields left out are cleared (a weight-only record has no length).
router.put(
  '/:id',
  validateBody(growthSchema),
  asyncHandler(async (req, res) => {
    checkDate(req.body);
    const f = fields(req.body);
    const unset = Object.fromEntries(Object.entries(f).filter(([, v]) => v === undefined).map(([k]) => [k, '']));
    const set = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined));
    const g = await GrowthModel.findByIdAndUpdate(req.params.id, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { new: true, runValidators: true }).lean();
    if (!g) throw NotFoundError('Measurement not found');
    sendSuccess(res, g);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const g = await GrowthModel.findByIdAndDelete(req.params.id);
    if (!g) throw NotFoundError('Measurement not found');
    sendNoContent(res);
  })
);

export default router;
