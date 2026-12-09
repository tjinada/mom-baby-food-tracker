import { ALLERGENS, guessAllergens, normalizeBarcode, parseServingText, type Allergen, type BarcodeProduct } from '@mbft/shared';
import { config } from '../../config/index.js';
import { AppError, BadRequestError } from '../../middleware/error.middleware.js';
import { xaiAvailable, xaiBearer } from '../xai/xai.auth.js';

const PROMPT = `You are reading photos of a packaged food: the front, the nutrition facts table and/or the ingredient list.
Labels may be bilingual (English/French, Canadian). Read only what is printed; do not guess values that are not visible.
Return:
- name: the product name in English, only if it is printed in the photos (short, as on the front). If it is not visible, use null: do not make one up from the ingredients.
- brand: brand if visible.
- servingText: the serving size exactly as printed in English, e.g. "2 tbsp (32 g)". Null if the table only has per 100 g / per 100 ml columns.
- servingGrams: grams (or ml for liquids) in one serving, from the label.
- kcalPerServing: Calories per serving.
- kcalPer100g: calories (kcal, not kJ) per 100 g if printed; otherwise null. On a formula tin this is the "per 100 g" column, the dry powder.
- kcalPer100ml: calories (kcal, not kJ) per 100 ml if printed; otherwise null. On a formula tin this is the "per 100 ml" column, the formula once mixed with water. Never copy one column into the other.
- isInfantFormula: true if the product is an infant formula or follow-on formula.
- form: "powder" if the package holds a dry powder to be mixed with water, "liquid" if it is ready to drink, otherwise "other".
- scoopGrams: grams of powder in one level scoop, only if printed; otherwise null.
- ingredients: the English ingredient list, including the "Contains:" line if any.
- allergens: which of these the product contains, from the ingredients and any "Contains"/"May contain" statement (only "contains", not "may contain"): ${ALLERGENS.join(', ')}. Wheat, barley, rye and oats mean gluten.
- barcode: UPC/EAN digits if a barcode number is visible, else null.
Use null for anything you cannot read.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: ['string', 'null'] },
    brand: { type: ['string', 'null'] },
    servingText: { type: ['string', 'null'] },
    servingGrams: { type: ['number', 'null'] },
    kcalPerServing: { type: ['number', 'null'] },
    kcalPer100g: { type: ['number', 'null'] },
    kcalPer100ml: { type: ['number', 'null'] },
    isInfantFormula: { type: 'boolean' },
    form: { type: 'string', enum: ['powder', 'liquid', 'other'] },
    scoopGrams: { type: ['number', 'null'] },
    ingredients: { type: ['string', 'null'] },
    allergens: { type: 'array', items: { type: 'string', enum: [...ALLERGENS] } },
    barcode: { type: ['string', 'null'] },
  },
  required: ['name', 'brand', 'servingText', 'servingGrams', 'kcalPerServing', 'kcalPer100g', 'kcalPer100ml', 'isInfantFormula', 'form', 'scoopGrams', 'ingredients', 'allergens', 'barcode'],
};

interface LabelRead {
  name: string | null;
  brand: string | null;
  servingText: string | null;
  servingGrams: number | null;
  kcalPerServing: number | null;
  kcalPer100g: number | null;
  kcalPer100ml?: number | null;
  isInfantFormula?: boolean;
  form?: 'powder' | 'liquid' | 'other';
  scoopGrams?: number | null;
  ingredients: string | null;
  allergens: string[];
  barcode: string | null;
}

export const labelScanEnabled = () => xaiAvailable();

/** Read nutrition label photos (data URLs) with Grok and turn them into a product to prefill a food. */
export async function readLabel(images: string[]): Promise<BarcodeProduct & { ingredients?: string }> {
  if (!images.length) throw BadRequestError('Add at least one photo');

  const call = async (force: boolean) =>
    fetch('https://api.x.ai/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await xaiBearer(force)}` },
    signal: AbortSignal.timeout(75000),
    body: JSON.stringify({
      model: config.xaiModel,
      input: [
        {
          role: 'user',
          content: [...images.map((image_url) => ({ type: 'input_image', image_url })), { type: 'input_text', text: PROMPT }],
        },
      ],
      text: { format: { type: 'json_schema', name: 'food_label', schema: SCHEMA, strict: true } },
      store: false,
    }),
  });
  // xAI sometimes drops the connection or answers 5xx for a moment: one quiet retry before telling the parent.
  // A timeout is not retried, so the wait stays bounded.
  const attempt = async (force: boolean): Promise<Response | 'timeout' | undefined> => {
    try {
      return await call(force);
    } catch (e) {
      const name = (e as { name?: string })?.name;
      console.warn('xAI label read did not connect', name, (e as Error)?.message);
      return name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : undefined;
    }
  };
  let got = await attempt(false);
  if (got === undefined || (got !== 'timeout' && got.status >= 500)) {
    await new Promise((r) => setTimeout(r, 1500));
    got = await attempt(false);
  }
  if (got === 'timeout') throw new AppError('Grok took too long to answer. Try again, or use fewer or smaller photos.', 503);
  if (got === undefined) throw new AppError('Could not reach Grok (xAI) after two tries. This is usually a short network problem: try again in a moment, or enter it by hand.', 503);
  let res: Response = got;
  // A SuperGrok token can be revoked early: refresh once and retry
  if (res.status === 401 && !config.xaiApiKey) {
    const again = await attempt(true);
    if (again && again !== 'timeout') res = again;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn('xAI label read failed', res.status, detail.slice(0, 500));
    throw new AppError(res.status === 401 || res.status === 403 ? (config.xaiApiKey ? 'The xAI API key was refused. Check XAI_API_KEY.' : 'SuperGrok refused the request. Sign in again in Settings.') : 'Could not read the label right now. Try again, or enter it by hand.', 503);
  }
  const data = (await res.json()) as {
    output_text?: string;
    output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
  };
  const text =
    data.output_text ??
    data.output?.find((o) => o.type === 'message')?.content?.find((c) => c.type === 'output_text')?.text;
  let read: LabelRead;
  try {
    read = JSON.parse(text ?? '');
  } catch {
    throw new AppError('Could not read the label. Try a sharper photo, or enter it by hand.', 503);
  }

  // The reader returns one number for the serving, in grams or in ml. The printed text says which: ml are never used as grams.
  const sv = parseServingText(read.servingText ?? undefined);
  const amount = read.servingGrams && read.servingGrams > 0 ? read.servingGrams : undefined;
  const byVolume = sv.ml !== undefined && sv.grams === undefined;
  const servingGrams = byVolume ? undefined : (sv.grams ?? amount);
  const servingMl = byVolume ? (sv.ml ?? amount) : undefined;
  const kcalPerServing = read.kcalPerServing !== null && read.kcalPerServing >= 0 ? read.kcalPerServing : undefined;
  let kcalPer100g = read.kcalPer100g ?? undefined;
  if (kcalPer100g === undefined && kcalPerServing !== undefined && servingGrams) {
    kcalPer100g = Math.round(((kcalPerServing / servingGrams) * 100) * 10) / 10;
  }
  const pos = (n?: number | null) => (typeof n === 'number' && n > 0 ? n : undefined);
  const kcalPer100ml = pos(read.kcalPer100ml);
  const formula = read.isInfantFormula === true;
  const allergens = [
    ...new Set([
      ...read.allergens.filter((a): a is Allergen => (ALLERGENS as readonly string[]).includes(a)),
      ...guessAllergens((read.ingredients ?? '').replace(/may contain[^.]*\.?/gi, '')),
    ]),
  ];
  const digits = read.barcode ? normalizeBarcode(read.barcode) : '';
  return {
    barcode: digits.length >= 8 ? digits : '',
    // No name in the photo: left empty so the form asks for it, rather than inventing one
    name: read.name?.trim() || '',
    brand: read.brand?.trim() || undefined,
    kcalPer100g,
    kcalPer100ml,
    kcalPerServing,
    servingGrams,
    servingMl,
    servingText: read.servingText ?? undefined,
    allergens,
    ingredients: read.ingredients ?? undefined,
    source: 'label',
    ...(formula ? { category: 'formula' as const, ...(read.form === 'powder' ? { prep: 'powder' as const } : read.form === 'liquid' ? { prep: 'prepared' as const } : {}) } : {}),
    ...(pos(read.scoopGrams) ? { scoopGrams: pos(read.scoopGrams) } : {}),
  };
}
