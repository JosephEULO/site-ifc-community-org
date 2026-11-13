/**
 * Keys for the Edge Functions: the dashboard's saved key first, the Supabase secret as the fallback; and what each
 * "Check connection" answer means. Fakes only: no database, no network.
 */
import { describe, expect, it } from 'vitest';
import {
  agoraCheck, cloudflareCheckRequest, describeAnthropicCheck, describeCloudflareCheck, describeModelListCheck, describeResendCheck, geminiCheckRequest,
  isCheckable, missingForCheck, openaiCheckRequest, resendCheckRequest,
} from './integrations';
import { KEY_NAMES, keyReader, type KeyStoreClient } from './keys';

function fakeStore(answer: { data: unknown; error?: unknown } | Error) {
  const asked: string[][] = [];
  const client: KeyStoreClient = {
    rpc(_fn, args) {
      asked.push(args.key_names);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ data: answer.data, error: answer.error ?? null });
    },
  };
  return { client, asked };
}

const env = (values: Record<string, string>) => (name: string) => values[name];

describe('keyReader', () => {
  it('prefers the key saved in the dashboard and falls back to the server secret', async () => {
    const { client, asked } = fakeStore({ data: { ANTHROPIC_API_KEY: 'sk-ant-from-dashboard' } });
    const read = await keyReader(client, KEY_NAMES.anthropic, env({ ANTHROPIC_API_KEY: 'sk-ant-from-secret', APP_ORIGIN: 'https://x.example' }));
    expect(read('ANTHROPIC_API_KEY')).toBe('sk-ant-from-dashboard');
    expect(read('APP_ORIGIN')).toBe('https://x.example');
    expect(asked).toEqual([['ANTHROPIC_API_KEY']]);
  });

  it('uses the secret when nothing is saved, when the saved value is blank, or when the database can’t be asked', async () => {
    const secret = env({ RESEND_API_KEY: 're_secret', EMAIL_FROM: 'Lab <lab@example.org>' });
    for (const store of [fakeStore({ data: {} }), fakeStore({ data: { RESEND_API_KEY: '  ' } }), fakeStore({ data: null, error: { message: 'denied' } }), fakeStore(new Error('offline'))]) {
      const read = await keyReader(store.client, KEY_NAMES.resend, secret);
      expect(read('RESEND_API_KEY')).toBe('re_secret');
      expect(read('EMAIL_FROM')).toBe('Lab <lab@example.org>');
    }
    expect((await keyReader(null, KEY_NAMES.resend, secret))('RESEND_API_KEY')).toBe('re_secret');
  });

  it('only answers the names asked from the store, so another service’s saved key can’t leak in', async () => {
    const { client } = fakeStore({ data: { ANTHROPIC_API_KEY: 'sk-ant-x', AGORA_APP_ID: 'a'.repeat(32) } });
    const read = await keyReader(client, KEY_NAMES.anthropic, env({}));
    expect(read('ANTHROPIC_API_KEY')).toBe('sk-ant-x');
    expect(read('AGORA_APP_ID')).toBeUndefined();
  });
});

