/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md): search, tags, saved posts, Actors & Crew, polls and questions,
 * the resource library, discussions and Discovery, against a stand-in data service. They send what the data service
 * needs and shape its answers the same way supabaseCommunity.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareCommunity';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';
import { EMPTY_LISTING } from './types';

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
const card = { id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null };

describe('search, tags and saved posts', () => {
  it('searches and maps member hits to cards; a failure answers with the query alone', async () => {
    script['GET /search'] = { body: { query: 'night', posts: [{ id: 'x1', kind: 'post', title: null, body: 'Night shoot', spaceId: null, authorId: 'p2', createdAt: '2026-11-20T10:00:00.000Z' }],
      members: [{ id: 'p2', handle: 'benito', displayName: 'Ben Ito', avatar: null }], tags: [{ tag: 'night', uses: 2 }] } };
    const r = await cf.search(me, 'night shoot');
    expect(calls[0]!.url).toBe('/search?q=night%20shoot');
    expect(r.members![0]).toMatchObject({ id: 'p2', handle: 'benito', displayName: 'Ben Ito' });
    expect(r.posts![0]!.body).toBe('Night shoot');
    script['GET /search'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.search(me, ' night ')).toEqual({ query: 'night' });
  });

  it('lists popular tags, saved ids and saved posts', async () => {
    script['GET /tags/popular'] = { body: [{ tag: 'gear', uses: '3' }] };
    expect(await cf.popularTags(me, 5)).toEqual([{ tag: 'gear', uses: 3 }]);
    expect(calls.at(-1)!.url).toBe('/tags/popular?max=5');
    expect(await cf.savedPostIds(visitor)).toEqual([]);
    script['GET /saved-posts'] = { body: ['x2', 'x1'] };
    expect(await cf.savedPostIds(me)).toEqual(['x2', 'x1']);
    const row = { id: 'x2', author_id: 'p2', space_id: null, visibility: 'members', body: 'Hi', media: null, pinned: false, hidden_at: null, edited_at: null,
      created_at: '2026-11-20T10:00:00.000Z', author: { ...card, platform_role: 'member', profile_roles: [] }, space: null, comments: [], reactions: [], mentions: [], everyone_mentions: [] };
    script['GET /saved-posts/posts'] = { body: { rows: [row, { ...row, id: 'x3', author: null }] } };
    const posts = await cf.listSavedPosts(me);
    expect(posts.map((p) => p.id)).toEqual(['x2']);
  });

  it('saves and unsaves, passing refusals through', async () => {
    expect(await cf.setSaved(visitor, 'x1', true)).toEqual({ ok: false, errors: ['Sign in to save posts.'] });
    expect(calls).toHaveLength(0);
    script['POST /saved-posts'] = refusal('This post isn’t available.');
    expect(await cf.setSaved(me, 'x1', true)).toEqual({ ok: false, errors: ['This post isn’t available.'] });
    expect(calls.at(-1)!.body).toEqual({ post: 'x1', saved: true });
    script['POST /saved-posts'] = { body: false };
    expect(await cf.setSaved(me, 'x1', false)).toEqual({ ok: true, value: false });
  });
});

