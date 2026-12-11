import mongoose, { Schema } from 'mongoose';
import { ALLERGENS, UNITS } from '@mbft/shared';

const AmountSchema = new Schema({ qty: { type: Number, required: true }, unit: { type: String, enum: UNITS, required: true } }, { _id: false });

const ItemSchema = new Schema(
  {
    raw: { type: String, default: '' },
    foodId: { type: String },
    foodName: { type: String, required: true },
    qty: { type: Number, required: true },
    unit: { type: String, enum: UNITS, required: true },
    grams: { type: Number },
    kcal: { type: Number, default: 0 },
    // False when the calories are not known. Absent on entries logged before this existed.
    kcalKnown: { type: Boolean },
    manualKcal: { type: Boolean, default: false },
    estimated: { type: Boolean },
    category: { type: String, enum: ['breast_milk', 'formula', 'solid'] },
    prep: { type: String, enum: ['prepared', 'powder'] },
    // The numbers the calories were worked out from, frozen at logging time
    basis: {
      type: new Schema(
        { kcalPer100g: Number, gramsPerUnit: Number, gramsSource: { type: String, enum: ['weight', 'portion', 'measured_density', 'density', 'per_unit', 'per_unit_volume'] }, density: Number, kcalPerUnit: Number, perUnit: { type: new Schema({ unit: String, kcal: Number, ml: Number }, { _id: false }) } },
        { _id: false }
      ),
    },
    group: { type: Number },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    allergensInferred: { type: [String], enum: ALLERGENS, default: undefined },
    allergensReviewed: { type: Boolean },
    allergensUnsure: { type: Boolean },
    // How sure the tags were when logged. Absent on older entries, and never filled in afterwards.
    allergenStatus: { type: String, enum: ['checked', 'guessed', 'unsure'] },
  },
  { _id: false }
);

const GroupSchema = new Schema(
  {
    kind: { type: String, enum: ['bowl', 'separate'], required: true },
    fraction: { type: Number, min: 0, max: 1, required: true },
    prepared: { type: AmountSchema },
    eaten: { type: AmountSchema },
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
    groups: { type: [GroupSchema], default: undefined },
    fractionEaten: { type: Number, min: 0, max: 1, default: 1 },
    nursing: {
      side: { type: String, enum: ['left', 'right', 'both'] },
      minutes: { type: Number, min: 0 },
      volumeMl: { type: Number, min: 0 },
    },
    feed: {
      type: new Schema({ type: { type: String, enum: ['breast_milk', 'formula'], required: true }, offered: Number, unit: { type: String, enum: UNITS } }, { _id: false }),
    },
    totalKcal: { type: Number, default: 0 },
    wholeKcal: { type: Number },
    kcalBy: { type: new Schema({ breast_milk: Number, formula: Number, solid: Number }, { _id: false }) },
    kcalStatus: { type: String, enum: ['complete', 'partial', 'unknown'] },
    unknownCount: { type: Number },
    kcalEstimated: { type: Boolean, default: false },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    notes: { type: String },
    // Sent by the phone with each new entry so a retried save is stored once
    clientId: { type: String },
    // A portion taken from a prepared batch
    batchId: { type: String, index: true, sparse: true },
  },
  { versionKey: false, timestamps: true }
);
EntrySchema.index({ time: -1 });
EntrySchema.index({ clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

export const EntryModel = mongoose.model('Entry', EntrySchema);
