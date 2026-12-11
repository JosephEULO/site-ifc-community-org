/** Chapters against a stand-in data service: the right addresses and bodies, and rows shaped for the screens. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflare';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';
import type { ChapterDraft } from './types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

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

const row = {
  id: 'c1', slug: 'testville', name: 'Testville Test Chapter', area: 'Testville, TS', description: 'One town.', cover: null, space_id: 's1', position: 1,
  time_zone: 'America/Chicago', language: 'en', is_open: true, guest_preview: false, modules: { events: true, feed: false, 'rough-cuts': true },
  areas: [{ id: 'a1', country_code: 'US', region: 'Test State', city: 'Testville' }], coordinator_ids: ['p9'], member_count: 3, joined: true, takes_part: true,
};
const draft: ChapterDraft = { slug: 'testville', name: ' Testville Test Chapter ', area: 'Testville, TS', description: 'One town.', spaceId: 's1', timeZone: 'America/Chicago',
  language: 'en', isOpen: true, guestPreview: false };

describe('Chapters on the data service', () => {
  it('reads the chapters and one chapter by its subdomain, shaped for the screens', async () => {
    script['GET /chapters'] = { body: [row] };
    script['GET /chapters/slug/testville'] = { body: { ...row, member_ids: ['p1', 'p2'] } };
    const [c] = await cf.listChapters(me);
    expect(c).toMatchObject({ id: 'c1', slug: 'testville', timeZone: 'America/Chicago', isOpen: true, spaceId: 's1', coordinatorIds: ['p9'], memberCount: 3, joined: true, takesPart: true, hasCover: false });
    expect(c!.modules).toEqual({ events: true, feed: false });
    expect(c!.areas).toEqual([{ id: 'a1', countryCode: 'US', region: 'Test State', city: 'Testville' }]);
    const d = await cf.getChapter(me, 'testville');
    expect(d!.memberIds).toEqual(['p1', 'p2']);
    script['GET /chapters/slug/paris'] = { body: null };
    expect(await cf.getChapter(me, 'paris')).toBeNull();
  });

  it('sends the writes to the right addresses and passes refusals on', async () => {
    script['POST /chapters/c1/join'] = { status: 400, body: { error: 'refused', errors: ['This chapter is for filmmakers in its area. Its coordinators can invite you.'] } };
    expect(await cf.joinChapter(me, 'c1')).toEqual({ ok: false, errors: ['This chapter is for filmmakers in its area. Its coordinators can invite you.'] });
    script['POST /chapters/c1/access'] = { body: true };
    expect(await cf.setChapterAccess(me, 'c1', 'p2', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ profileId: 'p2', allowed: true });
    expect(await cf.setChapterAccess(me, 'c1', 'p2', null)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ profileId: 'p2', allowed: null });
    script['POST /chapters/c1/modules'] = { body: true };
    await cf.setChapterModule(me, 'c1', 'events', false);
    expect(calls.at(-1)).toMatchObject({ url: '/chapters/c1/modules', body: { moduleId: 'events', enabled: false } });
    script['POST /chapters/c1/coordinators/p9/remove'] = { body: true };
    expect(await cf.removeCoordinator(me, 'c1', 'p9')).toEqual({ ok: true, value: true });
    script['GET /chapters/c1/access'] = { body: [{ profile_id: 'p2', allowed: false, set_at: '2026-12-01T00:00:00.000Z', set_by: 'p0' }] };
    expect(await cf.listChapterAccess(me, 'c1')).toEqual([{ profileId: 'p2', allowed: false, setAt: '2026-12-01T00:00:00.000Z', setBy: 'p0' }]);
    script['GET /members/p2/chapters'] = { body: ['c1'] };
    expect(await cf.chaptersOf(me, 'p2')).toEqual(['c1']);
  });

  it('saves a chapter and reads it back; checks the form first', async () => {
    script['POST /chapters/c1/edit'] = { body: true };
    script['GET /chapters/slug/testville'] = { body: { ...row, description: 'One town.' } };
    const saved = await cf.saveChapter(me, 'c1', draft);
    expect(saved.ok && saved.value.slug).toBe('testville');
    expect(calls.find((c) => c.url === '/chapters/c1/edit')!.body).toMatchObject({ name: 'Testville Test Chapter', spaceId: 's1', timeZone: 'America/Chicago', isOpen: true });
    const bad = await cf.saveChapter(me, 'c1', { ...draft, slug: 'www' });
    expect(bad.ok).toBe(false);
    script['POST /chapters'] = { body: 'c2' };
    script['GET /chapters/slug/rome'] = { body: { ...row, id: 'c2', slug: 'rome', name: 'Rome' } };
    const made = await cf.saveChapter(me, null, { ...draft, slug: 'rome', name: 'Rome' });
    expect(made.ok && made.value.id).toBe('c2');
  });

  it('adds a place with its id from the data service', async () => {
    script['POST /chapters/c1/areas'] = { body: { id: 'a2', country_code: 'FR', region: 'Île-de-France', city: '' } };
    expect(await cf.addChapterArea(me, 'c1', { countryCode: 'fr', region: ' Île-de-France ', city: '' })).toEqual({ ok: true, value: { id: 'a2', countryCode: 'FR', region: 'Île-de-France', city: '' } });
    expect(calls.at(-1)!.body).toEqual({ countryCode: 'FR', region: 'Île-de-France', city: '' });
  });
});