describe('Actors & Crew', () => {
  const listingRow = { profile_id: 'p1', listed: true, headline: 'Gaffer', availability: 'open', available_from: null, travel: 'local', skills: ['lighting'], reel_url: null,
    playing_age_min: null, playing_age_max: null, union_status: null, experience: 'some', gear: [], day_rate: '', updated_at: '2026-11-20T10:00:00.000Z' };

  it('reads access and your listing', async () => {
    script['GET /talent/access'] = { body: { canList: true, canSearch: false } };
    expect(await cf.getTalentAccess(me)).toEqual({ canList: true, canSearch: false, listTier: 'talent', searchTier: 'filmmaker' });
    script['GET /talent/access'] = { status: 500, body: {} };
    expect(await cf.getTalentAccess(me)).toMatchObject({ canList: false, canSearch: false });
    expect(await cf.getMyListing(visitor)).toBeNull();
    script['GET /talent/listing'] = { body: listingRow };
    expect(await cf.getMyListing(me)).toMatchObject({ headline: 'Gaffer', skills: ['lighting'], experience: 'some', updatedAt: '2026-11-20T10:00:00.000Z' });
    script['GET /talent/listing'] = { body: null };
    expect(await cf.getMyListing(me)).toBeNull();
  });

  it('saves and removes your listing, checking it first', async () => {
    expect(await cf.saveMyListing(me, { ...EMPTY_LISTING, headline: 'x'.repeat(121) })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
    script['POST /talent/listing'] = refusal('An Actors & Crew listing needs Collective+ Talent or above.');
    expect(await cf.saveMyListing(me, { ...EMPTY_LISTING, headline: ' Gaffer ', availableFrom: '2027-01-01' })).toEqual({ ok: false, errors: ['An Actors & Crew listing needs Collective+ Talent or above.'] });
    expect(calls.at(-1)!.body).toMatchObject({ headline: 'Gaffer', available_from: null, reel_url: null, day_rate: '' });
    script['POST /talent/listing'] = { body: listingRow };
    expect(await cf.saveMyListing(me, EMPTY_LISTING)).toMatchObject({ ok: true, value: { headline: 'Gaffer' } });
    expect(await cf.removeMyListing(visitor)).toEqual({ ok: false, errors: ['Sign in first.'] });
    script['POST /talent/listing/remove'] = { body: true };
    expect(await cf.removeMyListing(me)).toEqual({ ok: true, value: true });
  });

  it('asks before keeping a union status only when the data service says so, and sends the answer only then', async () => {
    expect(await cf.getUnionAsk(visitor)).toEqual({ ask: false, agreed: false });
    script['GET /talent/union-ask'] = { status: 404, body: {} };
    expect(await cf.getUnionAsk(me)).toEqual({ ask: false, agreed: false });
    script['GET /talent/union-ask'] = { body: { ask: true, agreed: false } };
    expect(await cf.getUnionAsk(me)).toEqual({ ask: true, agreed: false });
    script['POST /talent/listing'] = { body: listingRow };
    await cf.saveMyListing(me, { ...EMPTY_LISTING, unionStatus: 'equity' });
    expect(calls.at(-1)!.body).not.toHaveProperty('union_agreed');
    await cf.saveMyListing(me, { ...EMPTY_LISTING, unionStatus: 'equity', unionAgreed: true });
    expect(calls.at(-1)!.body).toMatchObject({ union_status: 'equity', union_agreed: true });
  });

  it('searches and maps rows to members with listings; contacts and the inbox', async () => {
    script['POST /talent/find'] = { body: [{ ...listingRow, profile_id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null, location: 'Brooklyn', roles: [{ roleId: 'gaffer', rank: 1, displayLabel: null }] }] };
    const found = await cf.findTalent(me, 'crew', { skill: ' rig ', availableOnly: true });
    expect(calls.at(-1)!.body).toEqual({ side: 'crew', role: null, skill: 'rig', place: null, available_only: true });
    expect(found![0]!.member).toMatchObject({ id: 'p2', handle: 'benito', displayName: 'Ben Ito' });
    expect(found![0]!.listing).toMatchObject({ listed: true, headline: 'Gaffer' });
    script['POST /talent/find'] = refusal('Searching Actors & Crew needs Collective+ Creator or above.');
    expect(await cf.findTalent(me, 'crew')).toBeNull();
    script['POST /talent/contact'] = refusal('You already contacted this member today.');
    expect(await cf.contactListing(me, 'p2', { project: 'Night Falls', message: 'Paid, three days in March.' })).toEqual({ ok: false, errors: ['You already contacted this member today.'] });
    expect(calls.at(-1)!.body).toEqual({ member: 'p2', project: 'Night Falls', message: 'Paid, three days in March.' });
    script['GET /talent/contacts'] = { body: [{ id: 'c1', project: 'Night Falls', message: 'Paid.', created_at: '2026-11-20T10:00:00.000Z', read_at: null, sender: card }] };
    expect(await cf.myContacts(me)).toEqual([{ id: 'c1', from: expect.objectContaining({ handle: 'benito', displayName: 'Ben Ito' }), project: 'Night Falls', message: 'Paid.', createdAt: '2026-11-20T10:00:00.000Z', readAt: null }]);
    expect(await cf.myContacts(visitor)).toEqual([]);
  });
});

describe('polls and questions', () => {
  it('reads a post’s kind and makes and reads polls', async () => {
    script['GET /posts/x1/extra'] = { body: { kind: 'discussion', title: 'Gels', category_id: 'g1' } };
    expect(await cf.getPostExtra(me, 'x1')).toEqual({ kind: 'discussion', title: 'Gels', categoryId: 'g1' });
    expect(await cf.getPostExtra(me, 'nope')).toEqual({ kind: 'post', title: null, categoryId: null });
    expect((await cf.createPoll(me, 'x1', ['only one'], null)).ok).toBe(false);
    script['POST /posts/x1/poll'] = { body: null };
    expect(await cf.createPoll(me, 'x1', [' a ', 'b', ' '], null)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ options: ['a', 'b'], closes_at: null });
    script['GET /posts/x1/poll'] = { body: { mine: null, closesAt: null, closed: false, showingResults: true, total: 3, options: [{ idx: 0, label: 'a', votes: 2 }, { idx: 1, label: 'b', votes: 1 }] } };
    expect(await cf.getPoll(me, 'x1')).toMatchObject({ total: 3, options: [{ votes: 2 }, { votes: 1 }] });
    script['GET /posts/x1/poll'] = { body: null };
    expect(await cf.getPoll(me, 'x1')).toBeNull();
    script['POST /posts/x1/poll/vote'] = refusal('This poll has closed.');
    expect(await cf.voteInPoll(me, 'x1', 1)).toEqual({ ok: false, errors: ['This poll has closed.'] });
    expect(calls.at(-1)!.body).toEqual({ choice: 1 });
  });

  it('asks, counts answer votes, votes and chooses the best answer', async () => {
    script['POST /posts/q1/question'] = { body: null };
    expect(await cf.askQuestion(me, 'q1')).toEqual({ ok: true, value: true });
    script['GET /posts/q1/question'] = { body: { best_answer_id: 'a1', votes: [{ comment_id: 'a1', profile_id: 'p1' }, { comment_id: 'a1', profile_id: 'p3' }, { comment_id: 'a2', profile_id: 'p3' }] } };
    expect(await cf.getQuestion(me, 'q1')).toEqual({ bestAnswerId: 'a1', votes: { a1: { count: 2, mine: true }, a2: { count: 1, mine: false } } });
    script['GET /posts/q1/question'] = { body: null };
    expect(await cf.getQuestion(me, 'q1')).toBeNull();
    expect(await cf.voteAnswer(visitor, 'q1', 'a1', true)).toEqual({ ok: false, errors: ['Sign in to vote.'] });
    script['POST /comments/a1/answer-vote'] = refusal('You can’t vote up your own answer.');
    expect(await cf.voteAnswer(me, 'q1', 'a1', true)).toEqual({ ok: false, errors: ['You can’t vote up your own answer.'] });
    expect(calls.at(-1)!.body).toEqual({ up: true });
    script['POST /posts/q1/best-answer'] = { body: null };
    expect(await cf.chooseBestAnswer(me, 'q1', null)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ answer: null });
  });
});

