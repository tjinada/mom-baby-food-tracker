import mongoose, { Schema } from 'mongoose';
import { ALLERGENS } from '@mbft/shared';

/**
 * A prepared batch: one specific preparation with a measured amount. It is not an entry and adds nothing to any day.
 * Portions eaten from it are ordinary entries that carry this batch's id.
 */
const BatchSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    preparedAt: { type: Date, required: true },
    // The ingredient lines exactly as the calorie engine worked them out when the batch was made
    items: { type: [Schema.Types.Mixed], default: [] },
    wholeKcal: { type: Number, default: 0 },
    kcalStatus: { type: String, enum: ['complete', 'partial', 'unknown'], default: 'complete' },
    kcalEstimated: { type: Boolean, default: false },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    yield: { type: new Schema({ qty: { type: Number, required: true }, unit: { type: String, required: true } }, { _id: false }), required: true },
    discards: { type: [new Schema({ qty: Number, at: Date, note: String }, { _id: false })], default: [] },
    notes: { type: String },
  },
  { versionKey: false, timestamps: true }
);

BatchSchema.index({ preparedAt: -1 });

export const BatchModel = mongoose.model('Batch', BatchSchema);
