/**
 * API keys on the real backend. The database's functions do every check (20261113150000_api_keys.sql) and never return
 * a value, only the last 4 characters; "Check connection" goes through the check-integration Edge Function.
 */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockApiKeys';
import type { ApiKeysStatus, IntegrationCheck } from './types';

export { API_KEYS_ADMIN_ONLY } from './mockApiKeys';

const fail = <T,>(message?: string): WriteResult<T> => ({ ok: false, errors: [message ?? 'That didn’t work. Try again.'] });

export const apiKeysStatus: typeof Mock.apiKeysStatus = async () => {
  const { data, error } = await supabase().rpc('api_keys_status');
  return error || !data ? null : (data as ApiKeysStatus);
};

export const saveApiKey: typeof Mock.saveApiKey = async (_claimed, name, value, custom = false) => {
  const { data, error } = await supabase().rpc('save_api_key', { key_name: name, key_value: value, custom });
  return error ? fail(error.message) : { ok: true, value: data as ApiKeysStatus };
};

export const removeApiKey: typeof Mock.removeApiKey = async (_claimed, name) => {
  const { data, error } = await supabase().rpc('remove_api_key', { key_name: name });
  return error ? fail(error.message) : { ok: true, value: data as ApiKeysStatus };
};

export const checkIntegration: typeof Mock.checkIntegration = async (_claimed, service) => {
  const { data, error } = await supabase().functions.invoke('check-integration', { body: { service } });
  if (error) {
    let message = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') message = ((await ctx.json()) as { error?: string }).error ?? message;
    } catch { /* keep the generic message */ }
    return fail(message);
  }
  return { ok: true, value: data as { result: IntegrationCheck; status: ApiKeysStatus } };
};

export const resetDemoApiKeys: typeof Mock.resetDemoApiKeys = () => {};
