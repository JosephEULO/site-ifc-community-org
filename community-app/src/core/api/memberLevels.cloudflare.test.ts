/** The Member levels editor against a stand-in data service (MOD-001): what the app sends, and what it takes back. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Viewer } from '../types';

const admin = { member: { id: 'p0', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, { status?: number; body: unknown }> = {};
let api: typeof import('./memberLevels');
let store: typeof import('./adminStore').adminStore;
let access: typeof import('../membership/memberAccess');

beforeAll(async () => {
  vi.stubEnv('VITE_BACKEND', 'cloudflare');
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url: url.replace('https://api.test', ''), method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${method} ${url.replace('https://api.test', '')}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
  vi.resetModules();
  api = await import('./memberLevels');
  store = (await import('./adminStore')).adminStore;
  access = await import('../membership/memberAccess');
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
beforeEach(() => { calls = []; script = {}; store.replaceModules({ member_levels_editor: true }); store.replaceLevelEdits({}); });

it('reads the names, lists and prices, leaving out what it does not know', async () => {
  script['GET /member-levels'] = { body: [
    { id: 'community', name: null, unlocks: null, price_cents: null }, { id: 'talent', name: 'Performer', unlocks: ['A stage'], price_cents: 2450 }, { id: 'other', name: 'x', unlocks: null, price_cents: 1 },
  ] };
  expect(await api.loadLevelEdits()).toEqual({ community: { name: null, unlocks: null, priceCents: null }, talent: { name: 'Performer', unlocks: ['A stage'], priceCents: 2450 } });
  script['GET /member-levels'] = { status: 404, body: { error: 'module_off' } };
  expect(await api.loadLevelEdits()).toBeNull();
});

it('saves words and prices, and changes nothing here when the data service refuses', async () => {
  script['POST /admin/member-levels/talent'] = { body: { name: 'Performer', unlocks: null } };
  expect(await api.saveLevelWords(admin, 'talent', { name: ' Performer ', unlocks: [] })).toEqual({ ok: true, value: { name: 'Performer', unlocks: null } });
  expect(calls.at(-1)!.body).toEqual({ name: 'Performer', unlocks: [] });
  script['POST /admin/member-levels/talent/price'] = { body: { price_cents: 2450 } };
  expect(await api.saveLevelPrice(admin, 'talent', 2450, 1999)).toEqual({ ok: true, value: 2450 });
  expect(calls.at(-1)!.body).toEqual({ price_cents: 2450, was_cents: 1999 });
  expect(store.levelEdits().talent).toEqual({ name: 'Performer', unlocks: null, priceCents: 2450 });
  script['POST /admin/member-levels/talent/price'] = { status: 403, body: { error: 'forbidden' } };
  expect(await api.saveLevelPrice(admin, 'talent', 3000, 2450)).toEqual({ ok: false, errors: ['Only the Super Admin can change this.'] });
  expect(store.levelEdits().talent!.priceCents).toBe(2450);
  calls = [];
  expect((await api.saveLevelPrice(admin, 'talent', 1, 2450)).ok).toBe(false);
  expect(calls).toEqual([]);
});

it('opens pages by the levels the data service says the member holds, only while the editor is on', async () => {
  script['GET /billing/summary'] = { body: { tier: 'filmmaker' } };
  script['GET /collective-plus/me'] = { body: { option: 'talent_creator', extras: [] } };
  expect(await api.loadMyLevels(false)).toEqual(['filmmaker']);
  expect(await api.loadMyLevels(true)).toEqual(['filmmaker', 'talent']);
  const talentOnly = { kind: 'pick', tiers: ['talent'], below: 'locked' } as const;
  access.setMyLevels('p1', ['filmmaker', 'talent']);
  store.replaceModules({ member_levels_editor: true, collective_plus: true });
  expect(access.memberAccess(talentOnly, 'p1', false)).toBe('full');
  expect(access.memberAccess(talentOnly, 'p2', false)).toBe('locked');
  store.replaceModules({ collective_plus: true });
  expect(access.memberAccess(talentOnly, 'p1', false)).toBe('locked');
  access.setMyLevels(null);
});
