import mongoose, { Schema } from 'mongoose';
import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import type { Growth } from '@mbft/shared';
import { asyncHandler, NotFoundError, validateBody } from '../../middleware/index.js';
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
  })
  .refine((g) => g.weightKg !== undefined || g.lengthCm !== undefined, { message: 'Enter a weight or a length' });

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await GrowthModel.find().sort({ date: 1 }).lean());
  })
);

router.post(
  '/',
  validateBody(growthSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, (await GrowthModel.create(req.body)).toObject());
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