describe('resource library', () => {
  const row = { id: 'r1', title: 'Release', description: 'd', category_id: 'releases', min_tier: null, current_version: 2, updated_at: '2026-11-20T10:00:00.000Z',
    image: { url: 'https://img.test/a.webp', focusX: 30 }, resource_versions: [
      { version: 1, file_name: 'v1', link_url: 'https://docs.test/1', file_path: null, size_bytes: null, note: '', created_at: '2026-11-19T10:00:00.000Z' },
      { version: 2, file_name: 'v2', link_url: 'https://docs.test/2', file_path: null, size_bytes: null, note: '', created_at: '2026-11-20T10:00:00.000Z' }] };

  it('lists resources, newest version first, with their pictures', async () => {
    expect(await cf.listResources(visitor)).toBeNull();
    script['GET /resources'] = { body: [row, { ...row, id: 'r2', image: null, resource_versions: [] }] };
    const list = (await cf.listResources(me))!;
    expect(list[0]).toMatchObject({ id: 'r1', categoryId: 'releases', currentVersion: 2, canOpen: true, image: { src: 'https://img.test/a.webp', focusX: 30, focusY: 50, zoom: 1 } });
    expect(list[0]!.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(list[1]).toMatchObject({ canOpen: false, image: null, versions: [] });
  });

  it('adds, edits, changes pictures, adds versions and removes, passing refusals through', async () => {
    const input = { title: ' Release ', description: '', categoryId: 'releases', minTier: null, linkUrl: 'ftp://x', fileName: '', note: '' };
    expect(await cf.addResource(me, input)).toEqual({ ok: false, errors: ['Add a link that starts with https://.'] });
    script['POST /resources'] = { body: { ...row, current_version: 1 } };
    const added = await cf.addResource(me, { ...input, linkUrl: 'https://docs.test/1' });
    expect(calls.at(-1)!.body).toEqual({ title: 'Release', description: '', category_id: 'releases', min_tier: null, link_url: 'https://docs.test/1', file_name: 'Release', note: '' });
    expect(added).toMatchObject({ ok: true, value: { id: 'r1', currentVersion: 1, versions: [], canOpen: true } });
    expect((await cf.updateResource(me, 'r1', { title: 'ab', description: '', categoryId: 'releases', minTier: null })).ok).toBe(false);
    script['POST /resources/r1/edit'] = refusal('Only the community team can edit resources.');
    expect(await cf.updateResource(me, 'r1', { title: 'Release form', description: '', categoryId: 'releases', minTier: 'talent' })).toEqual({ ok: false, errors: ['Only the community team can edit resources.'] });
    expect(calls.at(-1)!.body).toEqual({ title: 'Release form', description: '', category_id: 'releases', min_tier: 'talent' });
    script['POST /resources/r1/image'] = { body: true };
    expect(await cf.setResourceImage(me, 'r1', null)).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ image: null });
    script['POST /resources/r1/versions'] = { body: true };
    expect(await cf.addResourceVersion(me, 'r1', { linkUrl: ' https://docs.test/3 ', fileName: 'v3', note: ' tidy ' })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ link_url: 'https://docs.test/3', file_name: 'v3', note: 'tidy' });
    script['POST /resources/r1/remove'] = refusal("This resource isn't available.");
    expect(await cf.removeResource(me, 'r1')).toEqual({ ok: false, errors: ["This resource isn't available."] });
  });

  it('opens a link resource as is', async () => {
    const v = { version: 1, fileName: 'v1', linkUrl: 'https://docs.test/1', filePath: null, sizeBytes: null, note: '', createdAt: '' };
    expect(await cf.resourceDownload(me, 'r1', v)).toBe('https://docs.test/1');
    expect(await cf.resourceDownload(me, 'r1', { ...v, linkUrl: null })).toBeNull();
  });
});

