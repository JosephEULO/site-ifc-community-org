/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md): the Events page, hosting, editing, approval, Featured picks, pictures,
 * About and the banner switch, against a stand-in data service. They send what the data service needs and shape its answers
 * the same way supabaseEventsDir.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareEventsDir';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const row = (over: Record<string, unknown> = {}) => ({
  id: 'e1', title: 'Night shoot', kind: 'rough_cuts', startsAt: '2026-12-01T19:00:00.000Z', endsAt: null, location: 'Brooklyn', online: false,
  spaceId: 's1', lab: false, locked: false, summary: 'Bring a camera and a friend.', description: 'Details', banner: { path: 'events/b.webp', focusX: 40, focusY: 60, zoom: 1 },
  image: null, status: 'scheduled', createdBy: 'p1', showAvatar: true, isDemo: false, approval: 'approved', approvalNote: '', featuredRank: 2,
  capacity: null, registrationRequired: false, going: 3, interested: 1, myRsvp: 'going', ...over,
});
const input = { title: '  Night shoot ', kind: 'Rough Cuts' as const, startsAt: '2026-12-01T19:00:00.000Z', endsAt: '', location: ' Brooklyn ', online: false,
  spaceId: '', summary: ' Bring a camera and a friend. ', description: 'Details' };

describe('the directory', () => {
  it('shapes each row as the Supabase twin does', async () => {
    script['GET /events/directory'] = { body: [row(), row({ id: 'e2', approval: 'pending', approvalNote: 'Add a place.', spaceId: null, online: true, showAvatar: false })] };
    const dir = await cf.getEventDirectory(me);
    expect(dir[0]).toMatchObject({ featuredRank: 2, going: 3, interested: 1, myRsvp: 'going', lab: false, locked: false });
    expect(dir[0]!.event).toMatchObject({ id: 'e1', kind: 'Rough Cuts', spaceId: 's1', createdBy: 'p1', description: 'Details' });
    expect(dir[0]!.event.banner).toMatchObject({ focusX: 40, focusY: 60, zoom: 1 });
    expect(dir[0]!.event.image).toBeUndefined();
    expect(dir[1]!.event).toMatchObject({ approval: 'pending', approvalNote: 'Add a place.', online: true, showAvatar: false });
    expect(dir[1]!.event.spaceId).toBeUndefined();
  });

  it('lists published events for the other pages, and answers even when the service fails', async () => {
    script['GET /events/directory'] = { body: [row(), row({ id: 'e2', approval: 'pending' }), row({ id: 'e3', spaceId: 's2' })] };
    expect((await cf.getEvents()).map((e) => e.id)).toEqual(['e1', 'e3']);
    expect((await cf.getSpaceEvents('s2')).map((e) => e.id)).toEqual(['e3']);
    script['GET /events/directory'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getEvents()).toEqual([]);
    await expect(cf.getEventDirectory(me)).rejects.toThrow();
  });

  it('asks who may host only for members', async () => {
    expect(await cf.myEventHostMode(visitor)).toBe('none');
    expect(calls).toHaveLength(0);
    script['GET /events/host-mode'] = { body: 'submit' };
    expect(await cf.myEventHostMode(me)).toBe('submit');
    script['GET /events/host-mode'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.myEventHostMode(me)).toBe('none');
  });
});

