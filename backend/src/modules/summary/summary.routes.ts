import { Router, type Router as RouterType } from 'express';
import type { Entry } from '@mbft/shared';
import { asyncHandler, BadRequestError } from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { EntryModel } from '../entries/entry.model.js';
import { ReactionModel } from '../reactions/reaction.model.js';
import { getSettings } from '../settings/settings.model.js';

const router: RouterType = Router();

// One day's totals. The client sends its local day's start and end: ?from=ISO&to=ISO
router.get(
  '/day',
  asyncHandler(async (req, res) => {
    if (!req.query.from || !req.query.to) throw BadRequestError('from and to are required');
    const from = new Date(String(req.query.from));
    const to = new Date(String(req.query.to));
    const [settings, entries, reactions] = await Promise.all([
      getSettings(),
      EntryModel.find({ time: { $gte: from, $lt: to } }).sort({ time: -1 }).lean(),
      ReactionModel.find({ time: { $gte: from, $lt: to } }).sort({ time: -1 }).lean(),
    ]);
    const baby = (entries as unknown as Entry[]).filter((e) => e.who === 'baby');
    const meals = baby.filter((e) => e.kind === 'meal').reduce((s, e) => s + e.totalKcal, 0);
    const nursing = baby.filter((e) => e.kind === 'nursing').reduce((s, e) => s + e.totalKcal, 0);
    sendSuccess(res, {
      date: from.toISOString(),
      target: settings.dailyKcalTarget,
      babyKcal: Math.round(meals + nursing),
      babyKcalMeals: Math.round(meals),
      babyKcalNursing: Math.round(nursing),
      entries,
      reactions,
    });
  })
);

// Daily baby calorie totals for a range of local days. ?days=7&tzOffset=<minutes, as Date.getTimezoneOffset()>
router.get(
  '/days',
  asyncHandler(async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
    const tz = Number(req.query.tzOffset) || 0;
    const now = new Date();
    const localNow = new Date(now.getTime() - tz * 60000);
    const endLocalMidnight = Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + 1);
    const end = new Date(endLocalMidnight + tz * 60000);
    const start = new Date(end.getTime() - days * 864e5);
    const entries = (await EntryModel.find({ who: 'baby', time: { $gte: start, $lt: end } }).lean()) as unknown as Entry[];
    const out: Array<{ date: string; kcal: number }> = [];
    for (let i = 0; i < days; i++) {
      const s = new Date(start.getTime() + i * 864e5);
      const e = new Date(s.getTime() + 864e5);
      const kcal = entries.filter((x) => new Date(x.time) >= s && new Date(x.time) < e).reduce((a, x) => a + x.totalKcal, 0);
      const local = new Date(s.getTime() - tz * 60000);
      out.push({ date: local.toISOString().slice(0, 10), kcal: Math.round(kcal) });
    }
    sendSuccess(res, { target: (await getSettings()).dailyKcalTarget, days: out });
  })
);

export default router;
