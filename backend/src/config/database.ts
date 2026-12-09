import mongoose from 'mongoose';
import { config } from './index.js';

export const connectDatabase = async (uri: string = config.mongoUri): Promise<void> => {
  await mongoose.connect(uri);
  console.log('✅ MongoDB connected');
};

export const disconnectDatabase = async (): Promise<void> => {
  await mongoose.disconnect();
};

mongoose.connection.on('error', (err) => {
  console.error('MongoDB error:', err);
});
