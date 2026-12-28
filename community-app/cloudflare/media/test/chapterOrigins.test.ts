/**
 * Chapter sites (https://<slug>.<base>) upload pictures through the media Worker too. They aren't listed in
 * APP_ORIGINS: the Worker asks the data service (GET /origins/allowed) whether the origin is a live chapter's site, and
 * remembers the answer for a minute. Made-up chapters only.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { handle, type Deps } from '../src/index';
import { forgetOrigins } from '../src/checks';
import type { Env, R2Bucket } from '../src/env';

const LIVE = 'https://testlandia.theindiefilmcollective.org';
function setup(mode = 'data') {
  const asked: string[] = [];
  const DATA = {
    fetch: async (req: Request) => {
      const u = new URL(req.url);
      asked.push(u.pathname + u.search);
      if (u.pathname === '/origins/allowed') return Response.json({ allowed: u.searchParams.get('origin') === LIVE });
      return new Response('?', { status: 404 });
    },
  };
  const bucket = { async get() { return null; }, async head() { return null; }, async put() {}, async delete() {} } as unknown as R2Bucket;
  const env = {
    MEDIA: bucket, IMAGES: {} as Env['IMAGES'], SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon',
    APP_ORIGINS: 'https://community.theindiefilmcollective.org', MEDIA_SIGNING_KEY: 'test-key', MEDIA_AUTH: mode, DATA,
  } as unknown as Env;
  const deps: Deps = { fetch: (async () => new Response('?', { status: 500 })) as typeof fetch, now: () => 1_800_000_000_000 };
  return { env, deps, asked };
}
const preflight = (origin: string) => new Request('https://media.example/upload', { method: 'OPTIONS', headers: { Origin: origin } });

beforeEach(() => forgetOrigins());

describe('media Worker: chapter sites', () => {
  it('allows a live chapter’s site, asking the data service once a minute', async () => {
    const { env, deps, asked } = setup();
    for (let i = 0; i < 2; i++) {
      const res = await handle(preflight(LIVE), env, deps);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(LIVE);
    }
    expect(asked).toEqual([`/origins/allowed?origin=${encodeURIComponent(LIVE)}`]);
  });

  it('refuses an archived or unknown chapter and lookalike hosts', async () => {
    const { env, deps } = setup();
    for (const bad of ['https://archivedtown.theindiefilmcollective.org', 'https://testlandia.theindiefilmcollective.org.evil.com', 'https://evil.example']) {
      expect((await handle(preflight(bad), env, deps)).headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });

  it('still allows APP_ORIGINS without asking, and asks nothing outside data mode', async () => {
    let s = setup();
    expect((await handle(preflight('https://community.theindiefilmcollective.org'), s.env, s.deps)).headers.get('Access-Control-Allow-Origin')).toBe('https://community.theindiefilmcollective.org');
    expect(s.asked).toEqual([]);
    s = setup('supabase');
    expect((await handle(preflight(LIVE), s.env, s.deps)).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(s.asked).toEqual([]);
  });
});
