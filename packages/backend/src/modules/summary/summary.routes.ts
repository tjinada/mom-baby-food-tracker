import { Router, type Router as RouterType } from 'express';
import { summarizeDay, summarizeRange, type Entry, type Reaction } from '@mbft/shared';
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
    const totals = summarizeDay(entries as unknown as Entry[]);
    sendSuccess(res, {
      date: from.toISOString(),
      target: settings.dailyKcalTarget,
      // Older fields, kept so a phone still running the previous version keeps working until it updates
      babyKcal: Math.round(totals.kcal),
      babyKcalMeals: Math.round(totals.kcal),
      babyKcalNursing: 0,
      totals,
      entries,
      reactions,
    });
  })
);

function localRange(daysRaw: unknown, tzRaw: unknown, endRaw?: unknown) {
  const days = Math.min(Math.max(Number(daysRaw) || 7, 1), 366);
  const tz = Number(tzRaw) || 0;
  // End of the range: the local day given as ?end=YYYY-MM-DD, else today
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(endRaw ?? ''));
  const localNow = new Date(Date.now() - tz * 60000);
  const endDay = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1) : Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + 1);
  const end = new Date(endDay + tz * 60000);
  const start = new Date(end.getTime() - days * 864e5);
  return { days, tz, start, end };
}

// Per-day totals for a range of local days ending today or at ?end=. ?days=30&tzOffset=<minutes, as Date.getTimezoneOffset()>
router.get(
  '/range',
  asyncHandler(async (req, res) => {
    const { days, tz, start, end } = localRange(req.query.days, req.query.tzOffset, req.query.end);
    const [entries, reactions, settings] = await Promise.all([
      EntryModel.find({ who: 'baby', time: { $gte: start, $lt: end } }).lean(),
      ReactionModel.find({ time: { $gte: start, $lt: end } }).select('time').lean(),
      getSettings(),
    ]);
    sendSuccess(res, {
      target: settings.dailyKcalTarget,
      showTarget: settings.showKcalTarget !== false,
      from: start,
      to: end,
      days: summarizeRange(entries as unknown as Entry[], reactions as unknown as Reaction[], start, days, tz),
    });
  })
);

// Older shape of the same data, kept for phones still running the previous version
router.get(
  '/days',
  asyncHandler(async (req, res) => {
    const { days, tz, start, end } = localRange(Math.min(Number(req.query.days) || 7, 90), req.query.tzOffset);
    const entries = (await EntryModel.find({ who: 'baby', time: { $gte: start, $lt: end } }).lean()) as unknown as Entry[];
    const out = summarizeRange(entries, [], start, days, tz).map((d) => ({ date: d.date, kcal: Math.round(d.kcal) }));
    sendSuccess(res, { target: (await getSettings()).dailyKcalTarget, days: out });
  })
);

export default router;
