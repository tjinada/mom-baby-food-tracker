// This file MUST be imported before anything else
// It loads environment variables from the root .env file
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// In production, environment variables are passed via Docker/system
// Only try to load .env file in development
if (process.env.NODE_ENV !== 'production') {
  // Load from root .env (three levels up from packages/backend/src/)
  const envPath = path.resolve(__dirname, '../../../.env');
  
  // Check if file exists before trying to load
  if (fs.existsSync(envPath)) {
    const result = dotenv.config({ path: envPath });
    if (result.error) {
      console.error('Failed to load .env file:', result.error);
    } else {
      console.log(`✅ Loaded environment from: ${envPath}`);
    }
  } else {
    console.log('ℹ️  No .env file found, using system environment variables');
  }
}

export {};
