/**
 * SuperGrok sign-in (OAuth device-code flow), the same flow TJ's inner circle app uses
 * through Agno's XAITokenManager: public Grok client, tokens refreshed with the refresh token.
 * The session is kept in Mongo so it survives container rebuilds.
 */
import mongoose, { Schema } from 'mongoose';
import { config } from '../../config/index.js';
import { AppError } from '../../middleware/error.middleware.js';

const DEVICE_CODE_URL = 'https://auth.x.ai/oauth2/device/code';
const TOKEN_URL = 'https://auth.x.ai/oauth2/token';
const CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828'; // shared public Grok client, no secret
const SCOPE = 'openid profile email offline_access grok-cli:access api:access';
const REFRESH_MARGIN_MS = 300_000;

interface TokenDoc {
  key: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // ms
}
const TokenModel = mongoose.model<TokenDoc>(
  'XaiToken',
  new Schema<TokenDoc>({ key: { type: String, unique: true }, accessToken: String, refreshToken: String, expiresAt: Number }, { versionKey: false, timestamps: true })
);

let cached: TokenDoc | null = null;
let refreshing: Promise<string> | null = null;
let pending: { userCode: string; url: string; expiresAt: number } | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let lastError: string | null = null;

async function postForm(url: string, form: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(30000),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { ok: res.ok, status: res.status, body };
}

async function save(body: Record<string, any>, previous?: TokenDoc | null) {
  if (!body.access_token) throw new AppError('SuperGrok sign-in returned no token', 502);
  const doc: TokenDoc = {
    key: 'supergrok',
    accessToken: body.access_token,
    refreshToken: body.refresh_token || previous?.refreshToken,
    expiresAt: Date.now() + (Number(body.expires_in) || 21600) * 1000,
  };
  await TokenModel.updateOne({ key: 'supergrok' }, { $set: doc }, { upsert: true });
  cached = doc;
  return doc;
}

async function load(): Promise<TokenDoc | null> {
  if (!cached) cached = await TokenModel.findOne({ key: 'supergrok' }).lean();
  return cached;
}

async function refresh(previous: TokenDoc): Promise<string> {
  if (!previous.refreshToken) throw new AppError('SuperGrok session expired. Sign in again in Settings.', 401);
  const r = await postForm(TOKEN_URL, { grant_type: 'refresh_token', refresh_token: previous.refreshToken, client_id: CLIENT_ID });
  if (r.ok) return (await save(r.body, previous)).accessToken;
  if (r.body.error === 'invalid_grant') {
    await signOut();
    throw new AppError('SuperGrok session expired or was revoked. Sign in again in Settings.', 401);
  }
  throw new AppError(`SuperGrok token refresh failed (${r.status})`, 502);
}

/** A current SuperGrok access token, refreshed shortly before it expires. */
export async function getAccessToken(force = false): Promise<string> {
  const tok = await load();
  if (!tok) throw new AppError('Sign in with SuperGrok in Settings to read label photos.', 401);
  if (!force && tok.expiresAt - Date.now() > REFRESH_MARGIN_MS) return tok.accessToken;
  refreshing ??= refresh(tok).finally(() => (refreshing = null));
  return refreshing;
}

/** Bearer for api.x.ai: an API key if configured, else the SuperGrok session. */
export async function xaiBearer(force = false): Promise<string> {
  return config.xaiApiKey || getAccessToken(force);
}

export async function xaiAvailable(): Promise<boolean> {
  return !!config.xaiApiKey || !!(await load());
}

export async function status() {
  if (pending && Date.now() > pending.expiresAt) pending = null;
  const signedIn = !!(await load());
  return { apiKey: !!config.xaiApiKey, signedIn, pending: signedIn ? null : pending, error: lastError };
}

export async function startLogin() {
  if (pollTimer) clearTimeout(pollTimer);
  lastError = null;
  const r = await postForm(DEVICE_CODE_URL, { client_id: CLIENT_ID, scope: SCOPE });
  if (!r.ok || !r.body.device_code) throw new AppError(`Could not start SuperGrok sign-in (${r.status})`, 502);
  const { device_code, user_code, verification_uri, verification_uri_complete } = r.body;
  let interval = Number(r.body.interval) || 5;
  pending = { userCode: user_code, url: verification_uri_complete || verification_uri, expiresAt: Date.now() + (Number(r.body.expires_in) || 1800) * 1000 };

  const poll = async () => {
    if (!pending || Date.now() > pending.expiresAt) {
      pending = null;
      lastError = 'The sign-in code expired. Start again.';
      return;
    }
    try {
      const t = await postForm(TOKEN_URL, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code, client_id: CLIENT_ID });
      if (t.ok) {
        await save(t.body, null);
        pending = null;
        console.log('SuperGrok sign-in complete');
        return;
      }
      if (t.body.error === 'slow_down') interval += 5;
      else if (t.body.error === 'access_denied') {
        pending = null;
        lastError = 'Sign-in was denied in the browser.';
        return;
      } else if (t.body.error === 'expired_token') {
        pending = null;
        lastError = 'The sign-in code expired. Start again.';
        return;
      } else if (t.body.error !== 'authorization_pending') {
        pending = null;
        lastError = `Sign-in failed: ${t.body.error_description || t.body.error || t.status}`;
        return;
      }
    } catch (e) {
      console.warn('SuperGrok poll error', e);
    }
    pollTimer = setTimeout(poll, interval * 1000);
  };
  pollTimer = setTimeout(poll, interval * 1000);
  return pending;
}

export async function signOut() {
  await TokenModel.deleteOne({ key: 'supergrok' });
  cached = null;
  pending = null;
}
