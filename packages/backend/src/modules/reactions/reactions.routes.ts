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
    // A vomiting reaction starts with its first episode, so the count is right from the first tap
    const episodes = req.body.types.includes('vomiting') ? [{ time: req.body.time }] : [];
    sendCreated(res, (await ReactionModel.create({ ...req.body, episodes })).toObject());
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

// Record one more episode (e.g. another vomit) on a reaction. Time defaults to now.
router.post(
  '/:id/episodes',
  validateBody(z.object({ time: z.string().datetime({ offset: true }).optional(), note: z.string().max(300).optional() })),
  asyncHandler(async (req, res) => {
    const episode = { time: req.body.time ? new Date(req.body.time) : new Date(), ...(req.body.note?.trim() ? { note: req.body.note.trim() } : {}) };
    const r = await ReactionModel.findByIdAndUpdate(
      req.params.id,
      { $push: { episodes: { $each: [episode], $sort: { time: 1 } } } },
      { new: true }
    ).lean();
    if (!r) throw NotFoundError('Reaction not found');
    sendCreated(res, r);
  })
);

router.delete(
  '/:id/episodes/:episodeId',
  asyncHandler(async (req, res) => {
    const r = await ReactionModel.findByIdAndUpdate(req.params.id, { $pull: { episodes: { _id: req.params.episodeId } } }, { new: true }).lean();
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
