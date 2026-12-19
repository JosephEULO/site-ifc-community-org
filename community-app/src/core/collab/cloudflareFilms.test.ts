/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md), films part: Rough Cuts, the Screening room, challenge entries,
 * feedback, votes, awards and Rough Cuts Insight, against a stand-in data service. They send what the data service needs
 * and shape its answers the same way supabaseCollab.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareFilms';
import { setSessionToken } from '../api/cloudflareClient';
import type { NewFilm, NewInsightFilm } from './types';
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
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}` === k || `${method} ${path}`.startsWith(k + '?'));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const filmRow = {
  id: 'f1', kind: 'rough_cut', title: 'Night Bus', logline: 'A driver and a stranger share the last route.', video_url: 'https://youtu.be/dQw4w9WgXcQ',
  runtime_minutes: 12, credits: 'Dir. Ana', feedback_wanted: 'Pacing', audience: 'members', challenge_id: null, status: 'listed', review_note: null,
  created_at: '2026-11-20T10:00:00.000Z', listed_at: '2026-11-20T10:00:00.000Z', insight: false,
  owner: { id: 'p2', handle: 'anareyes', display_name: 'Ana Reyes', avatar: null }, awards: [{ id: 'a1', title: 'Best Short' }], votes: 3, mine: true,
};
const newFilm: NewFilm = { kind: 'rough_cut', title: 'Night Bus', logline: 'A driver and a stranger share the last route.', videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
  runtimeMinutes: 12, credits: '', feedbackWanted: '', audience: 'members', challengeId: null, consentRights: true, consentPeople: true };
const noteRow = { id: 'n1', version_id: 'v1', config_id: 'c1', category_key: 'story', sentiment: 'concern', rating: 3, question_id: 'q1', body: 'Slow start.', at_seconds: 60,
  created_at: 'a', updated_at: 'b', hidden_at: null, viewer: { id: 'p3', handle: 'benito', display_name: 'Ben Ito', avatar: null } };

describe('Rough Cuts and the Screening room', () => {
  it('lists, opens and finds challenge entries, shaped like the Supabase rows', async () => {
    script['GET /films'] = { body: [filmRow, { ...filmRow, id: 'f2', owner: null, votes: 0, mine: false, awards: [], insight: true }] };
    const list = await cf.listFilms(me, 'rough_cut');
    expect(calls[0]!.url).toBe('/films?kind=rough_cut');
    expect(list[0]).toEqual({
      id: 'f1', kind: 'rough_cut', owner: expect.objectContaining({ id: 'p2', handle: 'anareyes', displayName: 'Ana Reyes' }), title: 'Night Bus',
      logline: filmRow.logline, videoUrl: filmRow.video_url, runtimeMinutes: 12, credits: 'Dir. Ana', feedbackWanted: 'Pacing', audience: 'members', challengeId: null,
      status: 'listed', reviewNote: null, createdAt: filmRow.created_at, listedAt: filmRow.listed_at, votes: 3, votedByMe: true, awards: [{ id: 'a1', title: 'Best Short' }],
      synopsis: '',
    });
    expect(list[0]!.insight).toBeUndefined();
    expect(list[1]!.owner.displayName).toBe('Deleted member');
    expect(list[1]!.insight).toBe(true);
    script['GET /films/f1'] = { body: { ...filmRow, synopsis: 'Ana drives the last bus.\nA stranger gets on.' } };
    expect((await cf.getFilm(me, 'f1'))!.title).toBe('Night Bus');
    expect((await cf.getFilm(me, 'f1'))!.synopsis).toBe('Ana drives the last bus.\nA stranger gets on.');
    script['GET /films/f9'] = { body: null };
    expect(await cf.getFilm(me, 'f9')).toBeNull();
    script['GET /challenge-films/ch1'] = { body: [filmRow] };
    expect((await cf.challengeEntries(me, 'ch1')).map((f) => f.id)).toEqual(['f1']);
    script['GET /films'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.listFilms(visitor, 'screening')).toEqual([]);
  });

  it('checks a new film before sending it, then passes the data service’s words through', async () => {
    const bad = await cf.submitFilm(me, { ...newFilm, videoUrl: 'https://example.com/a.mp4' });
    expect(bad.ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /films'] = refusal('Sharing Rough Cuts starts at Collective+ Creator.');
    expect(await cf.submitFilm(me, newFilm)).toEqual({ ok: false, errors: ['Sharing Rough Cuts starts at Collective+ Creator.'] });
    expect(calls.at(-1)!.body).toEqual(newFilm);
    script['POST /films'] = { body: 'f3' };
    expect(await cf.submitFilm(me, newFilm)).toEqual({ ok: true, value: 'f3' });
  });

  it('reviews, withdraws and edits', async () => {
    script['POST /films/f1/review'] = { body: true };
    expect(await cf.reviewFilm(me, 'f1', 'declined', 'No audio')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ decision: 'declined', note: 'No audio' });
    script['POST /films/f1/withdraw'] = refusal("That film isn't yours to take down.");
    expect(await cf.withdrawFilm(me, 'f1')).toEqual({ ok: false, errors: ["That film isn't yours to take down."] });
    script['POST /films/f1/edit'] = { body: true };
    const edit = { title: 'Night Bus', logline: filmRow.logline, runtimeMinutes: null, credits: '', feedbackWanted: '', genre: 'Drama' };
    expect(await cf.updateFilm(me, 'f1', edit)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual(edit);
  });

  it('reads and writes feedback, votes and awards', async () => {
    script['GET /films/f1/feedback'] = { body: [
      { id: 'fb1', body: 'Drags.', at_seconds: 95, created_at: 'a', hidden_at: null, author: { id: 'p3', handle: 'benito', display_name: 'Ben Ito', avatar: null } },
      { id: 'fb2', body: 'Hidden.', at_seconds: null, created_at: 'b', hidden_at: 'c', author: null },
    ] };
    const fb = await cf.listFeedback(me, 'f1');
    expect(fb.map((f) => [f.id, f.author.handle, f.atSeconds, f.hidden])).toEqual([['fb1', 'benito', 95, false], ['fb2', '', null, true]]);
    script['POST /films/f1/feedback'] = { body: 'fb3' };
    expect(await cf.addFeedback(me, 'f1', 'Nice', 12)).toEqual({ ok: true, value: 'fb3' });
    expect(calls.at(-1)!.body).toEqual({ body: 'Nice', atSeconds: 12 });
    script['POST /film-feedback/fb1/hide'] = { body: true };
    expect(await cf.hideFeedback(me, 'fb1', true)).toEqual({ ok: true, value: true });
    script['POST /films/f1/vote'] = { body: 4 };
    expect(await cf.voteForFilm(me, 'f1', true)).toEqual({ ok: true, value: 4 });
    expect(calls.at(-1)!.body).toEqual({ voted: true });
    script['POST /films/f1/awards'] = refusal('Only the Super Admin gives awards.');
    expect(await cf.giveAward(me, 'f1', 'Best')).toEqual({ ok: false, errors: ['Only the Super Admin gives awards.'] });
    script['POST /film-awards/a1/remove'] = { body: true };
    expect(await cf.removeAward(me, 'a1')).toEqual({ ok: true, value: true });
  });
});

describe('Rough Cuts Insight', () => {
  const insightRow = {
    id: 'f1', owner_id: 'p1', status: 'listed', insight: true, genre: 'Drama', film_format: 'Short', stage: 'Rough cut', director: 'Ana', statement: 'Grief.',
    feedback_opens_at: null, feedback_closes_at: null, open: false,
    versions: [{ id: 'v1', label: 'V1', video_url: 'https://vimeo.com/76979871', runtime_seconds: 1200, is_current: true, created_at: 'a' }],
    configs: [
      { id: 'c1', revision: 1, categories: [{ key: 'story', label: 'Story', custom: false, rating: true, timecode: true }], questions: [], created_at: 'a' },
      { id: 'c2', revision: 2, categories: [{ key: 'pacing', label: 'Pacing', custom: false, rating: false, timecode: true }], questions: [], created_at: 'b' },
    ],
  };

  it('reads an Insight film, its notes and its view counts', async () => {
    script['GET /films/f1/insight'] = { body: insightRow };
    const info = await cf.getInsightFilm(me, 'f1');
    expect(info).toMatchObject({ filmId: 'f1', format: 'Short', stage: 'Rough cut', open: false, isOwner: true, config: { id: 'c2', revision: 2 } });
    expect(info!.versions).toEqual([{ id: 'v1', label: 'V1', videoUrl: 'https://vimeo.com/76979871', runtimeSeconds: 1200, current: true, createdAt: 'a' }]);
    expect(info!.configs.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect((await cf.getInsightFilm(visitor, 'f1'))!.isOwner).toBe(false);
    script['GET /films/f1/insight'] = { body: { ...insightRow, insight: false } };
    expect(await cf.getInsightFilm(me, 'f1')).toBeNull();
    script['GET /films/f1/insight'] = { body: { ...insightRow, configs: [] } };
    expect(await cf.getInsightFilm(me, 'f1')).toBeNull();
    script['GET /films/f1/insight'] = { body: null };
    expect(await cf.getInsightFilm(me, 'f1')).toBeNull();

    script['GET /films/f1/insight/notes'] = { body: [noteRow, { ...noteRow, id: 'n2', viewer: null, hidden_at: 'x' }] };
    const notes = await cf.listInsightNotes(me, 'f1');
    expect(notes[0]).toEqual({ id: 'n1', versionId: 'v1', configId: 'c1', viewer: expect.objectContaining({ handle: 'benito' }), categoryKey: 'story', sentiment: 'concern',
      rating: 3, questionId: 'q1', body: 'Slow start.', atSeconds: 60, createdAt: 'a', updatedAt: 'b', hidden: false });
    expect([notes[1]!.viewer.displayName, notes[1]!.hidden]).toEqual(['Deleted member', true]);

    script['GET /films/f1/insight/views'] = { body: { v1: 2 } };
    expect(await cf.insightViewCounts(me, 'f1')).toEqual({ v1: 2 });
    script['GET /films/f1/insight/views'] = refusal('Only the filmmaker sees who opened their film.');
    expect(await cf.insightViewCounts(me, 'f1')).toBeNull();
  });

  it('marks a version viewed without ever refusing, even offline', async () => {
    script['POST /films/f1/insight/viewed'] = refusal("That version isn't part of this film.");
    await expect(cf.markInsightViewed(me, 'f1', 'v9')).resolves.toBeUndefined();
    expect(calls.at(-1)!.body).toEqual({ version: 'v9' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(cf.markInsightViewed(me, 'f1', 'v1')).resolves.toBeUndefined();
  });

  it('shares, saves and deletes notes, changes questions, adds versions and moderates', async () => {
    const input: NewInsightFilm = { title: 'Paper Moon', logline: 'Two sisters rebuild a cinema.', videoUrl: 'https://vimeo.com/76979871', runtimeMinutes: 20, credits: '',
      audience: 'members', consentRights: true, consentPeople: true, genre: '', format: '', stage: '', director: '', statement: '', versionLabel: 'V1', opensAt: null, closesAt: null,
      categories: [{ key: 'story', rating: true }], questions: [] };
    expect((await cf.submitInsightFilm(me, { ...input, categories: [] })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /insight-films'] = { body: 'f5' };
    expect(await cf.submitInsightFilm(me, input)).toEqual({ ok: true, value: 'f5' });
    expect(calls.at(-1)!.body).toEqual(input);

    const note = { categoryKey: 'story', sentiment: 'mixed' as const, rating: null, questionId: null, body: 'Okay.', atSeconds: null };
    script['POST /films/f1/insight/notes'] = refusal('Filmmakers read the notes; viewers write them.');
    expect(await cf.saveInsightNote(me, 'f1', note)).toEqual({ ok: false, errors: ['Filmmakers read the notes; viewers write them.'] });
    expect(calls.at(-1)!.body).toEqual(note);
    script['POST /insight-notes/n1/delete'] = { body: true };
    expect(await cf.deleteInsightNote(me, 'n1')).toEqual({ ok: true, value: true });

    expect((await cf.setInsightConfig(me, 'f1', [], [])).ok).toBe(false);
    script['POST /films/f1/insight/config'] = { body: 2 };
    expect(await cf.setInsightConfig(me, 'f1', [{ key: 'pacing', rating: false }], [])).toEqual({ ok: true, value: 2 });
    expect(calls.at(-1)!.body).toEqual({ categories: [{ key: 'pacing', rating: false }], questions: [] });
    script['POST /films/f1/versions'] = { body: 'v2' };
    expect(await cf.addFilmVersion(me, 'f1', 'V2', 'https://youtu.be/dQw4w9WgXcQ', 18)).toEqual({ ok: true, value: 'v2' });
    expect(calls.at(-1)!.body).toEqual({ label: 'V2', url: 'https://youtu.be/dQw4w9WgXcQ', minutes: 18 });

    script['POST /films/f1/insight/moderate'] = { body: [noteRow] };
    const mod = await cf.moderateInsightNotes(me, 'f1');
    expect(mod.ok && mod.value.map((n) => [n.id, n.viewer.handle])).toEqual([['n1', 'benito']]);
    script['POST /films/f1/insight/moderate'] = refusal('Only community moderators review notes.');
    expect(await cf.moderateInsightNotes(me, 'f1')).toEqual({ ok: false, errors: ['Only community moderators review notes.'] });
    script['POST /insight-notes/n1/hide'] = { body: true };
    expect(await cf.hideInsightNote(me, 'n1', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ hidden: true });
  });
});
