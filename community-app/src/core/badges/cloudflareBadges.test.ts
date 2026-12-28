/** Badges and Luminary on the Cloudflare data service (cloudflare/data/src/modules/badges.js), against a stand-in service. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';
import * as cf from './cloudflareBadges';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor = { member: null, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${method} ${path}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); vi.resetModules(); });

describe('Cloudflare badges', () => {
  it('reads the member’s own badges, Luminary included, and drops ids this app doesn’t know', async () => {
    script['GET /badges/mine'] = { body: [
      { id: 'first_post', earnedAt: '2026-11-20T10:00:00.000Z', pinned: true },
      { id: 'luminary', earnedAt: '2026-11-30T02:00:00.000Z', pinned: false },
      { id: 'from_the_future', earnedAt: null, pinned: false },
    ] };
    expect((await cf.getMyBadges(me))?.map((b) => b.id)).toEqual(['first_post', 'luminary']);
    expect(await cf.getMyBadges(visitor)).toBeNull();
    script['GET /badges/mine'] = { body: null };
    expect(await cf.getMyBadges(me)).toBeNull();
  });

  it('pins and unpins, and says so plainly when it can’t', async () => {
    script['POST /badges/pin'] = { body: true };
    expect(await cf.pinMyBadge(me, 'luminary', true)).toEqual({ ok: true, value: null });
    expect(calls.at(-1)).toEqual({ url: '/badges/pin', method: 'POST', body: { badge: 'luminary', pin: true } });
    script['POST /badges/pin'] = { body: false };
    expect(await cf.pinMyBadge(me, 'luminary', false)).toEqual({ ok: false, errors: ['That badge couldn’t be changed. Try again.'] });
  });

  it('reads a member’s pinned badges, and nothing when the service says no', async () => {
    script['GET /badges/pinned/p2'] = { body: [{ id: 'luminary', earnedAt: '2026-11-30T02:00:00.000Z' }] };
    expect(await cf.getPinnedBadges('p2')).toEqual([{ id: 'luminary', earnedAt: '2026-11-30T02:00:00.000Z' }]);
    expect(await cf.getPinnedBadges('p3')).toEqual([]);
  });

  it('is what the app uses with VITE_BACKEND=cloudflare', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const badges = await import('./index');
    const twin = await import('./cloudflareBadges');
    for (const name of ['getMyBadges', 'pinMyBadge', 'getPinnedBadges'] as const) expect(badges[name], name).toBe(twin[name]);
  });
});
