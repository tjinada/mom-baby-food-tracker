import mongoose, { Schema } from 'mongoose';
import { REACTION_TYPES } from '@mbft/shared';

const ReactionSchema = new Schema(
  {
    time: { type: Date, required: true },
    types: { type: [String], enum: REACTION_TYPES, required: true },
    severity: { type: Number, min: 1, max: 5, required: true },
    otherText: { type: String },
    endTime: { type: Date },
    notes: { type: String },
    // Repeated events within one reaction, e.g. each vomit during an hour-long bout
    episodes: { type: [{ time: { type: Date, required: true }, note: { type: String } }], default: [] },
    clientId: { type: String },
  },
  { versionKey: false, timestamps: true }
);
ReactionSchema.index({ time: -1 });
ReactionSchema.index({ clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

export const ReactionModel = mongoose.model('Reaction', ReactionSchema);
