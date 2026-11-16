import { describe, expect, it, vi } from 'vitest';
import worker, { health, runJobs, type Env } from '../src/index';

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
});
