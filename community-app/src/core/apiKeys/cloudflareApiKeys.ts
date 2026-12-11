/**
 * API keys on the Cloudflare data service (VITE_BACKEND=cloudflare; data-worker/src/modules/services.js). The owner's
 * rule there: keys never go through chat or the app, and are never stored where the app could read them back. He types
 * each one into the data service's settings in the Cloudflare dashboard himself.
 *
 * So, unlike ./supabaseApiKeys.ts:
 * - The status lists which keys are set on the data service, by name only: no last 4 characters (hint is null) and no
 *   date (updatedAt is empty).
 * - Saving and removing a key refuse with one sentence, right here, so a pasted value never leaves the browser.
 * - "Check connection" makes no outside call: it reports whether every value the service needs is set.
 * - The AI provider settings (models and prices, no secrets) are read and saved as before.
 */
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockApiKeys';
import type { AiSettings, AiSettingsStatus, ApiKeysStatus, IntegrationCheck } from './types';

export { API_KEYS_ADMIN_ONLY } from './mockApiKeys';

/** What saving or removing a key answers on Cloudflare (the data service's own words). */
export const KEYS_IN_DASHBOARD = 'API keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.';

const fail = <T,>(e?: DataError | string): WriteResult<T> =>
  ({ ok: false, errors: typeof e === 'string' ? [e] : e?.errors.length ? e.errors : ['That didn’t work. Try again.'] });

export const apiKeysStatus: typeof Mock.apiKeysStatus = async () => {
  const r = await call<ApiKeysStatus | null>('/api-keys');
  return r.ok && r.value ? r.value : null;
};

export const saveApiKey: typeof Mock.saveApiKey = async () => fail(KEYS_IN_DASHBOARD);

export const removeApiKey: typeof Mock.removeApiKey = async () => fail(KEYS_IN_DASHBOARD);

export const checkIntegration: typeof Mock.checkIntegration = async (_claimed, service) => {
  const r = await call<{ result: IntegrationCheck; status: ApiKeysStatus }>('/api-keys/check', { body: { service } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

// The same row and mapping as supabaseApiKeys.ts (private.ai_settings_json).
interface AiRow { settings: Record<string, unknown>; spendThisMonth: number; monthlySpendLimitUsd: number; keysSaved: string[] }
const toAi = (r: AiRow): AiSettingsStatus => {
  const s = r.settings;
  const settings: AiSettings = {
    provider: s.provider === 'gemini' || s.provider === 'openai' ? s.provider : 'anthropic',
    anthropicModel: String(s.anthropic_model), geminiModel: String(s.gemini_model), openaiModel: String(s.openai_model),
    anthropicInputPrice: Number(s.anthropic_input_price), anthropicOutputPrice: Number(s.anthropic_output_price),
    geminiInputPrice: Number(s.gemini_input_price), geminiOutputPrice: Number(s.gemini_output_price),
    openaiInputPrice: Number(s.openai_input_price), openaiOutputPrice: Number(s.openai_output_price),
  };
  return { settings, spendThisMonth: Number(r.spendThisMonth), monthlySpendLimitUsd: Number(r.monthlySpendLimitUsd), keysSaved: r.keysSaved ?? [] };
};

export const aiSettingsStatus: typeof Mock.aiSettingsStatus = async () => {
  const r = await call<AiRow | null>('/ai-settings');
  return r.ok && r.value ? toAi(r.value) : null;
};

export const saveAiSettings: typeof Mock.saveAiSettings = async (_claimed, patch) => {
  const r = await call<AiRow>('/ai-settings', { body: { settings: patch } });
  return r.ok ? { ok: true, value: toAi(r.value) } : fail(r.error);
};

export const resetDemoApiKeys: typeof Mock.resetDemoApiKeys = () => {};
