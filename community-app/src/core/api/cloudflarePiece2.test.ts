/**
 * Piece 2 of the move to Cloudflare (App-Switch-Map.md): the feed, posts, comments, reactions, moderation, reports and
 * Lab applications against a stand-in data service. They send what the data service needs and map its PostRow-shaped
 * answers with the same toPost, toMember and toApplication Supabase used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareApi';
import { rowCount } from './mockApi';
import { setSessionToken } from './cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const viewer: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const admin = { member: { id: 'a1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as never;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    calls.push({ url: path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => path.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const card = { id: 'p1', handle: 'anareyes', display_name: 'Ana Reyes', avatar: null, platform_role: 'member', is_ai: false, ai_tag: false, profile_roles: [] };
const postRow = (over: Record<string, unknown> = {}) => ({
  id: 'post1', author_id: 'p1', space_id: null, visibility: 'members', body: 'Hello #nightshoot', media: null, pinned: false, hidden_at: null, edited_at: null,
  created_at: '2026-11-20T10:00:00.000Z', author: card, space: null, comments: [], reactions: [{ profile_id: 'p2', kind: 'applause' }],
  mentions: [{ profile_id: 'p2', comment_id: null, removed_at: null, profile: { handle: 'benito' } }], everyone_mentions: [], ...over,
});

describe('the feed and posts', () => {
  it('maps the feed, drops a post with no author but still counts it, and asks for one Space when given', async () => {
    script['/feed'] = { body: { rows: [postRow(), postRow({ id: 'post2', author: null })] } };
    const items = await cf.getFeed(viewer, 's1');
    expect(calls[0]!.url).toBe('/feed?space=s1');
    expect(items).toHaveLength(1);
    expect(rowCount(items)).toBe(2);
    expect(items[0]!.author.handle).toBe('anareyes');
    expect(items[0]!.post.reactedBy).toEqual({ applause: ['p2'] });
    expect(items[0]!.post.tags).toEqual([{ memberId: 'p2', handle: 'benito' }]);
  });

  it('pages older posts with the cursor', async () => {
    script['/feed/older'] = { body: { rows: [postRow()], more: false, next: { at: '2026-11-20T10:00:00.000Z', id: 'post1' } } };
    const page = await cf.getOlderPosts(viewer, undefined, { at: '2026-11-21T00:00:00.000Z', id: 'z' });
    expect(calls[0]!.url).toBe('/feed/older?at=2026-11-21T00%3A00%3A00.000Z&id=z');
    expect(page.items).toHaveLength(1);
    expect(page.more).toBe(false);
  });

  it('checks a post before sending it, and passes the data service’s refusal through', async () => {
    expect((await cf.createPost(viewer, { body: '', audience: 'members' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['/posts'] = { status: 400, body: { error: 'refused', errors: ["You can't post in that Space."] } };
    expect(await cf.createPost(viewer, { body: 'Hi', audience: 's9' })).toEqual({ ok: false, errors: ["You can't post in that Space."] });
    expect(calls[0]!.body).toEqual({ body: 'Hi', audience: 's9', media: null });
    script['/posts'] = { body: postRow({ body: 'Hi' }) };
    const ok = await cf.createPost(viewer, { body: 'Hi', audience: 'members' });
    expect(ok.ok && ok.value.body).toBe('Hi');
  });

  it('comments, reactions, edits, hiding and pinning go to their own routes', async () => {
    script['/posts/post1/comments'] = { body: { id: 'c1', author_id: 'p2', body: 'Nice', created_at: '2026-11-20T11:00:00.000Z', edited_at: null, hidden_at: null, author: card } };
    const c = await cf.addComment(viewer, 'post1', 'Nice');
    expect(c.ok && c.value.author?.handle).toBe('anareyes');
    script['/posts/post1/react'] = { body: postRow() };
    await cf.toggleReaction(viewer, 'post1', 'applause');
    expect(calls.at(-1)!.body).toEqual({ kind: 'applause' });
    script['/posts/post1/edit'] = { body: postRow({ pinned: true }) };
    const pinned = await cf.setPostPinned(viewer, 'post1', true);
    expect(pinned.ok && pinned.value.pinned).toBe(true);
    expect(calls.at(-1)!.body).toEqual({ pinned: true });
    await cf.setPostHidden(viewer, 'post1', true);
    expect(calls.at(-1)!.body).toEqual({ hidden: true });
    script['/comments/c1/edit'] = { status: 400, body: { error: 'refused', errors: ['You can only edit your own comments.'] } };
    expect(await cf.editComment(viewer, 'post1', 'c1', 'x')).toEqual({ ok: false, errors: ['You can only edit your own comments.'] });
    expect((await cf.addComment(viewer, 'post1', '   ')).ok).toBe(false);
  });
});

describe('reports, the queue and tags', () => {
  it('reports with the same checks, and reads the queue (null for non-moderators)', async () => {
    expect((await cf.reportContent(viewer, { postId: 'post1', reason: '' as never })).ok).toBe(false);
    script['/reports'] = { body: { id: 'r1' } };
    expect(await cf.reportContent(viewer, { postId: 'post1', reason: 'spam', note: ' rude ' })).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ post: 'post1', reason: 'spam', note: 'rude', comment: null });
    script['/moderation/queue'] = { body: null };
    expect(await cf.getModerationQueue(viewer)).toBeNull();
    script['/moderation/queue'] = { body: [{ reportId: 'r1', postId: 'post1', commentId: null, spaceId: null, spaceName: null, spaceSlug: null, author: card,
      body: 'spam', hasMedia: false, hidden: false, createdAt: 'x', firstReportedAt: 'y', reports: [] }] };
    expect((await cf.getModerationQueue(viewer))![0]!.author.handle).toBe('anareyes');
    script['/reports/r1/resolve'] = { body: { resolved: 2 } };
    expect(await cf.resolveReport(viewer, 'r1', 'hide')).toEqual({ ok: true, value: 2 });
    script['/mentions/suggest'] = { body: [card] };
    expect((await cf.findMentionCandidates(viewer, 'an')).map((m) => m.handle)).toEqual(['anareyes']);
  });
});

describe('Indie Film Lab and moderators', () => {
  const app = { id: 'app1', profile_id: 'p1', status: 'pending', answers: {}, reviewer_message: null, submitted_at: 's', updated_at: 'u', invited_by: null, inviter: null,
    lab_application_events: [{ id: 1, at: 's', actor_id: 'p1', action: 'submitted', note: null, from_status: null, to_status: 'pending', actor: { display_name: 'Ana Reyes' }, lab_application_notes: [] }] };

  it('applies, reads the apply state, and only the Super Admin lists applications', async () => {
    script['/lab/apply-state'] = { body: { status: 'pending', open: true } };
    expect(await cf.getApplyState({ member: { id: 'p1' }, spaceIds: [], labApplication: 'pending' } as never)).toBe('waiting');
    script['/lab/apply'] = { body: app };
    const sent = await cf.submitApplication(viewer, {} as never, 'tok');
    expect(sent.ok && sent.value.history[0]!.actorName).toBe('Ana Reyes');
    expect(calls.at(-1)!.body).toEqual({ answers: {}, invite: 'tok' });
    expect(await cf.listApplications(viewer)).toBeNull();
    script['/lab/applications'] = { body: [{ ...app, applicant: { ...card, location: '', bio: '', pronouns: null, banner: null, open_to_collaborate: false, handle_changed_at: null, created_at: 'c' } }] };
    const list = await cf.listApplications(admin, 'pending');
    expect(calls.at(-1)!.url).toBe('/lab/applications?status=pending');
    expect(list![0]!.member.handle).toBe('anareyes');
    expect((await cf.getDecisionLog(admin))![0]!.action).toBe('submitted');
    expect(cf.getEmailDelivery().connected).toBe(false);
  });

  it('reviews, reads the outbox and changes moderators through the data service', async () => {
    script['/lab/applications/app1/review'] = { body: { ...app, status: 'approved' } };
    const r = await cf.reviewApplication(admin, 'app1', 'approve', 'Welcome', 'Strong');
    expect(r.ok && r.value.status).toBe('approved');
    expect(calls.at(-1)!.body).toEqual({ decision: 'approve', note: 'Welcome', internalNote: 'Strong' });
    script['/lab/emails'] = { body: [{ id: 3, template: 'lab_approved', application_id: 'app1', data: { firstName: 'Ana' }, status: 'queued', created_at: 'c', sent_at: null, recipient: null }] };
    expect((await cf.getLabEmails(admin, 'app1'))![0]).toMatchObject({ id: '3', recipient: { displayName: 'Deleted member' } });
    script['/members/p1/moderator'] = { body: { ...card, platform_role: 'moderator' } };
    const m = await cf.setModerator(admin, 'p1', true);
    expect(m.ok && m.value.platformRole).toBe('moderator');
  });
});
