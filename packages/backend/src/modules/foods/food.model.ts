import mongoose, { Schema } from 'mongoose';
import { ALLERGENS, BUILTIN_FOODS, type Food } from '@mbft/shared';

const FoodSchema = new Schema<Omit<Food, '_id'>>(
  {
    name: { type: String, required: true, trim: true },
    aliases: { type: [String], default: [] },
    source: { type: String, enum: ['builtin', 'custom', 'usda', 'barcode'], default: 'custom' },
    fdcId: { type: Number },
    barcode: { type: String, index: true },
    kcalPer100g: { type: Number, required: true, min: 0 },
    density: { type: Number, min: 0 },
    gramsPer: { type: Schema.Types.Mixed, default: {} },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    allergensReviewed: { type: Boolean },
    category: { type: String, enum: ['breast_milk', 'formula', 'solid'] },
    prep: { type: String, enum: ['prepared', 'powder'] },
    estimated: { type: Boolean },
    favorite: { type: Boolean },
    label: { type: new Schema({ kcal: Number, qty: Number, unit: String, grams: Number, ml: Number }, { _id: false }) },
    perUnit: { type: new Schema({ unit: String, kcal: Number, ml: Number }, { _id: false }) },
    noWeightBasis: { type: Boolean },
    notes: { type: String },
  },
  { versionKey: false, timestamps: true, minimize: false }
);
FoodSchema.index({ name: 1 });

export const FoodModel = mongoose.model('Food', FoodSchema);

// Remembers which starter foods were already offered, so a food you renamed or deleted is not re-added on restart.
const SeedModel = mongoose.model<{ key: string; names: string[] }>(
  'FoodSeed',
  new Schema({ key: { type: String, unique: true }, names: [String] }, { versionKey: false })
);

/** Insert starter foods not offered before. Never overwrites edits, and never brings back a renamed or deleted food. */
export async function seedBuiltinFoods(): Promise<number> {
  const seen = new Set((await SeedModel.findOne({ key: 'builtin' }).lean())?.names ?? []);
  let added = 0;
  for (const f of BUILTIN_FOODS) {
    if (seen.has(f.name)) continue;
    const res = await FoodModel.updateOne({ name: f.name }, { $setOnInsert: f }, { upsert: true });
    if (res.upsertedCount) added++;
  }
  await SeedModel.updateOne({ key: 'builtin' }, { $set: { names: BUILTIN_FOODS.map((f) => f.name) } }, { upsert: true });
  return added;
}

export async function allFoodsLean(): Promise<Food[]> {
  const foods = await FoodModel.find().lean();
  return foods.map((f) => ({ ...f, _id: String(f._id) })) as unknown as Food[];
}