describe('discussions and Discovery', () => {
  it('lists and adds categories, lists threads and marks a discussion', async () => {
    script['GET /spaces/s1/discussion-categories'] = { body: [{ id: 'g1', space_id: 's1', name: 'Gear', description: '' }] };
    expect(await cf.listDiscussionCategories('s1')).toEqual([{ id: 'g1', spaceId: 's1', name: 'Gear', description: '' }]);
    script['POST /spaces/s1/discussion-categories'] = refusal('There’s already a category with that name.');
    expect(await cf.addDiscussionCategory(me, 's1', ' Gear ')).toEqual({ ok: false, errors: ['There’s already a category with that name.'] });
    expect(calls.at(-1)!.body).toEqual({ name: 'Gear', description: '' });
    script['GET /spaces/s1/discussions'] = { body: [{ post_id: 'x1', title: 'Gels', category_id: 'g1', author_id: 'p2', created_at: 'a', replies: '4', last_activity: 'b', pinned: true }] };
    expect(await cf.listDiscussions(me, 's1', 'g1')).toEqual([{ postId: 'x1', title: 'Gels', categoryId: 'g1', authorId: 'p2', createdAt: 'a', replies: 4, lastActivity: 'b', pinned: true }]);
    expect(calls.at(-1)!.url).toBe('/spaces/s1/discussions?category=g1');
    script['GET /spaces/s1/discussions'] = { status: 500, body: {} };
    expect(await cf.listDiscussions(me, 's1')).toBeNull();
    script['POST /posts/x1/discussion'] = { body: true };
    expect(await cf.markDiscussion(me, 'x1', { title: ' Gels ', body: 'b', categoryId: null })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ title: 'Gels', category_id: null });
  });

  it('reads and saves Discovery, and finds members near you with their roles', async () => {
    script['GET /discovery'] = { body: [{ id: 'near', title: 'Near', hidden: null }] };
    expect(await cf.getDiscoverySettings()).toEqual([{ id: 'near', title: 'Near', hidden: false }]);
    const sections = [{ id: 'near' as const, title: 'Near', hidden: false }];
    script['POST /discovery'] = { body: null };
    expect(await cf.saveDiscoverySettings(me, sections)).toEqual({ ok: true, value: sections });
    script['POST /discovery'] = refusal('Only the Super Admin can change Discovery.');
    expect(await cf.saveDiscoverySettings(me, sections)).toEqual({ ok: false, errors: ['Only the Super Admin can change Discovery.'] });
    script['GET /discovery/near'] = { body: [{ ...card, location: 'Brooklyn', roles: [{ role_id: 'dp', rank: 2, display_label: 'DoP' }, { role_id: 'gaffer', rank: 1, display_label: null }] }] };
    const near = await cf.membersNear(me, 'dp');
    expect(calls.at(-1)!.url).toBe('/discovery/near?role=dp');
    expect(near).toEqual([expect.objectContaining({ id: 'p2', handle: 'benito', location: 'Brooklyn', roles: [{ roleId: 'gaffer', rank: 1 }, { roleId: 'dp', rank: 2, displayLabel: 'DoP' }] })]);
    expect(cf.resetDemoCommunity()).toBeUndefined();
  });
});
