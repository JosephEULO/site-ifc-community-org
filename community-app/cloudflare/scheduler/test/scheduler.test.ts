import { describe, expect, it, vi } from 'vitest';
import worker, { health, runJobs, unsubscribe, type Env } from '../src/index';

function env(over: Partial<Env> = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const e: Env = {
    FUNCTIONS: { fetch: async (url, init) => { calls.push({ url, init }); return new Response('{}', { status: 200 }); } },
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ...over,
  };
  return { e, calls };
}

describe('scheduler', () => {
  it('runs push every minute and the newsletter every 10 minutes, with the service role key', async () => {
    const { e, calls } = env();
    expect(await runJobs('* * * * *', e)).toEqual([{ job: 'send-push', status: 200 }]);
    expect(await runJobs('*/10 * * * *', e)).toEqual([{ job: 'send-newsletter', status: 200 }]);
    expect(calls.map((c) => c.url)).toEqual(['https://functions/send-push', 'https://functions/send-newsletter']);
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer service');
  });
  it('runs daily upkeep at 09:00 UTC only where its switch says, and never by default', async () => {
    const supa = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    let { e, calls } = env();
    expect(await runJobs('0 9 * * *', e, supa)).toEqual([]);
    ({ e, calls } = env({ DAILY_UPKEEP: 'nonsense' }));
    expect(await runJobs('0 9 * * *', e, supa)).toEqual([]);
    expect(calls).toHaveLength(0);
    ({ e, calls } = env({ DAILY_UPKEEP: 'cloudflare' }));
    expect(await runJobs('0 9 * * *', e, supa)).toEqual([{ job: 'daily-upkeep', status: 200 }]);
    expect(calls.map((c) => c.url)).toEqual(['https://functions/daily-upkeep']);
    ({ e, calls } = env({ DAILY_UPKEEP: 'supabase' }));
    expect(await runJobs('0 9 * * *', e, supa)).toEqual([{ job: 'daily-upkeep', status: 200 }]);
    expect(calls).toHaveLength(0);
    const [url, init] = (supa as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe('https://db.test/functions/v1/daily-upkeep');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer service');
    ({ e, calls } = env({ DAILY_UPKEEP: 'off' }));
    expect(await runJobs('0 9 * * *', e, supa)).toEqual([]);
    expect(calls).toHaveLength(0);
  });
  it('does nothing without the key', async () => {
    const { e, calls } = env({ SUPABASE_SERVICE_ROLE_KEY: undefined });
    expect(await runJobs('* * * * *', e)).toEqual([]);
    expect(calls).toHaveLength(0);
  });
  it('health is up only when the database answers', async () => {
    const { e } = env();
    expect((await health(e, vi.fn(async () => new Response('[]', { status: 200 })) as unknown as typeof fetch)).status).toBe(200);
    expect((await health(e, vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch)).status).toBe(503);
    expect((await health(e, vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch)).status).toBe(503);
    expect((await worker.fetch(new Request('https://x.test/other'), e)).status).toBe(404);
  });
  it('passes its one-click unsubscribe address to the newsletter run', async () => {
    const { e, calls } = env({ PUBLIC_URL: 'https://sched.test/' });
    await runJobs('*/10 * * * *', e);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ unsubscribeEndpoint: 'https://sched.test/newsletter/unsubscribe' });
  });
  it('one-click unsubscribe acts only on POST; a visit goes to the page that asks first', async () => {
    const { e } = env({ SITE_URL: 'https://site.test' });
    const token = 'a'.repeat(64);
    const f = vi.fn(async () => new Response('true', { status: 200 })) as unknown as typeof fetch;
    const visit = await unsubscribe(new Request(`https://s.test/newsletter/unsubscribe?token=${token}`), e, f);
    expect(visit.status).toBe(303);
    expect(visit.headers.get('Location')).toBe(`https://site.test/newsletter/unsubscribe?token=${token}`);
    expect(f).not.toHaveBeenCalled();
    const post = await unsubscribe(new Request(`https://s.test/newsletter/unsubscribe?token=${token}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), e, f);
    expect(post.status).toBe(200);
    expect((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![0]).toBe('https://db.test/rest/v1/rpc/unsubscribe_newsletter');
    expect((await unsubscribe(new Request('https://s.test/newsletter/unsubscribe?token=bad', { method: 'POST' }), e, f)).status).toBe(400);
  });
});
