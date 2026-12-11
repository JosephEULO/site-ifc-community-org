import { describe, expect, it, vi } from 'vitest';
import { functionsConfig, routeFunctionCalls, runsOnCloudflare } from './functionsRouter';

const SUPA = 'https://proj.supabase.co';
const WORKER = 'https://ifc-functions-staging.example.workers.dev';

describe('server functions switch', () => {
  it('stays on Supabase unless set to cloudflare with a Worker address', () => {
    expect(functionsConfig({}).backend).toBe('supabase');
    expect(functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare' }).backend).toBe('supabase');
    expect(functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: `${WORKER}/` })).toEqual({ backend: 'cloudflare', url: WORKER, only: null });
    expect(functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: WORKER, VITE_FUNCTIONS_ON_CLOUDFLARE: 'guide-chat, tmdb-credits' }).only).toEqual(['guide-chat', 'tmdb-credits']);
  });

  it('moves all functions, or only the ones listed, and never optimise-image', () => {
    const all = functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: WORKER });
    const some = functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: WORKER, VITE_FUNCTIONS_ON_CLOUDFLARE: 'guide-chat' });
    expect(runsOnCloudflare(all, 'invite-member')).toBe(true);
    expect(runsOnCloudflare(all, 'optimise-image')).toBe(false);
    expect(runsOnCloudflare(some, 'guide-chat')).toBe(true);
    expect(runsOnCloudflare(some, 'invite-member')).toBe(false);
  });

  it('changes only the address: headers, body and every other call stay the same', async () => {
    const base = vi.fn(async () => new Response('ok'));
    const f = routeFunctionCalls(SUPA, functionsConfig({ VITE_FUNCTIONS_BACKEND: 'cloudflare', VITE_FUNCTIONS_URL: WORKER, VITE_FUNCTIONS_ON_CLOUDFLARE: 'guide-chat' }), base as unknown as typeof fetch);
    const init = { method: 'POST', headers: { Authorization: 'Bearer member', apikey: 'anon' }, body: '{"q":1}' };
    await f(`${SUPA}/functions/v1/guide-chat`, init);
    await f(`${SUPA}/functions/v1/invite-member`, init);
    await f(`${SUPA}/rest/v1/profiles?select=*`);
    await f(new Request(`${SUPA}/functions/v1/guide-chat?x=1`, { method: 'POST', body: 'b' }));
    const urls = base.mock.calls.map((c) => { const i = (c as unknown[])[0]; return typeof i === 'string' ? i : (i as Request).url; });
    expect(urls).toEqual([`${WORKER}/guide-chat`, `${SUPA}/functions/v1/invite-member`, `${SUPA}/rest/v1/profiles?select=*`, `${WORKER}/guide-chat?x=1`]);
    expect((base.mock.calls[0] as unknown[])[1]).toBe(init);
  });

  it('with the switch off, it is the plain fetch', () => {
    const base = vi.fn() as unknown as typeof fetch;
    expect(routeFunctionCalls(SUPA, functionsConfig({}), base)).toBe(base);
  });
});
