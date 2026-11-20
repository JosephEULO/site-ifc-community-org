/**
 * API keys (Admin, Super Admin only): one door for the screens. The preview uses the demo (./mockApiKeys.ts: names and
 * last 4 characters only, nothing kept or sent); with VITE_BACKEND=supabase the database and check-integration answer.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockApiKeys';
import * as live from './supabaseApiKeys';
import * as cf from './cloudflareApiKeys';
import { chooseBackend } from '../api/chooseBackend';

export * from './types';
export * from './keyHelp';

// With VITE_BACKEND=cloudflare (piece 5), keys live in the data service's settings in the Cloudflare dashboard: the
// page shows which are set and refuses to save or remove one here, so a key is never typed into the app.
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cf as Partial<typeof mock>);

/** True in the claude.ai preview, where keys aren't kept. */
export const API_KEYS_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';

export const API_KEYS_ADMIN_ONLY = mock.API_KEYS_ADMIN_ONLY;
export const apiKeysStatus = api.apiKeysStatus;
export const saveApiKey = api.saveApiKey;
export const removeApiKey = api.removeApiKey;
export const checkIntegration = api.checkIntegration;
export const aiSettingsStatus = api.aiSettingsStatus;
export const saveAiSettings = api.saveAiSettings;
export const resetDemoApiKeys = api.resetDemoApiKeys;
