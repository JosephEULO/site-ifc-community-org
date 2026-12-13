/**
 * Piece 7 of the move to Cloudflare (App-Switch-Map.md): Challenges, against a stand-in data service. They send what the
 * data service needs and shape its answers the same way supabaseChallenges.ts shaped the rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareChallenges';
import { adminStore } from '../api/adminStore';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';
import type { ChallengeDraft, EntryDraft } from './types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const viewer = (role: string | null, extra: Record<string, unknown> = {}) =>
  ({ member: role ? { id: 'p1', platformRole: role, ...extra } : null, spaceIds: [], labApplication: 'not_applied' }) as unknown as Viewer;
const me = viewer('member');
const visitor = viewer(null);

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}` === k);
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const challengeRow = (over: Record<string, unknown> = {}) => ({
  id: 'c1', slug: 'one-light', title: 'One Light', kind: 'monthly', summary: 'A short with one light source.', brief: '', rules: '', prize: '',
  kickoff_at: '2026-11-01T00:00:00.000Z', production_starts_at: '2026-11-01T00:00:00.000Z', production_ends_at: '2026-12-01T00:00:00.000Z',
  deadline_at: '2026-12-02T00:00:00.000Z', screening_at: null, kickoff_location: 'Online', screening_location: 'Online', kickoff_event_id: 'e1',
  screening_event_id: null, published: true, results_published: false, is_demo: false, entry_count: 3, my_entry: true, ...over,
});
const entryRow = (over: Record<string, unknown> = {}) => ({
  id: 'ce1', title: 'Porch Light', logline: 'Two sisters wait up.', credits: 'Rosa', film_url: 'https://vimeo.com/1', script_name: '', script_path: '',
  award: 'Winner', placement: 1, hidden: false, hidden_reason: '', created_at: '2026-11-10T00:00:00.000Z', updated_at: '2026-11-10T00:00:00.000Z', mine: false,
  entrant_id: 'p2', entrant_handle: 'rosa', entrant_name: 'Rosa Delgado', entrant_avatar: null, vote_count: 4, my_vote: true, members_choice: true, ...over,
});
const draft: ChallengeDraft = { title: 'One Light', kind: 'monthly', summary: 'A short with one light source.', brief: '', rules: '', prize: '',
  kickoffAt: '2026-11-01T00:00', productionStartsAt: '', productionEndsAt: '2026-12-01T00:00', deadlineAt: '', screeningAt: null,
  kickoffLocation: 'Online', screeningLocation: 'Online', published: true };
const entryDraft = (over: Partial<EntryDraft> = {}): EntryDraft => ({ title: 'Porch Light', logline: '', credits: '', filmUrl: 'https://vimeo.com/1', scriptFile: null, rightsConfirmed: true, ...over });

describe('access', () => {
  it('comes from the Challenges switch and the role, without a call', async () => {
    adminStore.replaceModules({ challenges: true });
    expect(await cf.challengesAccess(me)).toEqual({ on: true, visible: true, canEnter: true, staff: false, superAdmin: false });
    expect(await cf.challengesAccess(viewer('moderator'))).toMatchObject({ staff: true });
    expect(await cf.challengesAccess(viewer('member', { isAi: true }))).toMatchObject({ canEnter: false });
    expect(await cf.challengesAccess(visitor)).toMatchObject({ visible: true, canEnter: false });
    adminStore.replaceModules({ challenges: false });
    expect(await cf.challengesAccess(viewer('moderator'))).toEqual({ on: false, visible: false, canEnter: false, staff: false, superAdmin: false });
    expect(await cf.challengesAccess(viewer('super_admin'))).toEqual({ on: false, visible: true, canEnter: true, staff: true, superAdmin: true });
    expect(calls).toHaveLength(0);
  });
});

describe('reading', () => {
  it('maps challenges and finds one by its slug, and reads nothing as none', async () => {
    script['GET /challenges'] = { body: [challengeRow()] };
    const [c] = await cf.listChallenges(me);
    expect(c).toEqual({ id: 'c1', slug: 'one-light', title: 'One Light', kind: 'monthly', summary: 'A short with one light source.', brief: '', rules: '', prize: '',
      kickoffAt: '2026-11-01T00:00:00.000Z', productionStartsAt: '2026-11-01T00:00:00.000Z', productionEndsAt: '2026-12-01T00:00:00.000Z',
      deadlineAt: '2026-12-02T00:00:00.000Z', screeningAt: null, kickoffLocation: 'Online', screeningLocation: 'Online', kickoffEventId: 'e1', screeningEventId: null,
      published: true, resultsPublished: false, isDemo: false, entryCount: 3, myEntry: true, spaceId: null, interChapter: false });
    expect((await cf.getChallenge(me, 'one-light'))?.id).toBe('c1');
    expect(await cf.getChallenge(me, 'nope')).toBeNull();
    script['GET /challenges'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.listChallenges(me)).toEqual([]);
  });

  it('maps entries with the entrant card and the vote', async () => {
    script['GET /challenges/c1/entries'] = { body: [entryRow(), entryRow({ id: 'ce2', entrant_id: null, entrant_handle: null, entrant_name: null, my_vote: false, members_choice: false, vote_count: null, mine: null })] };
    const [a, b] = await cf.listChallengeEntries(visitor, 'c1');
    expect(a).toMatchObject({ id: 'ce1', filmUrl: 'https://vimeo.com/1', award: 'Winner', placement: 1, voteCount: 4, myVote: true, membersChoice: true,
      entrant: { id: 'p2', handle: 'rosa', displayName: 'Rosa Delgado', avatar: { alt: 'Rosa Delgado' } } });
    expect(b).toMatchObject({ entrant: null, voteCount: null, myVote: false, membersChoice: false, mine: null });
    script['GET /challenges/c1/entries'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.listChallengeEntries(me, 'c1')).toEqual([]);
  });
});

describe('the team', () => {
  it('creates and edits a challenge, answering with its slug', async () => {
    expect((await cf.saveChallenge(me, null, { ...draft, title: 'x' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /challenges'] = { body: 'c1' };
    script['GET /challenges'] = { body: [challengeRow()] };
    expect(await cf.saveChallenge(me, null, draft)).toEqual({ ok: true, value: 'one-light' });
    expect(calls[0]!.body).toMatchObject({ title: 'One Light', kind: 'monthly', productionStartsAt: new Date('2026-11-01T00:00').toISOString(),
      deadlineAt: new Date('2026-12-01T00:00').toISOString(), screeningAt: null, published: true });
    script['POST /challenges/c1/save'] = refusal('Only the team can create or change challenges.');
    expect(await cf.saveChallenge(me, 'c1', draft)).toEqual({ ok: false, errors: ['Only the team can create or change challenges.'] });
  });

  it('removes, awards, hides and publishes, passing refusals through', async () => {
    script['POST /challenges/c1/delete'] = { body: true };
    expect(await cf.deleteChallenge(me, 'c1')).toEqual({ ok: true, value: true });
    script['POST /challenges/entries/ce1/award'] = refusal('Pick winners after the deadline.');
    expect(await cf.setChallengeEntryAward(me, 'ce1', 'Winner', 1)).toEqual({ ok: false, errors: ['Pick winners after the deadline.'] });
    expect(calls.at(-1)!.body).toEqual({ award: 'Winner', placement: 1 });
    script['POST /challenges/entries/ce1/hidden'] = { body: true };
    expect(await cf.setChallengeEntryHidden(me, 'ce1', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ hidden: true, reason: '' });
    script['POST /challenges/c1/results'] = { body: true };
    expect(await cf.publishChallengeResults(me, 'c1', true)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ published: true });
  });
});

describe('members', () => {
  it('enters a film challenge with its link', async () => {
    script['GET /challenges'] = { body: [challengeRow()] };
    script['POST /challenges/c1/entry'] = { body: 'ce9' };
    expect(await cf.submitChallengeEntry(me, 'c1', entryDraft())).toEqual({ ok: true, value: 'ce9' });
    expect(calls.at(-1)!.body).toEqual({ title: 'Porch Light', logline: '', credits: '', filmUrl: 'https://vimeo.com/1', scriptPath: '', scriptName: '', rightsConfirmed: true });
    expect(await cf.submitChallengeEntry(me, 'nope', entryDraft())).toEqual({ ok: false, errors: ['That challenge isn’t here.'] });
  });

  it('keeps the script already entered for Script to Screen, and refuses a new file plainly', async () => {
    script['GET /challenges'] = { body: [challengeRow({ kind: 'script_to_screen' })] };
    script['GET /challenges/c1/entries'] = { body: [entryRow({ mine: true, film_url: '', script_path: 'c1/p1/a.pdf', script_name: 'My script.pdf' })] };
    script['POST /challenges/c1/entry'] = { body: 'ce1' };
    expect(await cf.submitChallengeEntry(me, 'c1', entryDraft({ title: 'New title' }))).toEqual({ ok: true, value: 'ce1' });
    expect(calls.at(-1)!.body).toMatchObject({ title: 'New title', filmUrl: '', scriptPath: 'c1/p1/a.pdf', scriptName: 'My script.pdf' });
    const pdf = new File(['%PDF'], 'new.pdf', { type: 'application/pdf' });
    const r = await cf.submitChallengeEntry(me, 'c1', entryDraft({ scriptFile: pdf }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors[0]).toMatch(/hasn’t moved to the new data service yet \(script uploads\)/);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(await cf.challengeScriptUrl(me, 'c1/p1/a.pdf')).toBeNull();
  });

  it('withdraws, votes and takes a vote back', async () => {
    script['POST /challenges/entries/ce1/withdraw'] = refusal('That entry can\'t be withdrawn now.');
    expect(await cf.withdrawChallengeEntry(me, 'ce1')).toEqual({ ok: false, errors: ['That entry can\'t be withdrawn now.'] });
    script['POST /challenges/entries/ce1/vote'] = { body: true };
    expect(await cf.castChallengeVote(me, 'ce1')).toEqual({ ok: true, value: true });
    script['POST /challenges/c1/vote/clear'] = refusal('Voting isn\'t open for this challenge.');
    expect(await cf.clearChallengeVote(me, 'c1')).toEqual({ ok: false, errors: ['Voting isn\'t open for this challenge.'] });
    script['POST /challenges/entries/ce2/vote'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.castChallengeVote(visitor, 'ce2')).toEqual({ ok: false, errors: ['Sign in first.'] });
  });
});
