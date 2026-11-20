/**
 * Piece 3 of the move to Cloudflare (App-Switch-Map.md): Spaces, joining and leaving, invite links, pictures,
 * notifications and the Spaces page extras, against a stand-in data service, plus the chooser other modules use.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareApi';
import * as dir from '../spacesDir/cloudflareSpacesDir';
import { setSessionToken } from './cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const signedIn = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as never as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = []; script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    calls.push({ url: path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => path.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); setSessionToken(null); });

const spaceRow = (over: Record<string, unknown> = {}) => ({ id: 's1', slug: 'club', name: 'Night Shoot Club', tagline: '', description: '', visibility: 'members', accent: 'tungsten',
  cover: null, icon: null, kind: 'group', banner_shade: 35, show_avatar: true, space_moderators: [{ profile_id: 'p9' }], space_modules: [{ module_id: 'activity', enabled: true }],
  space_members: [{ count: 4 }], ...over });
const card = { id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null, platform_role: 'member', profile_roles: [] };

describe('Spaces', () => {
  it('lists Spaces and opens one with its feed', async () => {
    script['/spaces'] = { body: [spaceRow()] };
    expect((await cf.getSpaces(visitor))[0]).toMatchObject({ slug: 'club', memberCount: 4, moderatorIds: ['p9'] });
    script['/spaces/by-slug/club'] = { body: spaceRow() };
    script['/feed'] = { body: { rows: [] } };
    const page = await cf.getSpace(signedIn, 'club');
    expect(page?.space.name).toBe('Night Shoot Club');
    expect(calls.at(-1)!.url).toBe('/feed?space=s1');
    script['/spaces/by-slug/nope'] = { body: null };
    expect(await cf.getSpace(visitor, 'nope')).toBeNull();
  });

  it('joins and leaves, passing refusals through', async () => {
    expect(await cf.joinSpace(visitor, 's1')).toEqual({ ok: false, errors: ['Join the Collective first. It is free.'] });
    script['/spaces/s1/join'] = { status: 400, body: { error: 'refused', errors: ['This Space is invite only.'] } };
    expect(await cf.joinSpace(signedIn, 's1')).toEqual({ ok: false, errors: ['This Space is invite only.'] });
    script['/spaces/s1/leave'] = { body: spaceRow() };
    const left = await cf.leaveSpace(signedIn, 's1');
    expect(left.ok && left.value.slug).toBe('club');
    script['/spaces/s1/members'] = { body: null };
    expect(await cf.getSpaceMembers(signedIn, 's1')).toBeNull();
  });

  it('invite links: made, previewed, accepted and turned off', async () => {
    const invite = { id: 'i1', space_id: 's1', token_hint: 'abcd', created_at: 'c', expires_at: '2999-01-01T00:00:00Z', max_uses: 5, use_count: 0, revoked_at: null, creator: card };
    expect((await cf.createSpaceInvite(signedIn, 's1', { days: 0, maxUses: 5 })).ok).toBe(false);
    script['/spaces/s1/invites'] = { body: { invite, token: 'T'.repeat(43) } };
    const made = await cf.createSpaceInvite(signedIn, 's1', { days: 7, maxUses: 5 });
    expect(made.ok && made.value.invite.status).toBe('active');
    expect(calls.at(-1)!.body).toEqual({ days: 7, maxUses: 5 });
    script['/invites/preview'] = { body: { status: 'expired' } };
    expect(await cf.previewSpaceInvite(visitor, 'x')).toEqual({ status: 'expired' });
    script['/invites/accept'] = { body: { spaceId: 's1', slug: 'club', name: 'Night Shoot Club', alreadyMember: false } };
    expect((await cf.acceptSpaceInvite(signedIn, 'x')).ok).toBe(true);
    script['/invites/i1/revoke'] = { body: { ...invite, revoked_at: 'now' } };
    const off = await cf.revokeSpaceInvite(signedIn, 'i1');
    expect(off.ok && off.value.status).toBe('revoked');
  });

  it('About and the banner picture move for Spaces; events and projects wait for their piece', async () => {
    script['/spaces/s1/about'] = { body: { description: 'We shoot at night.' } };
    expect(await cf.setPageAbout(signedIn, { kind: 'space', id: 's1' }, 'We shoot at night.')).toEqual({ ok: true, value: 'We shoot at night.' });
    expect((await cf.setPageAbout(signedIn, { kind: 'event', id: 'e1' }, 'Doors at 7.')).ok).toBe(false);
    script['/members/p1/show-avatar'] = { body: { show_avatar: false } };
    expect(await cf.setMemberShowAvatar(signedIn, 'p1', false)).toEqual({ ok: true, value: false });
  });

  it('notifications: list, unread count and marking read', async () => {
    script['/notifications/unread'] = { body: { count: 3 } };
    expect(await cf.getUnreadNotificationCount(signedIn)).toBe(3);
    script['/notifications/read'] = { body: { count: 2 } };
    expect(await cf.markNotificationsRead(signedIn, ['1', '2'])).toEqual({ ok: true, value: 2 });
    script['/notifications'] = { body: [{ id: 7, kind: 'reply', created_at: 'c', read_at: null, reaction: null, detail: null, comment_id: 'c1', link: null,
      actor: card, post: { id: 'post1', body: 'Hello there', space: { name: 'Night Shoot Club' } }, comment: { body: 'Nice cut' }, space: null }] };
    const [n] = await cf.getNotifications(signedIn);
    expect(n).toMatchObject({ id: '7', kind: 'reply', read: false, commentId: 'c1', post: { id: 'post1', excerpt: 'Nice cut', spaceName: 'Night Shoot Club' } });
    expect(n!.actor?.handle).toBe('benito');
  });
});

describe('the Spaces page extras', () => {
  it('maps the directory, topics, requests and personal invites', async () => {
    script['/spaces/directory'] = { body: [{ id: 's1', topics: ['Gear'], featuredRank: 1, activeScore: 2, hasNew: true, faces: [card] }] };
    expect((await dir.getSpaceDirectory(visitor))[0]!.faces[0]!.handle).toBe('benito');
    script['/spaces/s1/topics'] = { body: ['Gear'] };
    expect(await dir.saveSpaceTopics(signedIn, 's1', ['Gear'])).toEqual({ ok: true, value: ['Gear'] });
    script['/space-requests'] = { body: [{ id: 'r1', name: 'Sound', tagline: 't', description: 'd', visibility: 'members', topics: [], reason: '', status: 'pending', note: '', created_at: 'c', requester: card, space: null }] };
    expect((await dir.getMySpaceRequests(signedIn))[0]!.requestedBy?.handle).toBe('benito');
    expect(calls.at(-1)!.url).toBe('/space-requests');
    await dir.listSpaceRequests(signedIn);
    expect(calls.at(-1)!.url).toBe('/space-requests?all=1');
    script['/space-invites/i9/respond'] = { body: { status: 'accepted', slug: 'club' } };
    expect(await dir.respondSpaceInvite(signedIn, 'i9', true)).toEqual({ ok: true, value: { status: 'accepted', slug: 'club' } });
  });
});

describe('chooseBackend', () => {
  it('uses the twin on Cloudflare and refuses plainly where a twin is missing', async () => {
    vi.stubEnv('VITE_BACKEND', 'cloudflare');
    vi.resetModules();
    const { chooseBackend, NotOnCloudflareYet } = await import('./chooseBackend');
    const mock = { a: async () => 'mock', b: async () => 'mock', c: 5 };
    const api = chooseBackend(mock, { a: async () => 'live', b: async () => 'live', c: 6 }, { a: async () => 'cf' });
    expect(await api.a()).toBe('cf');
    await expect(api.b()).rejects.toBeInstanceOf(NotOnCloudflareYet);
    expect(api.c).toBe(5);
  });
});
