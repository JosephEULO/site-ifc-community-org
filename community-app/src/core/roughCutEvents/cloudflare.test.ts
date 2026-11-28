/** Rough Cuts Events against a stand-in data service: the right addresses and bodies, and rows shaped for the screens. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflare';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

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

const card = { id: 'p2', handle: 'anareyes', display_name: 'Ana Reyes', avatar: null };
const eventRow = { id: 'e1', title: 'Winter Shorts', description: '', starts_at: '2026-12-12T00:00:00.000Z', place: 'Online', submissions_close_at: null, slots: 6,
  max_minutes: 15, cover: null, status: 'open', accepting: true, approved_count: 1, lineup_people: [card], my_entry: { id: 'n1', film_id: 'f1', film_title: 'Paper Moon', status: 'waiting', host_note: '' } };
const filmRow = { id: 'f1', kind: 'rough_cut', title: 'Paper Moon', logline: 'x', video_url: 'https://vimeo.com/1', runtime_minutes: 12, credits: '', feedback_wanted: '',
  audience: 'members', challenge_id: null, status: 'listed', review_note: null, created_at: 'a', listed_at: 'a', insight: true, owner: card, awards: [], votes: 0, mine: false, stage: 'Rough cut' };

describe('Rough Cuts events on the data service', () => {
  it('reads the events and one event, shaped for the screens', async () => {
    script['GET /rough-cut-events'] = { body: [eventRow] };
    script['GET /rough-cut-events/e1'] = { body: { ...eventRow, lineup: [{ id: 'n2', status: 'approved', position: 1, host_note: '', created_at: 'a', member: card, film: filmRow,
      feedback: { categories: [{ key: 'story', rating: true }], questions: [] } }] } };
    const [e] = await cf.listEvents(me);
    expect(e).toMatchObject({ id: 'e1', startsAt: '2026-12-12T00:00:00.000Z', maxMinutes: 15, approvedCount: 1, myEntry: { filmTitle: 'Paper Moon', status: 'waiting' } });
    expect(e!.lineupPeople[0]!.displayName).toBe('Ana Reyes');
    const d = await cf.getEvent(me, 'e1');
    expect(d!.lineup[0]).toMatchObject({ position: 1, film: { title: 'Paper Moon', stage: 'Rough cut', insight: true }, feedback: { categories: [{ key: 'story' }] } });
    expect(d!.entries).toBeUndefined();
    expect(await cf.getEvent(me, 'missing')).toBeNull();
  });

  it('sends the writes to the right addresses and passes refusals on', async () => {
    script['POST /rough-cut-events/e1/entries'] = { body: 'n9' };
    script['POST /rough-cut-event-entries/n9/decide'] = { status: 400, body: { error: 'refused', errors: ['The lineup is full (6 films). Raise the number of films or take one out first.'] } };
    script['POST /rough-cut-events/e1/lineup'] = { body: true };
    expect(await cf.sendFilm(me, 'e1', 'f1')).toEqual({ ok: true, value: 'n9' });
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { filmId: 'f1' } });
    expect(await cf.decideEntry(me, 'n9', 'approved', 'Hi')).toEqual({ ok: false, errors: ['The lineup is full (6 films). Raise the number of films or take one out first.'] });
    expect(calls.at(-1)!.body).toEqual({ decision: 'approved', note: 'Hi' });
    expect(await cf.orderLineup(me, 'e1', ['n2', 'n1'])).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ order: ['n2', 'n1'] });
  });

  it('shows the cover picture (uploaded, or an older link) and saves a new one by its path (migration 0024)', async () => {
    vi.stubEnv('VITE_MEDIA_BACKEND', 'r2');
    vi.stubEnv('VITE_MEDIA_URL', 'https://media.test');
    script['GET /rough-cut-events'] = { body: [
      { ...eventRow, cover: { path: 'u1/picture/rough_cut_event/e1/banner/a.jpg', focusX: 30, focusY: 60, zoom: 1.5 } },
      { ...eventRow, id: 'e2', cover: { url: 'https://example.com/old.jpg', focusX: 50, focusY: 50, zoom: 1 } },
      { ...eventRow, id: 'e3', cover: null },
    ] };
    const [a, b, c] = await cf.listEvents(me);
    expect(a!.cover).toEqual({ src: 'https://media.test/pictures/u1/picture/rough_cut_event/e1/banner/a.jpg', focusX: 30, focusY: 60, zoom: 1.5 });
    expect(b!.cover).toEqual({ src: 'https://example.com/old.jpg', focusX: 50, focusY: 50, zoom: 1 });
    expect(c!.cover).toBeNull();

    script['POST /rough-cut-events/e1/cover'] = { body: true };
    expect(await cf.setEventCover(me, 'e1', { src: 'https://media.test/pictures/u1/picture/rough_cut_event/e1/banner/b.jpg', focusX: 40.4, focusY: 50, zoom: 1.234 })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)).toMatchObject({ url: '/rough-cut-events/e1/cover', method: 'POST', body: { cover: { path: 'u1/picture/rough_cut_event/e1/banner/b.jpg', focusX: 40, focusY: 50, zoom: 1.23 } } });
    expect(await cf.setEventCover(me, 'e1', null)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ cover: null });

    // Saving the event's details no longer sends a cover link, so the data service keeps whatever cover is there.
    script['POST /rough-cut-events/e1/edit'] = { body: true };
    await cf.editEvent(me, 'e1', { title: 'Winter Shorts', description: '', startsAt: '2026-12-12T00:00:00.000Z', place: '', submissionsCloseAt: null, slots: 6, maxMinutes: 15, status: 'open' });
    expect(calls.at(-1)!.body).not.toHaveProperty('coverUrl');
  });
});
