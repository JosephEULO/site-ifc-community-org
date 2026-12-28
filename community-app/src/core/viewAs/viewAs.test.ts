/**
 * View as a member level (Joey, Nov 28): the data client says so on every call, the data service's refusal reaches the
 * screen in its own words, and the site's role and tier checks answer as a plain member, for the Super Admin who picked it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, sessionToken, setSessionToken } from '../api/cloudflareClient';
import { functionCall } from '../live/cloudflareLive';
import { accessFor } from '../membership/moduleAccess';
import { tierFor } from '../membership/tiers';
import { canAccessAdmin, canManageSpace, canMentionEveryone, canModerate, canModerateInSpace, isRealSuperAdmin, isSuperAdmin } from '../permissions';
import type { Space, Viewer } from '../types';
import { activeViewAs, asViewedBy, stopViewAs, useViewAsStore, viewAsTierFor } from '.';

const admin = { member: { id: 'm-joseph', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const other = { member: { id: 'm-sam', platformRole: 'moderator' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

afterEach(() => stopViewAs());

describe('the data client', () => {
  let seen: Headers[] = [];
  let answer: { status: number; body: unknown } = { status: 200, body: {} };
  beforeEach(() => {
    vi.stubEnv('VITE_DATA_URL', 'https://api.test');
    seen = [];
    answer = { status: 200, body: { ok: true } };
    setSessionToken('A'.repeat(43));
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit = {}) => {
      seen.push(new Headers(init.headers));
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

  it('sends no X-View-As header while not viewing', async () => {
    await call('/viewer');
    await functionCall('/live/pass', {});
    expect(seen).toHaveLength(2);
    for (const h of seen) {
      expect(h.has('X-View-As')).toBe(false);
      expect(h.get('Authorization')).toBe(`Bearer ${'A'.repeat(43)}`);
    }
  });

  it('sends X-View-As with the chosen level on every call while viewing, alongside the sign-in', async () => {
    useViewAsStore.getState().start('m-joseph', 'talent');
    await call('/viewer');
    await call('/posts', { body: { text: 'hi' } });
    await functionCall('/live/pass', {});
    expect(seen.map((h) => h.get('X-View-As'))).toEqual(['talent', 'talent', 'talent']);
    expect(seen.every((h) => h.get('Authorization') === `Bearer ${'A'.repeat(43)}`)).toBe(true);
    stopViewAs();
    await call('/viewer');
    expect(seen[3]?.has('X-View-As')).toBe(false);
  });

  it('passes the data service’s refusal while viewing through in its own words', async () => {
    useViewAsStore.getState().start('m-joseph', 'studio');
    answer = { status: 403, body: { error: 'viewing_as', errors: ["You're viewing the site as a member. Exit View as to make changes."] } };
    const r = await call('/posts', { body: { text: 'hi' } });
    expect(r).toEqual({ ok: false, error: { status: 403, error: 'viewing_as', errors: ["You're viewing the site as a member. Exit View as to make changes."] } });
  });
});

describe('role and tier checks while viewing', () => {
  it('a Super Admin viewing as a level is a plain member of that tier; their real role stays known', () => {
    expect(isSuperAdmin(admin)).toBe(true);
    useViewAsStore.getState().start('m-joseph', 'talent');
    expect(activeViewAs()).toBe('talent');
    expect(isSuperAdmin(admin)).toBe(false);
    expect(canAccessAdmin(admin)).toBe(false);
    expect(canModerate(admin)).toBe(false);
    expect(canMentionEveryone(admin.member)).toBe(false);
    expect(isRealSuperAdmin(admin)).toBe(true);
    expect(tierFor('m-joseph').id).toBe('talent');
    expect(asViewedBy(admin).member?.platformRole).toBe('member');
  });

  it('tier rules follow the chosen level instead of the Super Admin’s pass', () => {
    const studioOnly = { kind: 'min', tier: 'studio', below: 'locked' } as const;
    const talentUp = { kind: 'min', tier: 'talent', below: 'view' } as const;
    expect(accessFor(studioOnly, 'm-joseph', true)).toBe('full');
    useViewAsStore.getState().start('m-joseph', 'storyteller');
    expect(accessFor(studioOnly, 'm-joseph', true)).toBe('locked');
    expect(accessFor(talentUp, 'm-joseph', true)).toBe('view');
    useViewAsStore.getState().start('m-joseph', 'studio');
    expect(accessFor(studioOnly, 'm-joseph', true)).toBe('full');
  });

  it('Room moderation is set aside too', () => {
    const space = { id: 's1', moderatorIds: ['m-joseph'] } as unknown as Space;
    const plain = { ...admin, member: { ...admin.member!, platformRole: 'member' } } as Viewer;
    expect(canModerateInSpace(plain, space)).toBe(true);
    useViewAsStore.getState().start('m-joseph', 'filmmaker');
    expect(canModerateInSpace(plain, space)).toBe(false);
  });

  it('only the Super Admin who picked the level is affected', () => {
    useViewAsStore.getState().start('m-joseph', 'community');
    expect(viewAsTierFor('m-sam')).toBeNull();
    expect(canModerate(other)).toBe(true);
    expect(asViewedBy(other)).toBe(other);
    expect(tierFor('m-sam').id).toBe('storyteller');
  });

  it('is kept for this tab (sessionStorage) and ends on stop', () => {
    useViewAsStore.getState().start('m-joseph', 'filmmaker');
    expect(JSON.parse(window.sessionStorage.getItem('ifc-view-as-v1')!).state).toEqual({ tier: 'filmmaker', memberId: 'm-joseph' });
    stopViewAs();
    expect(activeViewAs()).toBeNull();
    expect(isSuperAdmin(admin)).toBe(true);
    expect(JSON.parse(window.sessionStorage.getItem('ifc-view-as-v1')!).state).toEqual({ tier: null, memberId: null });
  });

  it('refuses anything but Visitor and the five levels', () => {
    useViewAsStore.getState().start('m-joseph', 'platinum' as never);
    expect(activeViewAs()).toBeNull();
  });
});

// Visitor (Joey, Nov 29: "add a view as a visitor to the view as list"): the site as a signed-out person sees it.
describe('View as a Visitor', () => {
  let seen: { url: string; headers: Headers }[] = [];
  let status = 200;
  beforeEach(() => {
    vi.stubEnv('VITE_DATA_URL', 'https://api.test');
    seen = [];
    status = 200;
    setSessionToken('A'.repeat(43));
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      seen.push({ url, headers: new Headers(init.headers) });
      return new Response(JSON.stringify(status === 200 ? { ok: true } : { error: 'sign_in_needed' }), { status, headers: { 'Content-Type': 'application/json' } });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

  it('shows the Super Admin as signed out, with no member, role or Rooms; the real role stays known', () => {
    useViewAsStore.getState().start('m-joseph', 'visitor');
    expect(activeViewAs()).toBe('visitor');
    const seenAs = asViewedBy(admin);
    expect(seenAs.member).toBeNull();
    expect(seenAs.spaceIds).toEqual([]);
    expect(isSuperAdmin(seenAs)).toBe(false);
    expect(canAccessAdmin(seenAs)).toBe(false);
    expect(isRealSuperAdmin(admin)).toBe(true);
    expect(asViewedBy(other)).toBe(other);
    expect(viewAsTierFor('m-joseph')).toBe('community');
    expect(tierFor('m-joseph').id).toBe('community');
  });

  it('sends Visitor on data calls, but not on the calls that read who is really signed in', async () => {
    useViewAsStore.getState().start('m-joseph', 'visitor');
    await call('/posts');
    await call('/viewer');
    await call('/auth/sign-out', { body: {} });
    await functionCall('/live/pass', {});
    expect(seen.map((s) => [s.url, s.headers.get('X-View-As')])).toEqual([
      ['https://api.test/posts', 'visitor'], ['https://api.test/viewer', null], ['https://api.test/auth/sign-out', null], ['https://api.test/live/pass', 'visitor'],
    ]);
    for (const s of seen) expect(s.headers.get('Authorization')).toBe(`Bearer ${'A'.repeat(43)}`);
  });

  it('keeps the session when a page asks a Visitor to sign in; a real 401 still signs out', async () => {
    useViewAsStore.getState().start('m-joseph', 'visitor');
    status = 401;
    await call('/me/settings');
    await functionCall('/live/pass', {});
    expect(sessionToken()).toBe('A'.repeat(43));
    await call('/viewer');
    expect(sessionToken()).toBeNull();
  });
});

// SA-001 (owner, Dec 22, 2026): View as Moderator, Sponsor and Space Admin. Each answers as that role, never as the
// Super Admin, and only for the Super Admin who picked it.
describe('View as a role', () => {
  const space = { id: 's-1', moderatorIds: ['m-someone-else'] } as unknown as Space;

  it('Moderator: moderates like a Moderator, no Admin, free tier', () => {
    useViewAsStore.getState().start('m-joseph', 'moderator');
    expect(activeViewAs()).toBe('moderator');
    const seenAs = asViewedBy(admin);
    expect(seenAs.member?.platformRole).toBe('moderator');
    expect(canModerate(admin)).toBe(true);
    expect(canMentionEveryone(admin.member)).toBe(true);
    expect(isSuperAdmin(admin)).toBe(false);
    expect(canAccessAdmin(admin)).toBe(false);
    expect(isRealSuperAdmin(admin)).toBe(true);
    expect(viewAsTierFor('m-joseph')).toBe('community');
    expect(tierFor('m-joseph').id).toBe('community');
  });

  it('Sponsor: a plain member (the Sponsor role category carries no rights)', () => {
    useViewAsStore.getState().start('m-joseph', 'sponsor');
    const seenAs = asViewedBy(admin);
    expect(seenAs.member?.platformRole).toBe('member');
    expect(seenAs.member?.moderatesRoom).toBe(false);
    expect(canModerate(admin)).toBe(false);
    expect(canManageSpace(admin, space)).toBe(false);
    expect(canModerateInSpace(admin, space)).toBe(false);
    expect(isSuperAdmin(admin)).toBe(false);
  });

  it('Space Admin: looks after every Space, nothing community-wide', () => {
    useViewAsStore.getState().start('m-joseph', 'space_admin');
    const seenAs = asViewedBy(admin);
    expect(seenAs.member?.platformRole).toBe('member');
    expect(seenAs.member?.moderatesRoom).toBe(true);
    expect(canManageSpace(admin, space)).toBe(true);
    expect(canModerateInSpace(admin, space)).toBe(true);
    expect(canModerate(admin)).toBe(false);
    expect(canAccessAdmin(admin)).toBe(false);
    expect(isSuperAdmin(admin)).toBe(false);
  });

  it('never applies to anyone but the Super Admin who picked it', () => {
    useViewAsStore.getState().start('m-joseph', 'space_admin');
    expect(asViewedBy(other)).toBe(other);
    expect(canManageSpace(other, space)).toBe(false); // a real Moderator does not manage another's Space, as always
    expect(canModerateInSpace(other, space)).toBe(true); // but moderates in it, as always
    const member = { member: { id: 'm-maya', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
    expect(canManageSpace(member, space)).toBe(false);
  });
});
