/**
 * Piece 1 of the move to Cloudflare (App-Switch-Map.md): the account functions against a stand-in data service. They
 * must send the same things Supabase got, keep the session token, and map the answers to the app's types the same way.
 */
import { adminStore } from './adminStore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareApi';
import { completeHandoff, sessionToken, setSessionToken } from './cloudflareClient';
import { finishFacebookEmail } from '@/core/auth/facebookEmail';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown; auth: string | null }[] = [];
let script: Record<string, Answer> = {};

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken(null);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined, auth: headers.Authorization ?? null });
    const key = Object.keys(script).find((k) => path.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const row = { id: 'p1', handle: 'mayaokafor', display_name: 'Maya Okafor', pronouns: null, location: 'Newark, NJ', bio: 'Hi', avatar: null, banner: null,
  platform_role: 'member', open_to_collaborate: true, handle_changed_at: null, created_at: '2026-01-01T00:00:00Z', links: [], portfolio: {}, layout: {},
  skills: [], card_order: {}, profile_roles: [{ role_id: 'director', rank: 1, display_label: null }] };

describe('sign-in by emailed code', () => {
  it('sends the code, keeps the session the code returns, and sends it on every call after', async () => {
    script['/auth/email/start'] = { body: { result: 'sent' } };
    script['/auth/email/verify'] = { body: { result: 'ok', token: 'T'.repeat(43), isNew: true } };
    script['/viewer'] = { body: { profile: row, spaces: [{ space_id: 's1', kind: 'lounge' }], labStatus: null, moderatedSpaceIds: [] } };
    expect(await cf.startEmailCode(' Maya@Example.test ')).toEqual({ ok: true, value: true });
    expect(calls[0]!.body).toEqual({ email: 'maya@example.test' });
    expect(await cf.verifyEmailCode('maya@example.test', '123 456', 'Maya Okafor')).toEqual({ ok: true, value: { isNew: true } });
    expect(calls[1]!.body).toEqual({ email: 'maya@example.test', code: '123456', name: 'Maya Okafor' });
    expect(sessionToken()).toBe('T'.repeat(43));
    const viewer = await cf.getSessionViewer();
    expect(calls.at(-1)!.auth).toBe(`Bearer ${'T'.repeat(43)}`);
    expect(viewer.member?.handle).toBe('mayaokafor');
    expect(viewer.member?.roles).toEqual([{ roleId: 'director', rank: 1 }]);
    expect(viewer.spaceIds).toEqual(['s1']);
    expect(viewer.labApplication).toBe('not_applied');
  });

  it('Sign in with an address that has no account: noAccount, no session; Join sends join: true', async () => {
    script['/auth/email/verify'] = { status: 404, body: { result: 'no_account' } };
    expect(await cf.verifyEmailCode('new@b.test', '123456')).toEqual({ ok: true, value: { isNew: false, noAccount: true } });
    expect(calls[0]!.body).toEqual({ email: 'new@b.test', code: '123456' });
    expect(sessionToken()).toBeNull();
    script['/auth/email/verify'] = { body: { result: 'ok', token: 'J'.repeat(43), isNew: true } };
    expect(await cf.verifyEmailCode('new@b.test', '123456', 'Nia Brooks', true)).toEqual({ ok: true, value: { isNew: true } });
    expect(calls[1]!.body).toEqual({ email: 'new@b.test', code: '123456', name: 'Nia Brooks', join: true });
    expect(sessionToken()).toBe('J'.repeat(43));
  });

  it('Facebook email fallback started on Sign in, an email with no account: noAccount, no session', async () => {
    script['/auth/facebook/email/finish'] = { status: 404, body: { result: 'no_account' } };
    expect(await finishFacebookEmail('S' + 'a'.repeat(43), 'new@b.test', '123456')).toEqual({ ok: true, value: { isNew: false, noAccount: true } });
    expect(sessionToken()).toBeNull();
  });

  it('words a wrong code and a short one plainly, and passwords are refused', async () => {
    script['/auth/email/verify'] = { status: 400, body: { result: 'wrong_code', triesLeft: 3 } };
    expect(await cf.verifyEmailCode('a@b.test', '12')).toEqual({ ok: false, errors: ['Enter the 6-digit code from the email.'] });
    expect(calls).toHaveLength(0);
    expect(await cf.verifyEmailCode('a@b.test', '111111')).toEqual({ ok: false, errors: ['That code isn’t right. Check the email and try again.'] });
    expect((await cf.signIn('a@b.test', 'pw')).ok).toBe(false);
    expect((await cf.requestPasswordReset('a@b.test')).ok).toBe(false);
  });

  it('Join checks the name and address but asks for no password, then sends a code', async () => {
    script['/auth/email/start'] = { body: { result: 'sent' } };
    expect(await cf.signUp({ firstName: '', lastName: '', email: 'x@y.test', password: '' })).toMatchObject({ ok: false });
    expect(await cf.signUp({ firstName: 'Ana', lastName: 'Reyes', email: 'ana@y.test', password: '' })).toEqual({ ok: true, value: { needsEmailConfirmation: true } });
  });

  it('Google and Facebook start at the data service and come back with a one-time code that becomes the session', async () => {
    const start = await cf.startOAuth('google', 'https://ifc-staging.pages.dev/auth/callback');
    expect(start).toEqual({ ok: true, value: { url: 'https://api.test/auth/google/start?redirect_to=https%3A%2F%2Fifc-staging.pages.dev%2Fauth%2Fcallback' } });
    window.history.replaceState(null, '', '/auth/callback#ifc_handoff=' + 'h'.repeat(43));
    script['/auth/exchange'] = { body: { result: 'ok', token: 'S'.repeat(43), isNew: false } };
    await completeHandoff();
    expect(sessionToken()).toBe('S'.repeat(43));
    expect(window.location.hash).toBe('');
  });

  it('a session the data service no longer knows is dropped', async () => {
    setSessionToken('E'.repeat(43));
    script['/account'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.getAccountSession()).toBeNull();
    expect(sessionToken()).toBeNull();
  });
});

describe('profiles, setup and settings', () => {
  beforeEach(() => setSessionToken('A'.repeat(43)));

  it('saves a profile with the same fields Supabase got, and reads back the member', async () => {
    script['/profile/save'] = { body: row };
    const r = await cf.updateProfile({ member: null, spaceIds: [], labApplication: 'not_applied' }, 'p1', {
      displayName: 'Maya Okafor', handle: 'mayaokafor', location: 'Newark, NJ', bio: 'Hi', openToCollaborate: true,
      links: [{ kind: 'imdb', url: ' https://imdb.com/name/nm1 ' }], portfolio: {}, roles: [{ roleId: 'director', rank: 1 }],
    } as never);
    expect(r.ok && r.value.displayName).toBe('Maya Okafor');
    const sent = calls[0]!.body as { member: string; profile: Record<string, unknown> };
    expect(sent.member).toBe('p1');
    expect(sent.profile.roles).toEqual([{ roleId: 'director', rank: 1 }]);
    expect(sent.profile.links).toEqual([{ kind: 'imdb', url: 'https://imdb.com/name/nm1' }]);
  });

  it('passes the data service’s own refusals through', async () => {
    script['/profile/handle'] = { status: 400, body: { error: 'refused', errors: ['That handle is taken.'] } };
    expect(await cf.changeHandle({ member: null, spaceIds: [], labApplication: 'not_applied' }, 'p1', 'joeyadmin')).toEqual({ ok: false, errors: ['That handle is taken.'] });
  });

  it('setup steps and settings use the shared shapes', async () => {
    script['/onboarding/step'] = { body: { done: ['photo'], skipped: [], finishedAt: null } };
    const step = await cf.saveOnboardingStep({ member: null, spaceIds: [], labApplication: 'not_applied' }, 'photo', null);
    expect(step.ok && step.value.next).toBe('cover');
    expect(calls[0]!.body).toEqual({ step: 'photo', data: {}, skip: true });
    script['/settings'] = { body: { theme: 'light', notify_mentions: true, notify_comments: true, notify_events: true, notify_space_activity: false, email_digest: 'weekly',
      profile_visible_to: 'members', who_can_tag: 'everyone', who_can_message: 'shared', show_location: false, show_online: true, notify_messages: true, notify_live: true, guide_email: true } };
    const s = await cf.getMySettings({ member: null, spaceIds: [], labApplication: 'not_applied' });
    expect(s.theme).toBe('light');
    expect(s.privacy.showLocation).toBe(false);
  });

  it('the accent colour is read and saved on Cloudflare only (0012_member_accent)', async () => {
    const row = { theme: 'dark', notify_mentions: true, notify_comments: true, notify_events: true, notify_space_activity: false, email_digest: 'weekly',
      profile_visible_to: 'members', who_can_tag: 'everyone', who_can_message: 'shared', show_location: true, show_online: true, notify_messages: true, notify_live: true, guide_email: true };
    script['/settings'] = { body: { ...row, accent: 'cyan' } };
    const viewer = { member: { id: 'm1' } as never, spaceIds: [], labApplication: 'not_applied' as const };
    const s = await cf.getMySettings(viewer);
    expect(s.accent).toBe('cyan');
    const saved = await cf.saveMySettings(viewer, { ...s, accent: 'violet' });
    expect(saved.ok).toBe(true);
    expect((calls.at(-1)!.body as { accent?: string }).accent).toBe('violet');
    script['/settings'] = { body: row };
    expect((await cf.getMySettings(viewer)).accent).toBe('gold');
  });

  it('the emails about who reached out: sent only when the member just picked it, so an old tab can’t undo an unsubscribe', async () => {
    const row = { theme: 'dark', notify_mentions: true, notify_comments: true, notify_events: true, notify_space_activity: false, email_digest: 'weekly',
      profile_visible_to: 'members', who_can_tag: 'everyone', who_can_message: 'shared', show_location: true, show_online: true, notify_messages: true, notify_live: true, guide_email: true };
    const viewer = { member: { id: 'm1' } as never, spaceIds: [], labApplication: 'not_applied' as const };
    script['/settings'] = { body: { ...row, email_notices: 'all' } };
    const s = await cf.getMySettings(viewer);
    expect(s.notifications.reachedOut).toBe('all');
    const sent = () => (calls.at(-1)!.body as { email_notices?: string }).email_notices;
    adminStore.setModule('member_notice_emails', true);
    try {
      await cf.saveMySettings(viewer, { ...s, theme: 'light' });
      expect(sent()).toBeUndefined();
      await cf.saveMySettings(viewer, { ...s, notifications: { ...s.notifications, reachedOut: 'no_likes' } }, { reachedOut: true });
      expect(sent()).toBe('no_likes');
    } finally { adminStore.setModule('member_notice_emails', false); }
    await cf.saveMySettings(viewer, s, { reachedOut: true });
    expect(sent()).toBeUndefined();
  });

  it('deleting the account signs out in this browser', async () => {
    script['/account/delete'] = { body: { ok: true } };
    expect(await cf.deleteMyAccount({ member: null, spaceIds: [], labApplication: 'not_applied' }, 'mayaokafor')).toEqual({ ok: true, value: true });
    expect(calls[0]!.body).toEqual({ confirmHandle: 'mayaokafor' });
    expect(sessionToken()).toBeNull();
  });
});
