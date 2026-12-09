import mongoose, { Schema } from 'mongoose';
import type { Settings } from '@mbft/shared';

const SettingsSchema = new Schema<Settings & { key: string }>(
  {
    key: { type: String, default: 'main', unique: true },
    babyName: { type: String, default: 'Baby' },
    birthDate: { type: String },
    sex: { type: String, enum: ['male', 'female'] },
    dailyKcalTarget: { type: Number, default: 850 },
    showKcalTarget: { type: Boolean, default: true },
    formulaSpoons: { type: String, enum: ['ask', 'prepared'], default: 'ask' },
    nursingKcalPerMinute: { type: Number, default: 5 },
    reactionWindowHours: {
      min: { type: Number, default: 2 },
      max: { type: Number, default: 48 },
    },
  },
  { versionKey: false, timestamps: true }
);

export const SettingsModel = mongoose.model('Settings', SettingsSchema);

export async function getSettings(): Promise<Settings> {
  const doc = await SettingsModel.findOneAndUpdate(
    { key: 'main' },
    { $setOnInsert: { key: 'main' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  const { _id, key, ...rest } = doc as unknown as Settings & { _id: unknown; key: string };
  void _id;
  void key;
  return rest;
}
