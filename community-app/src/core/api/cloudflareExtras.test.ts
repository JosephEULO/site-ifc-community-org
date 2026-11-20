/**
 * Piece 11 of the move to Cloudflare (App-Switch-Map.md): importing credits through TMDB, Community at a Glance and the
 * Super Admin's member list, against a stand-in data service, shaped as supabaseApi.ts shaped Supabase's answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareExtras';
import { setSessionToken } from './cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const admin = { member: { id: 'a1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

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
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

describe('findCredits', () => {
  it('sends the IMDb address and returns the person’s name and credits', async () => {
    const credit = { id: 'c1', kind: 'cast', title: 'Night Bus', media: 'movie', year: '2024', role: 'Dee', department: 'Acting' };
    script['POST /tmdb/credits'] = { body: { person: { name: 'Maya Okafor' }, credits: [credit] } };
    expect(await cf.findCredits(me, 'https://www.imdb.com/name/nm0000001/')).toEqual({ ok: true, value: { name: 'Maya Okafor', credits: [credit] } });
    expect(calls).toEqual([{ url: '/tmdb/credits', method: 'POST', body: { imdbUrl: 'https://www.imdb.com/name/nm0000001/' } }]);
  });

  it('passes the data service’s words through, and says TMDB couldn’t be reached otherwise', async () => {
    script['POST /tmdb/credits'] = { status: 503, body: { error: 'refused', errors: ['Importing credits isn’t switched on yet.'] } };
    expect(await cf.findCredits(me, 'x')).toEqual({ ok: false, errors: ['Importing credits isn’t switched on yet.'] });
    script['POST /tmdb/credits'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.findCredits(me, 'x')).toEqual({ ok: false, errors: ['TMDB couldn’t be reached. Try again in a minute.'] });
    script['POST /tmdb/credits'] = { body: { person: { name: 'X' } } };
    expect(await cf.findCredits(me, 'x')).toEqual({ ok: false, errors: ['TMDB couldn’t be reached. Try again in a minute.'] });
  });
});

describe('getCommunityStats', () => {
  it('reads the counts, with the Members page row when present', async () => {
    script['GET /community/stats'] = { body: { members: 5, projects: 2, upcomingEvents: 1, events: 3, states: 3, countries: 2, statsMin: 50 } };
    expect(await cf.getCommunityStats()).toEqual({ members: 5, projects: 2, upcomingEvents: 1, events: 3, states: 3, countries: 2, statsMin: 50 });
    script['GET /community/stats'] = { body: { members: 5, projects: 2, upcomingEvents: 1 } };
    expect(await cf.getCommunityStats()).toEqual({ members: 5, projects: 2, upcomingEvents: 1 });
    script['GET /community/stats'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getCommunityStats()).toBeNull();
  });
});

describe('listAllMembers', () => {
  it('is the Super Admin’s alone, A to Z, mapped through toMember', async () => {
    expect(await cf.listAllMembers(me)).toBeNull();
    expect(calls).toHaveLength(0);
    const row = (id: string, name: string, handle: string) => ({ id, handle, display_name: name, pronouns: null, location: 'Elizabeth, NJ', bio: '', avatar: null, banner: null,
      platform_role: 'member', open_to_collaborate: false, handle_changed_at: null, created_at: '2026-01-01T00:00:00.000Z', profile_roles: [{ role_id: 'actor', rank: 1, display_label: null }] });
    script['GET /admin/members'] = { body: [row('p2', 'Zoe Zed', 'zoe'), row('p1', 'Ana Reyes', 'ana')] };
    const list = (await cf.listAllMembers(admin))!;
    expect(list.map((m) => m.handle)).toEqual(['ana', 'zoe']);
    expect(list[0]).toMatchObject({ id: 'p1', displayName: 'Ana Reyes', location: 'Elizabeth, NJ' });
    script['GET /admin/members'] = { status: 403, body: { error: 'forbidden' } };
    await expect(cf.listAllMembers(admin)).rejects.toThrow("You can't do that here.");
  });
});
