import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { asyncHandler, validateBody } from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { SettingsModel, getSettings } from './settings.model.js';

const router: RouterType = Router();

const updateSchema = z
  .object({
    babyName: z.string().trim().min(1).max(60),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    sex: z.enum(['male', 'female']).optional(),
    dailyKcalTarget: z.number().min(0).max(5000),
    showKcalTarget: z.boolean(),
    formulaSpoons: z.enum(['ask', 'prepared']),
    nursingKcalPerMinute: z.number().min(0).max(50),
    reactionWindowHours: z.object({ min: z.number().min(0).max(72), max: z.number().min(1).max(168) }),
  })
  .partial();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getSettings());
  })
);

router.put(
  '/',
  validateBody(updateSchema),
  asyncHandler(async (req, res) => {
    await getSettings();
    await SettingsModel.updateOne({ key: 'main' }, { $set: req.body });
    sendSuccess(res, await getSettings());
  })
);

export default router;
