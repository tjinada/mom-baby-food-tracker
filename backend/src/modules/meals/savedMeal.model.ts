import mongoose, { Schema } from 'mongoose';
import type { SavedMeal } from '@mbft/shared';

const SavedMealSchema = new Schema<Omit<SavedMeal, '_id'>>(
  {
    name: { type: String, required: true, trim: true },
    who: { type: String, enum: ['baby', 'mom'], default: 'baby' },
    text: { type: String, required: true },
    useCount: { type: Number, default: 0 },
    lastUsedAt: { type: Date },
  },
  { versionKey: false, timestamps: true }
);

export const SavedMealModel = mongoose.model('SavedMeal', SavedMealSchema);
