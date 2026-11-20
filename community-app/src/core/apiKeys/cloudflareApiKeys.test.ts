/**
 * The Cloudflare twin of API keys against a stand-in data service (data-worker/src/modules/services.js): the status
 * by name only, saving and removing refused right here (a pasted value never leaves the browser), checks with no outside
 * call, and the AI provider settings mapped like ./supabaseApiKeys.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareApiKeys';
import * as mock from './mockApiKeys';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const admin = { member: { id: 'p0', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as never as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    calls.push({ url: path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${init.method ?? 'GET'} ${path}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const status = { keys: [{ name: 'ANTHROPIC_API_KEY', service: 'anthropic', hint: null, updatedAt: '' }], checks: {} };

it('has the same functions as the other twins', () => {
  expect(Object.keys(cf).filter((k) => k !== 'KEYS_IN_DASHBOARD').sort()).toEqual(Object.keys(mock).sort());
  expect(cf.API_KEYS_ADMIN_ONLY).toBe(mock.API_KEYS_ADMIN_ONLY);
  expect(cf.resetDemoApiKeys()).toBeUndefined();
});

describe('keys', () => {
  it('reads which keys are set, and null when refused', async () => {
    script['GET /api-keys'] = { body: status };
    expect(await cf.apiKeysStatus(admin)).toEqual(status);
    script['GET /api-keys'] = refusal('Only the Super Admin can see API keys.');
    expect(await cf.apiKeysStatus(admin)).toBeNull();
  });

  it('refuses to save or remove a key without sending anything', async () => {
    const words = 'API keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.';
    expect(cf.KEYS_IN_DASHBOARD).toBe(words);
    expect(await cf.saveApiKey(admin, 'ANTHROPIC_API_KEY', 'sk-ant-' + 'x'.repeat(30))).toEqual({ ok: false, errors: [words] });
    expect(await cf.saveApiKey(admin, 'MY_TOOL', 'secret', true)).toEqual({ ok: false, errors: [words] });
    expect(await cf.removeApiKey(admin, 'ANTHROPIC_API_KEY')).toEqual({ ok: false, errors: [words] });
    expect(calls).toEqual([]);
  });

  it('checks a connection through the data service', async () => {
    const result = { checkedAt: '2026-11-20T12:00:00.000Z', ok: false, message: 'Not set yet in the data service’s settings in the Cloudflare dashboard: EMAIL_FROM.' };
    script['POST /api-keys/check'] = { body: { result, status } };
    expect(await cf.checkIntegration(admin, 'resend')).toEqual({ ok: true, value: { result, status } });
    expect(calls[0]!.body).toEqual({ service: 'resend' });
    script['POST /api-keys/check'] = refusal('Only the Super Admin can check connections.');
    expect(await cf.checkIntegration(admin, 'resend')).toEqual({ ok: false, errors: ['Only the Super Admin can check connections.'] });
  });
});

describe('the AI provider', () => {
  const row = {
    settings: { provider: 'gemini', anthropic_model: 'claude-haiku-5-5', openai_model: 'gpt-5.4-mini', gemini_model: 'gemini-3.1-pro', anthropic_input_price: 0.1,
      anthropic_output_price: 0.5, openai_input_price: 0.75, openai_output_price: 4.5, gemini_input_price: 1.2346, gemini_output_price: 1.5, updated_at: 'x' },
    current: { provider: 'gemini' }, spendThisMonth: 1.23, monthlySpendLimitUsd: 20, keysSaved: ['ANTHROPIC_API_KEY'],
  };
  const settings = {
    provider: 'gemini', anthropicModel: 'claude-haiku-5-5', geminiModel: 'gemini-3.1-pro', openaiModel: 'gpt-5.4-mini', anthropicInputPrice: 0.1, anthropicOutputPrice: 0.5,
    geminiInputPrice: 1.2346, geminiOutputPrice: 1.5, openaiInputPrice: 0.75, openaiOutputPrice: 4.5,
  };

  it('reads the settings mapped like ai_settings_json, and null when refused', async () => {
    script['GET /ai-settings'] = { body: row };
    expect(await cf.aiSettingsStatus(admin)).toEqual({ settings, spendThisMonth: 1.23, monthlySpendLimitUsd: 20, keysSaved: ['ANTHROPIC_API_KEY'] });
    script['GET /ai-settings'] = refusal('Only the Super Admin sees the AI provider.');
    expect(await cf.aiSettingsStatus(admin)).toBeNull();
  });

  it('saves a change and answers the new status', async () => {
    script['POST /ai-settings'] = { body: row };
    expect(await cf.saveAiSettings(admin, { provider: 'gemini' })).toMatchObject({ ok: true, value: { settings } });
    expect(calls[0]!.body).toEqual({ settings: { provider: 'gemini' } });
    script['POST /ai-settings'] = refusal('Choose Claude, Google Gemini or OpenAI.');
    expect(await cf.saveAiSettings(admin, { provider: 'x' as never })).toEqual({ ok: false, errors: ['Choose Claude, Google Gemini or OpenAI.'] });
  });
});
