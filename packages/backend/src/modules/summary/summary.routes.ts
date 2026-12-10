import { Router, type Router as RouterType } from 'express';
import { localDateFor, summarizeDay, summarizeRange, type Entry, type Reaction } from '@mbft/shared';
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

const MAX_DAYS = 731;
function localRange(daysRaw: unknown, tzRaw: unknown, endRaw?: unknown, startRaw?: unknown) {
  const tz = Number(tzRaw) || 0;
  const ymd = (v: unknown) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
  // End of the range: the local day given as ?end=YYYY-MM-DD, else today
  const m = ymd(endRaw);
  const localNow = new Date(Date.now() - tz * 60000);
  const endDay = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1) : Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + 1);
  // Start: the local day given as ?start=YYYY-MM-DD (custom dates), else `days` back from the end
  const s = ymd(startRaw);
  let days = Math.min(Math.max(Number(daysRaw) || 7, 1), MAX_DAYS);
  if (s) {
    const startDay = Date.UTC(Number(s[1]), Number(s[2]) - 1, Number(s[3]));
    if (startDay >= endDay) throw BadRequestError('The start date must not be after the end date.');
    days = Math.round((endDay - startDay) / 864e5);
    if (days > MAX_DAYS) throw BadRequestError('Choose a period of two years or less.');
  }
  const end = new Date(endDay + tz * 60000);
  const start = new Date(end.getTime() - days * 864e5);
  return { days, tz, start, end };
}

// Per-day totals for a range of local days ending today or at ?end=. ?days=30&tzOffset=<minutes, as Date.getTimezoneOffset()>
router.get(
  '/range',
  asyncHandler(async (req, res) => {
    let daysWanted: unknown = req.query.days;
    let firstLog: Date | undefined;
    if (req.query.all === '1') {
      // All time: from the day of the first baby log to the end day
      const first = (await EntryModel.findOne({ who: 'baby' }).sort({ time: 1 }).select('time').lean()) as { time: Date } | null;
      firstLog = first ? new Date(first.time) : undefined;
      const probe = localRange(1, req.query.tzOffset, req.query.end);
      daysWanted = firstLog ? Math.max(1, Math.ceil((probe.end.getTime() - firstLog.getTime()) / 864e5)) : 1;
    }
    const { days, tz, start, end } = localRange(daysWanted, req.query.tzOffset, req.query.end, req.query.all === '1' ? undefined : req.query.start);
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
      today: localDateFor(tz),
      ...(req.query.all === '1' ? { allTime: true, truncated: !!firstLog && firstLog < start } : {}),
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
