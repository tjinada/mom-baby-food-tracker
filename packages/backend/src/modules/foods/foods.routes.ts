import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';
import { ALLERGENS, UNITS, guessAllergens, matchScore, normalizeBarcode } from '@mbft/shared';
import { asyncHandler, BadRequestError, NotFoundError, validateBody } from '../../middleware/index.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { FoodModel, allFoodsLean } from './food.model.js';
import { getUsdaFood, searchUsda } from './usda.service.js';
import { lookupBarcode } from './barcode.service.js';
import { labelScanEnabled, readLabel } from './label.service.js';

const router: RouterType = Router();

const gramsPerSchema = z.record(z.enum(UNITS), z.number().positive()).default({});

const foodSchema = z.object({
  name: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  kcalPer100g: z.number().min(0).max(1000),
  density: z.number().positive().max(3).optional(),
  gramsPer: gramsPerSchema,
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  notes: z.string().max(500).optional(),
  barcode: z.string().regex(/^\d{6,14}$/).transform(normalizeBarcode).optional(),
  source: z.enum(['custom', 'barcode']).optional(),
});

// List all foods, or search by ?q=
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const foods = await allFoodsLean();
    if (!q) {
      foods.sort((a, b) => a.name.localeCompare(b.name));
      return sendSuccess(res, foods);
    }
    const scored = foods
      .map((f) => ({
        f,
        s: Math.max(
          ...[f.name, ...f.aliases].map((n) => Math.max(matchScore(q, n), n.toLowerCase().includes(q.toLowerCase()) ? 0.7 : 0))
        ),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 20)
      .map((x) => x.f);
    sendSuccess(res, scored);
  })
);

router.post(
  '/',
  validateBody(foodSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof foodSchema>;
    const food = await FoodModel.create({
      ...body,
      source: body.source ?? 'custom',
      allergens: body.allergens ?? guessAllergens([body.name, ...body.aliases].join(' ')),
    });
    sendCreated(res, food.toObject());
  })
);

router.put(
  '/:id',
  validateBody(foodSchema.partial()),
  asyncHandler(async (req, res) => {
    const food = await FoodModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true }).lean();
    if (!food) throw NotFoundError('Food not found');
    sendSuccess(res, food);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const food = await FoodModel.findByIdAndDelete(req.params.id);
    if (!food) throw NotFoundError('Food not found');
    sendNoContent(res);
  })
);

// Barcode: a saved food with this barcode, else a product from Open Food Facts / USDA
router.get(
  '/barcode/:code',
  asyncHandler(async (req, res) => {
    const code = normalizeBarcode(req.params.code);
    if (code.length < 8 || /^0+$/.test(code)) throw BadRequestError('That does not look like a barcode. Check the digits.');
    const food = await FoodModel.findOne({ barcode: code }).lean();
    if (food) return sendSuccess(res, { found: 'food', food });
    const product = await lookupBarcode(code);
    if (!product) throw NotFoundError(`No product found for barcode ${code}. You can add it by hand.`);
    sendSuccess(res, { found: 'product', product });
  })
);

// Nutrition label photos read by Grok (needs XAI_API_KEY)
router.get('/label/status', asyncHandler(async (_req, res) => sendSuccess(res, { enabled: await labelScanEnabled() })));
router.post(
  '/label',
  validateBody(z.object({ images: z.array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,/)).min(1).max(4) })),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { found: 'product', product: await readLabel(req.body.images) });
  })
);

// USDA FoodData Central lookup
router.get(
  '/usda/search',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) return sendSuccess(res, []);
    sendSuccess(res, await searchUsda(q));
  })
);

const importSchema = z.object({
  fdcId: z.number().int().positive(),
  name: z.string().trim().min(1).max(120).optional(),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});

router.post(
  '/usda/import',
  validateBody(importSchema),
  asyncHandler(async (req, res) => {
    const { fdcId, name, aliases } = req.body as z.infer<typeof importSchema>;
    const existing = await FoodModel.findOne({ fdcId }).lean();
    if (existing) {
      if (aliases.length) await FoodModel.updateOne({ _id: existing._id }, { $addToSet: { aliases: { $each: aliases } } });
      return sendSuccess(res, await FoodModel.findById(existing._id).lean());
    }
    const usda = await getUsdaFood(fdcId);
    const food = await FoodModel.create({
      name: name ?? usda.name,
      aliases,
      source: 'usda',
      fdcId,
      kcalPer100g: usda.kcalPer100g,
      gramsPer: usda.gramsPer,
      allergens: guessAllergens([usda.name, ...aliases].join(' ')),
      notes: `USDA FoodData Central #${fdcId}: ${usda.name}`,
    });
    sendCreated(res, food.toObject());
  })
);

export default router;