describe('Check connection', () => {
  const stream = env({
    CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_STREAM_API_TOKEN: 't'.repeat(40), CLOUDFLARE_STREAM_KEY_ID: 'b'.repeat(32),
    CLOUDFLARE_STREAM_KEY_JWK: 'e30=', CLOUDFLARE_STREAM_CUSTOMER_CODE: 'abc123',
  });

  it('names what’s missing before anything is asked', () => {
    expect(isCheckable('anthropic')).toBe(true);
    expect(isCheckable('stripe')).toBe(false);
    expect(missingForCheck('anthropic', env({}))).toMatchObject({ ok: false });
    expect(missingForCheck('anthropic', env({ ANTHROPIC_API_KEY: 'sk-ant-x' }))).toBeNull();
    expect(missingForCheck('cloudflare_stream', stream)).toBeNull();
    expect(missingForCheck('resend', env({ RESEND_API_KEY: 're_x' }))?.message).toMatch(/EMAIL_FROM/);
  });

  it('Cloudflare: reads the account’s Stream signing keys and confirms the key ID', () => {
    expect(cloudflareCheckRequest(stream)).toEqual({
      url: `https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/stream/keys`,
      init: { method: 'GET', headers: { Authorization: `Bearer ${'t'.repeat(40)}` } },
    });
    expect(cloudflareCheckRequest(env({}))).toBeNull();
    expect(describeCloudflareCheck(200, { success: true, result: [{ id: 'b'.repeat(32) }] }, 'b'.repeat(32)).ok).toBe(true);
    expect(describeCloudflareCheck(200, { success: true, result: [{ id: 'c'.repeat(32) }] }, 'b'.repeat(32)).message).toMatch(/signing key ID isn’t/);
    expect(describeCloudflareCheck(403, {}, 'b'.repeat(32)).message).toMatch(/turned the API token down/);
  });

  it('Resend: reads the domains and confirms the sender’s domain is verified', () => {
    const keys = env({ RESEND_API_KEY: 're_abc', EMAIL_FROM: 'Indie Film Lab <lab@theindiefilmcollective.org>' });
    expect(resendCheckRequest(keys)).toEqual({ url: 'https://api.resend.com/domains', init: { method: 'GET', headers: { Authorization: 'Bearer re_abc' } } });
    const from = keys('EMAIL_FROM');
    expect(describeResendCheck(200, { data: [{ name: 'theindiefilmcollective.org', status: 'verified' }] }, from)).toEqual({ ok: true, message: 'Resend accepted the key and theindiefilmcollective.org is verified.' });
    expect(describeResendCheck(200, { data: [{ name: 'theindiefilmcollective.org', status: 'pending' }] }, from).message).toMatch(/isn’t verified/);
    expect(describeResendCheck(200, { data: [] }, from).message).toMatch(/isn’t added/);
    expect(describeResendCheck(401, { name: 'restricted_api_key' }, from).ok).toBe(true);
    expect(describeResendCheck(401, { name: 'validation_error' }, from).ok).toBe(false);
  });

  it('OpenAI and Gemini: one model-list read each; Gemini’s key goes in a header, never the address', () => {
    expect(isCheckable('openai') && isCheckable('gemini')).toBe(true);
    expect(missingForCheck('openai', env({}))?.message).toMatch(/No OpenAI API key/);
    expect(openaiCheckRequest(env({ OPENAI_API_KEY: 'sk-abc' }))).toEqual({ url: 'https://api.openai.com/v1/models', init: { method: 'GET', headers: { Authorization: 'Bearer sk-abc' } } });
    const g = geminiCheckRequest(env({ GEMINI_API_KEY: 'AIzaSecret' }))!;
    expect(g).toEqual({ url: 'https://generativelanguage.googleapis.com/v1beta/models', init: { method: 'GET', headers: { 'x-goog-api-key': 'AIzaSecret' } } });
    expect(g.url).not.toContain('AIza');
    expect(openaiCheckRequest(env({}))).toBeNull();
    expect(describeModelListCheck('openai', 200, { data: [] })).toEqual({ ok: true, message: 'OpenAI accepted the key. It’s kept for future use: nothing in the site uses it yet.' });
    expect(describeModelListCheck('gemini', 200, { models: [] }).ok).toBe(true);
    expect(describeModelListCheck('openai', 401, {}).message).toBe('OpenAI turned the key down.');
    expect(describeModelListCheck('gemini', 400, {}).message).toBe('Google Gemini turned the key down.');
    expect(describeModelListCheck('openai', 429, {}).message).toMatch(/over its limit/);
    expect(describeModelListCheck('gemini', 200, { data: [] }).ok).toBe(false);
  });

  it('Claude API and Agora', () => {
    expect(describeAnthropicCheck({ ok: true })).toEqual({ ok: true, message: 'The Claude API accepted the key.' });
    expect(describeAnthropicCheck({ ok: false, status: 401 }).message).toMatch(/turned the key down/);
    expect(describeAnthropicCheck({ ok: false }).message).toMatch(/didn’t answer as expected\. Try again/);
    expect(agoraCheck(env({ AGORA_APP_ID: 'a'.repeat(32), AGORA_APP_CERTIFICATE: 'b'.repeat(32) })).ok).toBe(true);
    expect(agoraCheck(env({ AGORA_APP_ID: 'nope' })).ok).toBe(false);
  });
});
