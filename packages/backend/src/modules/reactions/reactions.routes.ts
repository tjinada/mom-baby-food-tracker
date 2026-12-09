import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { REACTION_TYPES } from '@mbft/shared';
import { asyncHandler, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { ReactionModel } from './reaction.model.js';
import { EntryModel } from '../entries/entry.model.js';
import { getSettings } from '../settings/settings.model.js';

const router: RouterType = Router();

const reactionSchema = z.object({
  time: z.string().datetime({ offset: true }),
  types: z.array(z.enum(REACTION_TYPES)).min(1),
  severity: z.number().int().min(1).max(5),
  notes: z.string().max(1000).optional(),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 30 * 864e5);
    sendSuccess(res, await ReactionModel.find({ time: { $gte: from, $lt: to } }).sort({ time: -1 }).lean());
  })
);

// What was eaten in the look-back window before a given time (default now)
router.get(
  '/lookback',
  asyncHandler(async (req, res) => {
    const at = req.query.at ? new Date(String(req.query.at)) : new Date();
    const { reactionWindowHours: w } = await getSettings();
    const from = new Date(at.getTime() - w.max * 36e5);
    const to = new Date(at.getTime() - w.min * 36e5);
    const entries = await EntryModel.find({ kind: 'meal', time: { $gte: from, $lte: to } }).sort({ time: -1 }).lean();
    sendSuccess(res, { from, to, window: w, entries });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const r = await ReactionModel.findById(req.params.id).lean();
    if (!r) throw NotFoundError('Reaction not found');
    sendSuccess(res, r);
  })
);

router.post(
  '/',
  validateBody(reactionSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, (await ReactionModel.create(req.body)).toObject());
  })
);

router.put(
  '/:id',
  validateBody(reactionSchema),
  asyncHandler(async (req, res) => {
    const { notes, ...rest } = req.body;
    // Clearing the notes box must remove the old notes
    const update = notes ? { $set: { ...rest, notes } } : { $set: rest, $unset: { notes: 1 } };
    const r = await ReactionModel.findByIdAndUpdate(req.params.id, update, { new: true }).lean();
    if (!r) throw NotFoundError('Reaction not found');
    sendSuccess(res, r);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const r = await ReactionModel.findByIdAndDelete(req.params.id);
    if (!r) throw NotFoundError('Reaction not found');
    sendNoContent(res);
  })
);

export default router;
