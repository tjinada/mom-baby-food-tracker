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
    notes: { type: String },
  },
  { versionKey: false, timestamps: true, minimize: false }
);
FoodSchema.index({ name: 1 });

export const FoodModel = mongoose.model('Food', FoodSchema);

/** Insert starter foods that are missing (by name). Never overwrites user edits. */
export async function seedBuiltinFoods(): Promise<number> {
  let added = 0;
  for (const f of BUILTIN_FOODS) {
    const res = await FoodModel.updateOne({ name: f.name }, { $setOnInsert: f }, { upsert: true });
    if (res.upsertedCount) added++;
  }
  return added;
}

export async function allFoodsLean(): Promise<Food[]> {
  const foods = await FoodModel.find().lean();
  return foods.map((f) => ({ ...f, _id: String(f._id) })) as unknown as Food[];
}
