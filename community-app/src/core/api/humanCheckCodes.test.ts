/**
 * SIGNIN-002: emailed codes while the "I'm human" check (Turnstile) is on. The data service refuses a code without a
 * passed check, so on Cloudflare the app must show the check, send its token with every request for a code, and say the
 * service's own words when it refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SITE_KEY = '0x4AAAAAAAAAAAAAAAAAAAAA';
let checkOn = true;
let configFails = false;
let start: { status?: number; body: unknown };
let bodies: unknown[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_BACKEND', 'cloudflare');
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  checkOn = true;
  configFails = false;
  start = { body: { result: 'sent' } };
  bodies = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    let a: { status?: number; body: unknown } = { status: 404, body: { error: 'not_found' } };
    if (url.endsWith('/services/config')) a = { body: { turnstile: { on: checkOn, siteKey: checkOn ? SITE_KEY : null } } };
    if (url.endsWith('/services/config') && configFails) a = { status: 500, body: { error: 'server_error' } };
    if (url.endsWith('/auth/email/start')) { bodies.push(JSON.parse(String(init.body))); a = start; }
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

async function app() {
  const services = await import('../services');
  await services.loadServiceConfig();
  return { services, cf: await import('./cloudflareApi') };
}

describe('the check is on', () => {
  it('reaches the screens on Cloudflare, as the data service says', async () => {
    const { services } = await app();
    expect(services.currentServiceConfig().turnstile).toEqual({ on: true, siteKey: SITE_KEY });
  });

  it('stays on when the Sign-in & safety group is off in the menu: the data service still asks for it', async () => {
    const { services } = await app();
    const { adminStore } = await import('./adminStore');
    adminStore.replaceModules({ grouped_menu: true, group_signin: false, turnstile: true });
    expect(adminStore.groupAllows('turnstile')).toBe(false);
    await services.loadServiceConfig();
    expect(services.currentServiceConfig().turnstile.on).toBe(true);
  });

  it('stays on when one re-read of the config fails', async () => {
    const { services } = await app();
    configFails = true;
    await services.loadServiceConfig();
    expect(services.currentServiceConfig().turnstile).toEqual({ on: true, siteKey: SITE_KEY });
  });

  it('sends the sign-in token with the address, once, and resets the check for the next try', async () => {
    const { services, cf } = await app();
    const reset = vi.fn();
    services.registerHumanReset('signin', reset);
    services.setHumanToken('signin', 'token-1');
    expect(await cf.startEmailCode('maya@example.test')).toEqual({ ok: true, value: true });
    expect(bodies).toEqual([{ email: 'maya@example.test', token: 'token-1' }]);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(await cf.startEmailCode('maya@example.test')).toEqual({ ok: false, errors: [services.HUMAN_CHECK_FIRST] });
    expect(bodies).toHaveLength(1);
  });

  it('Join sends the join screen’s token', async () => {
    const { services, cf } = await app();
    services.setHumanToken('signup', 'token-join');
    const r = await cf.signUp({ firstName: 'Nia', lastName: 'Brooks', email: 'new@example.test', password: '' });
    expect(r).toEqual({ ok: true, value: { needsEmailConfirmation: true } });
    expect(bodies).toEqual([{ email: 'new@example.test', token: 'token-join' }]);
  });

  it('a wrong address keeps the token for the corrected one', async () => {
    const { services, cf } = await app();
    services.setHumanToken('signin', 'token-2');
    expect((await cf.startEmailCode('nope')).ok).toBe(false);
    expect((await cf.startEmailCode('maya@example.test')).ok).toBe(true);
    expect(bodies).toEqual([{ email: 'maya@example.test', token: 'token-2' }]);
  });

  it('a refused check shows the data service’s own words, not "Something went wrong"', async () => {
    const { services, cf } = await app();
    const words = 'The check didn’t pass. Let it run again, then try again.';
    start = { status: 403, body: { result: 'human_check', error: words } };
    services.setHumanToken('signin', 'token-3');
    expect(await cf.startEmailCode('maya@example.test')).toEqual({ ok: false, errors: [words] });
  });
});

describe('the check is off', () => {
  it('sends the address alone, as before, whatever token is lying around', async () => {
    checkOn = false;
    const { services, cf } = await app();
    services.setHumanToken('signin', 'stray');
    expect(services.currentServiceConfig().turnstile).toEqual({ on: false, siteKey: null });
    expect(await cf.startEmailCode('maya@example.test')).toEqual({ ok: true, value: true });
    expect(bodies).toEqual([{ email: 'maya@example.test' }]);
  });

  it('switched on after this page loaded: says to reload, since no check is on the page to finish', async () => {
    checkOn = false;
    const { cf } = await app();
    start = { status: 400, body: { result: 'human_check', error: 'Finish the quick “I’m human” check first.' } };
    const r = await cf.startEmailCode('maya@example.test');
    expect(r.ok ? [] : r.errors).toEqual([expect.stringMatching(/Reload the page/)]);
  });
});