describe('hosting and editing', () => {
  it('creates an event with the trimmed payload, then shows it as the directory does', async () => {
    script['POST /events'] = refusal('Hosting events comes with the Filmmaker membership and up.');
    expect(await cf.createEvent(me, input)).toEqual({ ok: false, errors: ['Hosting events comes with the Filmmaker membership and up.'] });
    expect(calls.at(-1)!.body).toEqual({ title: 'Night shoot', kind: 'Rough Cuts', startsAt: '2026-12-01T19:00:00.000Z', endsAt: null, location: 'Brooklyn',
      online: false, spaceId: null, summary: 'Bring a camera and a friend.', description: 'Details', status: 'scheduled' });
    script['POST /events'] = { body: { id: 'e9', approval: 'pending' } };
    script['GET /events/directory'] = { body: [row({ id: 'e9', approval: 'pending' })] };
    const made = await cf.createEvent(me, input);
    expect(made.ok && made.value).toMatchObject({ id: 'e9', approval: 'pending' });
    script['GET /events/directory'] = { body: [] };
    expect(await cf.createEvent(me, input)).toEqual({ ok: false, errors: ['The event was saved, but it can’t be shown yet.'] });
  });

  it('saves edits, reviews and Featured picks, passing refusals through', async () => {
    script['GET /events/directory'] = { body: [row({ approval: 'pending' })] };
    script['POST /events/e1/save'] = { body: { id: 'e1', approval: 'pending' } };
    const saved = await cf.updateEvent(me, 'e1', { ...input, status: 'postponed' });
    expect(saved.ok && saved.value.approval).toBe('pending');
    expect(calls.find((c) => c.url === '/events/e1/save')!.body).toMatchObject({ status: 'postponed', title: 'Night shoot' });
    script['POST /events/e1/save'] = refusal("Only the event's host or the team can edit it.");
    expect(await cf.updateEvent(me, 'e1', input)).toEqual({ ok: false, errors: ["Only the event's host or the team can edit it."] });
    script['POST /events/e1/review'] = { body: true };
    expect((await cf.reviewEvent(me, 'e1', false, 'Add a place.')).ok).toBe(true);
    expect(calls.find((c) => c.url === '/events/e1/review')!.body).toEqual({ approve: false, note: 'Add a place.' });
    script['POST /events/e1/review'] = refusal('Only the team can approve events.');
    expect(await cf.reviewEvent(me, 'e1', true)).toEqual({ ok: false, errors: ['Only the team can approve events.'] });
    script['POST /events/featured'] = { body: ['e1'] };
    expect(await cf.saveFeaturedEvents(me, ['e1'])).toEqual({ ok: true, value: ['e1'] });
    expect(calls.at(-1)!.body).toEqual({ events: ['e1'] });
    script['POST /events/featured'] = refusal('Feature up to 5 events.');
    expect(await cf.saveFeaturedEvents(me, ['1', '2', '3', '4', '5', '6'])).toEqual({ ok: false, errors: ['Feature up to 5 events.'] });
  });

  it('changes pictures, About and the banner switch', async () => {
    script['GET /events/directory'] = { body: [row()] };
    script['POST /events/e1/picture'] = { body: { id: 'e1' } };
    const pic = await cf.setEventPicture(me, 'e1', 'banner', { src: 'https://cdn.test/x.webp', focusX: 40.4, focusY: 60, zoom: 1.234 } as never);
    expect(pic.ok).toBe(true);
    expect(calls.find((c) => c.url === '/events/e1/picture')!.body).toEqual({ slot: 'banner', picture: { url: 'https://cdn.test/x.webp', focusX: 40, focusY: 60, zoom: 1.23 } });
    await cf.setEventPicture(me, 'e1', 'avatar', null);
    expect(calls.filter((c) => c.url === '/events/e1/picture').at(-1)!.body).toEqual({ slot: 'image', picture: null });
    script['POST /events/e1/picture'] = refusal('Only the event’s host and the team can change its pictures.');
    expect(await cf.setEventPicture(me, 'e1', 'banner', null)).toEqual({ ok: false, errors: ['Only the event’s host and the team can change its pictures.'] });
    script['POST /events/e1/about'] = { body: { description: 'Cleaned' } };
    expect(await cf.setEventAbout('e1', '  Cleaned ')).toEqual({ ok: true, value: 'Cleaned' });
    expect(calls.at(-1)!.body).toEqual({ text: '  Cleaned ' });
    script['POST /events/e1/about'] = refusal("You can't change this page.");
    expect(await cf.setEventAbout('e1', 'x')).toEqual({ ok: false, errors: ["You can't change this page."] });
    script['POST /events/e1/show-avatar'] = { body: { show_avatar: false } };
    expect(await cf.setEventShowAvatar('e1', false)).toEqual({ ok: true, value: false });
    expect(calls.at(-1)!.body).toEqual({ on: false });
  });
});
