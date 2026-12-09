import { Router, type Router as ExpressRouter } from 'express';
import { asyncHandler } from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { signOut, startLogin, status } from './xai.auth.js';

const router: ExpressRouter = Router();
router.get('/status', asyncHandler(async (_req, res) => sendSuccess(res, await status())));
router.post('/login', asyncHandler(async (_req, res) => sendSuccess(res, await startLogin())));
router.post('/logout', asyncHandler(async (_req, res) => { await signOut(); sendSuccess(res, await status()); }));
export default router;
