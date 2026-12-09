import mongoose, { Schema } from 'mongoose';
import { ALLERGENS, UNITS } from '@mbft/shared';

const ItemSchema = new Schema(
  {
    raw: { type: String, default: '' },
    foodId: { type: String },
    foodName: { type: String, required: true },
    qty: { type: Number, required: true },
    unit: { type: String, enum: UNITS, required: true },
    grams: { type: Number },
    kcal: { type: Number, default: 0 },
    manualKcal: { type: Boolean, default: false },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
  },
  { _id: false }
);

const EntrySchema = new Schema(
  {
    who: { type: String, enum: ['baby', 'mom'], required: true },
    kind: { type: String, enum: ['meal', 'nursing'], required: true },
    time: { type: Date, required: true },
    label: { type: String },
    items: { type: [ItemSchema], default: [] },
    fractionEaten: { type: Number, min: 0, max: 1, default: 1 },
    nursing: {
      side: { type: String, enum: ['left', 'right', 'both'] },
      minutes: { type: Number, min: 0 },
    },
    totalKcal: { type: Number, default: 0 },
    kcalEstimated: { type: Boolean, default: false },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    notes: { type: String },
  },
  { versionKey: false, timestamps: true }
);
EntrySchema.index({ time: -1 });

export const EntryModel = mongoose.model('Entry', EntrySchema);
