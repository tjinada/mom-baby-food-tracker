import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { REACTION_TYPES } from '@mbft/shared';
import { asyncHandler, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { ReactionModel } from './reaction.model.js';
import { EntryModel } from '../entries/entry.model.js';
import { getSettings } from '../settings/settings.model.js';

const router: RouterType = Router();

const reactionSchema = z
  .object({
    time: z.string().datetime({ offset: true }),
    types: z.array(z.enum(REACTION_TYPES)).min(1, 'Pick at least one symptom'),
    // Required: there is no default, so a reaction is never saved with a severity nobody chose
    severity: z.number().int().min(1).max(5),
    otherText: z.string().trim().max(200).optional(),
    endTime: z.string().datetime({ offset: true }).optional(),
    notes: z.string().max(1000).optional(),
    clientId: z.string().min(8).max(80).optional(),
  })
  .refine((r) => !r.types.includes('other') || !!r.otherText, { message: 'Describe what "Other" was', path: ['otherText'] })
  .refine((r) => !r.endTime || new Date(r.endTime) >= new Date(r.time), { message: 'The end time is before the start', path: ['endTime'] });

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
    // Everything logged from the far edge of the window up to the reaction, feeds included. The app marks what
    // falls inside the window and shows the excluded recent part separately, so nothing is hidden silently.
    const entries = await EntryModel.find({ time: { $gte: from, $lte: at } }).sort({ time: -1 }).lean();
    sendSuccess(res, { from, to: at, windowTo: new Date(at.getTime() - w.min * 36e5), window: w, entries });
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
    if (req.body.clientId) {
      const existing = await ReactionModel.findOne({ clientId: req.body.clientId }).lean();
      if (existing) return sendSuccess(res, existing);
    }
    // A vomiting reaction starts with its first episode, so the count is right from the first tap
    const episodes = req.body.types.includes('vomiting') ? [{ time: req.body.time }] : [];
    sendCreated(res, (await ReactionModel.create({ ...req.body, episodes })).toObject());
  })
);

router.put(
  '/:id',
  validateBody(reactionSchema),
  asyncHandler(async (req, res) => {
    const { notes, otherText, endTime, clientId: _clientId, ...rest } = req.body;
    void _clientId;
    // Clearing a box must remove the old value
    const set: Record<string, unknown> = { ...rest };
    const unset: Record<string, 1> = {};
    for (const [k, v] of Object.entries({ notes, otherText, endTime })) {
      if (v) set[k] = v;
      else unset[k] = 1;
    }
    const update = Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set };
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
