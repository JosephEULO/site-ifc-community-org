/** The free services' config from the Cloudflare data service: the same { data, error } as the service_config rpc. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { serviceConfigFromDataService } from './cloudflareConfig';
import { SERVICES_OFF, toServiceConfig } from './config';
import { setSessionToken } from '../api/cloudflareClient';

let answer: { status?: number; body: unknown } = { body: null };
let paths: string[] = [];

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  paths = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    paths.push(url.replace('https://api.test', ''));
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

it('answers the data service’s config as data, ready for toServiceConfig', async () => {
  const cfg = { turnstile: { on: true, siteKey: '0x4AAAAAAAAAAAAAAAAAAAAA' }, posthog: { on: false, token: null, region: 'eu' }, realtime: { on: false }, webAnalytics: { on: false, token: null } };
  answer = { body: cfg };
  const r = await serviceConfigFromDataService();
  expect(paths).toEqual(['/services/config']);
  expect(r).toEqual({ data: cfg, error: null });
  expect(toServiceConfig(r.data).turnstile).toEqual({ on: true, siteKey: '0x4AAAAAAAAAAAAAAAAAAAAA' });
});

it('answers an error (so config.ts falls back to everything off) when the data service refuses or can’t be reached', async () => {
  answer = { status: 500, body: { error: 'server_error' } };
  const r = await serviceConfigFromDataService();
  expect(r.data).toBeNull();
  expect(r.error?.status).toBe(500);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  const off = await serviceConfigFromDataService();
  expect(off.error?.error).toBe('offline');
  expect(off.error ? SERVICES_OFF : toServiceConfig(off.data)).toEqual(SERVICES_OFF);
});
