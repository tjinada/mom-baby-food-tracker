// IMPORTANT: Import env first to load environment variables before any other imports
import './env.js';

import express, { type Express } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import mongoose from 'mongoose';
import { fileURLToPath } from 'url';

import { connectDatabase } from './config/database.js';
import { config } from './config/index.js';
import { errorHandler } from './middleware/index.js';
import { sendSuccess } from './utils/response.js';
import { seedBuiltinFoods } from './modules/foods/food.model.js';

import settingsRoutes from './modules/settings/settings.routes.js';
import foodsRoutes from './modules/foods/foods.routes.js';
import xaiRoutes from './modules/xai/xai.routes.js';
import mealsRoutes from './modules/meals/meals.routes.js';
import entriesRoutes from './modules/entries/entries.routes.js';
import batchesRoutes from './modules/batches/batches.routes.js';
import reactionsRoutes from './modules/reactions/reactions.routes.js';
import growthRoutes from './modules/growth/growth.routes.js';
import summaryRoutes from './modules/summary/summary.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(): Express {
  const app = express();

  app.use(
    cors({
      origin: config.isDevelopment ? ['http://localhost:5173', 'http://localhost:3000'] : true,
    })
  );
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    sendSuccess(res, {
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    });
  });

  app.use('/api/settings', settingsRoutes);
  app.use('/api/foods', foodsRoutes);
  app.use('/api/xai', xaiRoutes);
  app.use('/api/meals', mealsRoutes);
  app.use('/api/entries', entriesRoutes);
  app.use('/api/batches', batchesRoutes);
  app.use('/api/reactions', reactionsRoutes);
  app.use('/api/growth', growthRoutes);
  app.use('/api/summary', summaryRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ status: 'error', message: 'API endpoint not found' });
  });

  // Serve the built frontend (production / Docker)
  const frontendPath = path.join(__dirname, '../../frontend/dist');
  if (config.isProduction && fs.existsSync(frontendPath)) {
    app.use(express.static(frontendPath));
    app.get('*', (_req, res) => res.sendFile(path.join(frontendPath, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}

const start = async () => {
  try {
    await connectDatabase();
    const added = await seedBuiltinFoods();
    if (added) console.log(`🍼 Added ${added} starter foods`);
    const server = createApp().listen(config.port, () => {
      console.log(`🚀 Mom & Baby Food Tracker running on port ${config.port} (${config.nodeEnv})`);
    });
    // Node closes an idle connection after 5 s by default. A proxy in front (Cloudflare tunnel, nginx) keeps
    // connections open longer and reuses them, so a request sent just as Node closes one comes back as a 502.
    // Keeping connections open longer than the proxy does removes that race.
    server.keepAliveTimeout = 125_000;
    server.headersTimeout = 130_000;
    // A label photo read can take over a minute; never cut it off from this side
    server.requestTimeout = 0;
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// One failed background task must not take the whole server down mid-request (which a proxy reports as 502)
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));

if (!process.env.VITEST) start();
