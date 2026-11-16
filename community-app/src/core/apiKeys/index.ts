/**
 * API keys (Admin, Super Admin only): one door for the screens. The preview uses the demo (./mockApiKeys.ts: names and
 * last 4 characters only, nothing kept or sent); with VITE_BACKEND=supabase the database and check-integration answer.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockApiKeys';
import * as live from './supabaseApiKeys';

export * from './types';
export * from './keyHelp';

const api = (BACKEND === 'supabase' ? live : mock) as unknown as typeof mock;

/** True in the claude.ai preview, where keys aren't kept. */
export const API_KEYS_IS_DEMO = BACKEND !== 'supabase';

export const API_KEYS_ADMIN_ONLY = mock.API_KEYS_ADMIN_ONLY;
export const apiKeysStatus = api.apiKeysStatus;
export const saveApiKey = api.saveApiKey;
export const removeApiKey = api.removeApiKey;
export const checkIntegration = api.checkIntegration;
export const aiSettingsStatus = api.aiSettingsStatus;
export const saveAiSettings = api.saveAiSettings;
export const resetDemoApiKeys = api.resetDemoApiKeys;
