/**
 * Milestone 2: the account functions behind the backend switch. The mock stays the default (and
 * what the claude.ai preview uses); the Supabase versions are checked against a stand-in client so
 * we know they call the right database functions and word the answers the same way.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/core/api';
import * as mock from '@/core/api/mockApi';
import { onboardingProgress, passwordProblems } from '@/core/auth/account';
import { DEFAULT_SETTINGS, type MemberSettings } from '@/core/settings/settingsStore';
import { store } from './store';
import * as live from './supabaseApi';
import { setSupabaseClient } from './supabaseClient';

afterEach(() => setSupabaseClient(null));

const maya = () => mock.buildViewer('m-maya');
const joseph = () => mock.buildViewer('m-joseph');

/** A stand-in Supabase client that records calls and answers from a script. */
function fakeClient(answers: { rpc?: Record<string, { data?: unknown; error?: unknown }>; auth?: Record<string, unknown>; rows?: unknown[] } = {}) {
  const calls: { kind: string; name: string; args: unknown }[] = [];
  const row = { id: 'u1', handle: 'mayaokafor', display_name: 'Maya Okafor', pronouns: null, location: 'Newark, NJ', bio: '', avatar: null, banner: null, platform_role: 'member', open_to_collaborate: false, handle_changed_at: null, created_at: '2026-01-01T00:00:00Z', profile_roles: [] };
  const query = {
    select: () => query, eq: (col: string, v: unknown) => { calls.push({ kind: 'eq', name: col, args: v }); return query; },
    update: (v: unknown) => { calls.push({ kind: 'update', name: 'account_settings', args: v }); return { eq: (c: string, id: unknown) => { calls.push({ kind: 'eq', name: c, args: id }); return { select: async () => ({ data: answers.rows ?? [], error: null }) }; } }; },
    single: async () => ({ data: row, error: null }),
    maybeSingle: async () => ({ data: answers.rows?.[0] ?? null, error: null }),
  };
  const authFn = (name: string) => vi.fn(async (...args: unknown[]) => {
    calls.push({ kind: 'auth', name, args });
    return answers.auth?.[name] ?? { data: {}, error: null };
  });
  const client = {
    rpc: vi.fn(async (name: string, args: unknown) => {
      calls.push({ kind: 'rpc', name, args });
      return answers.rpc?.[name] ?? { data: {}, error: null };
    }),
    from: (table: string) => { calls.push({ kind: 'from', name: table, args: null }); return query; },
    auth: {
      signUp: authFn('signUp'), signInWithPassword: authFn('signInWithPassword'), signOut: authFn('signOut'), signInWithOAuth: authFn('signInWithOAuth'),
      linkIdentity: authFn('linkIdentity'), resetPasswordForEmail: authFn('resetPasswordForEmail'), updateUser: authFn('updateUser'),
      getUser: vi.fn(async () => answers.auth?.getUser ?? { data: { user: { id: 'u1', email: 'maya@example.test', email_confirmed_at: '2026-01-01', identities: [{ provider: 'email' }, { provider: 'google' }] } } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  };
  setSupabaseClient(client as unknown as SupabaseClient);
  return { client, calls };
}

const dbError = (message: string, code = 'P0001') => ({ message, details: '', hint: '', code, name: 'PostgrestError' });

describe('the backend switch', () => {
  it('keeps every account function on the mock unless VITE_BACKEND=supabase', () => {
    expect(api.BACKEND).toBe('mock');
    for (const name of ['updateProfile', 'changeHandle', 'signUp', 'signIn', 'signOut', 'startOAuth', 'requestPasswordReset', 'setNewPassword',
      'getAccountSession', 'onAccountSessionChange', 'getOnboarding', 'saveOnboardingStep', 'getMySettings', 'saveMySettings', 'exportMyData', 'deleteMyAccount'] as const) {
      expect(api[name], name).toBe(mock[name]);
    }
  });
});

describe('Supabase: profiles and handles', () => {
  it('saves a profile through save_profile and lists each problem the database finds', async () => {
    const { calls } = fakeClient({ rpc: { save_profile: { error: dbError('Add a city or region.\nChoose a primary role.') } } });
    const write = { displayName: 'Maya Okafor', handle: 'mayaokafor', location: '', bio: '**Hi**', openToCollaborate: true, roles: [], portfolio: {} };
    expect(await live.updateProfile(maya(), 'u1', write)).toEqual({ ok: false, errors: ['Add a city or region.', 'Choose a primary role.'] });
    expect(calls[0]).toMatchObject({ kind: 'rpc', name: 'save_profile', args: { member: 'u1', profile: { displayName: 'Maya Okafor', bio: '**Hi**', roles: [], pronouns: '' } } });
  });

  it('keeps a display label when saving roles, and returns the saved member', async () => {
    const { calls } = fakeClient();
    const result = await live.updateProfile(maya(), 'u1', {
      displayName: 'Maya Okafor', handle: 'mayaokafor', location: 'Newark, NJ', bio: '', openToCollaborate: false, portfolio: {},
      roles: [{ roleId: 'actor', rank: 1, displayLabel: 'Actress' } as never, { roleId: 'editor', rank: 2 }],
    });
    expect(result.ok && result.value.handle).toBe('mayaokafor');
    expect((calls[0]!.args as { profile: { roles: unknown } }).profile.roles).toEqual([{ roleId: 'actor', rank: 1, displayLabel: 'Actress' }, { roleId: 'editor', rank: 2 }]);
  });

  it('changes a handle through change_handle, wording a lost race as taken', async () => {
    const { calls } = fakeClient({ rpc: { change_handle: { error: dbError('duplicate key value violates unique constraint "profiles_handle_key"', '23505') } } });
    expect(await live.changeHandle(maya(), 'u1', '@mayashoots')).toEqual({ ok: false, errors: ['That handle is taken.'] });
    expect(calls[0]).toMatchObject({ name: 'change_handle', args: { new_handle: '@mayashoots', member: 'u1' } });
  });
});

describe('Supabase: sign-in', () => {
  it('checks sign-up details before asking Supabase, and sends first and last name for the handle', async () => {
    const { calls } = fakeClient({ auth: { signUp: { data: { session: null, user: { id: 'u9' } }, error: null } } });
    expect(await live.signUp({ email: 'not-an-email', password: 'short', firstName: '', lastName: 'Eulo' })).toEqual({
      ok: false, errors: ['Enter a valid email address.', 'Use at least 10 characters.', 'Use both letters and numbers.', 'Add your first name.'],
    });
    expect(calls).toHaveLength(0);
    expect(await live.signUp({ email: ' Joey@Example.test ', password: 'reel2reel42', firstName: 'Joseph', lastName: 'Eulo' }))
      .toEqual({ ok: true, value: { needsEmailConfirmation: true } });
    expect(calls[0]!.args).toMatchObject([{ email: 'joey@example.test', password: 'reel2reel42', options: { data: { first_name: 'Joseph', last_name: 'Eulo', display_name: 'Joseph Eulo' } } }]);
  });

  it('words sign-in refusals for people', async () => {
    fakeClient({ auth: { signInWithPassword: { data: {}, error: { message: 'Invalid login credentials', status: 400 } } } });
    expect(await live.signIn('maya@example.test', 'wrong')).toEqual({ ok: false, errors: ["That email and password don't match."] });
    fakeClient({ auth: { signInWithPassword: { data: {}, error: { message: 'Request rate limit reached', status: 429 } } } });
    expect(await live.signIn('maya@example.test', 'wrong')).toEqual({ ok: false, errors: ['Too many tries. Wait a few minutes and try again.'] });
    fakeClient({ auth: { signInWithPassword: { data: {}, error: { message: 'Email not confirmed', status: 400 } } } });
    expect((await live.signIn('maya@example.test', 'reel2reel42')).ok).toBe(false);
  });

  it('a password reset never reveals whether an address has an account, but reports a rate limit', async () => {
    fakeClient({ auth: { resetPasswordForEmail: { data: {}, error: { message: 'User not found', status: 400 } } } });
    expect(await live.requestPasswordReset('nobody@example.test')).toEqual({ ok: true, value: true });
    fakeClient({ auth: { resetPasswordForEmail: { data: {}, error: { message: 'email rate limit exceeded', status: 429 } } } });
    expect((await live.requestPasswordReset('nobody@example.test')).ok).toBe(false);
  });

  it('starts Google and Facebook sign-in without leaving the page, so the screen decides', async () => {
    const { calls } = fakeClient({ auth: { signInWithOAuth: { data: { url: 'https://auth.example/authorize' }, error: null } } });
    expect(await live.startOAuth('google', 'https://app.example/auth/callback')).toEqual({ ok: true, value: { url: 'https://auth.example/authorize' } });
    expect(calls[0]!.args).toEqual([{ provider: 'google', options: { redirectTo: 'https://app.example/auth/callback', skipBrowserRedirect: true } }]);
  });

  it('reads the session from Supabase Auth, with the ways the account can sign in', async () => {
    fakeClient();
    expect(await live.getAccountSession()).toEqual({ userId: 'u1', email: 'maya@example.test', emailConfirmed: true, methods: ['email', 'google'] });
    expect(live.toAccountSession(null)).toBeNull();
    const { client } = fakeClient();
    const stop = live.onAccountSessionChange(() => {});
    expect(client.auth.onAuthStateChange).toHaveBeenCalledOnce();
    stop();
  });

  it('checks a new password against the same rules as Supabase Auth', async () => {
    fakeClient();
    expect(await live.setNewPassword('password')).toEqual({ ok: false, errors: ['Use at least 10 characters.', 'Use both letters and numbers.'] });
    expect(passwordProblems('reel2reel42')).toEqual([]);
  });
});

describe('Supabase: onboarding, settings and your data', () => {
  it('saves or skips a setup step, sending pictures as a storage path or an https address', async () => {
    const progress = { done: ['photo'], skipped: [], finishedAt: null };
    const { calls } = fakeClient({ rpc: { save_onboarding_step: { data: progress } } });
    const result = await live.saveOnboardingStep(maya(), 'photo', { avatar: { src: 'avatars/u1.webp', focusX: 50.4, focusY: 40, zoom: 1.234 } });
    expect(result).toEqual({ ok: true, value: onboardingProgress(['photo'], []) });
    expect(calls[0]!.args).toEqual({ step: 'photo', data: { avatar: { path: 'avatars/u1.webp', focusX: 50, focusY: 40, zoom: 1.23 } }, skip: false });
    await live.saveOnboardingStep(maya(), 'cover', null);
    expect(calls[1]!.args).toEqual({ step: 'cover', data: {}, skip: true });
    expect(live.toPictureJson({ src: 'https://cdn.example/a.webp', focusX: 0, focusY: 100, zoom: 3 })).toEqual({ url: 'https://cdn.example/a.webp', focusX: 0, focusY: 100, zoom: 3 });
  });

  it('turns settings into a row and back, and saves only your own row', async () => {
    const mine: MemberSettings = { ...DEFAULT_SETTINGS, theme: 'light', privacy: { ...DEFAULT_SETTINGS.privacy, whoCanTag: 'nobody' } };
    expect(live.toSettings(live.toSettingsRow(mine))).toEqual(mine);
    const { calls } = fakeClient({ rows: [live.toSettingsRow(mine)] });
    expect(await live.saveMySettings(maya(), mine)).toEqual({ ok: true, value: mine });
    expect(calls.find((c) => c.kind === 'eq')).toEqual({ kind: 'eq', name: 'profile_id', args: 'u1' });
    expect(await live.saveMySettings(maya(), { ...mine, theme: 'neon' as never })).toEqual({ ok: false, errors: ['Those settings can’t be saved.'] });
    fakeClient({ rows: [] });
    expect(await live.getMySettings(maya())).toEqual(DEFAULT_SETTINGS);
  });

  it('exports your data, and signs you out only after the database deleted the account', async () => {
    const { calls } = fakeClient({ rpc: { export_my_data: { data: { format: 'x', posts: [] } }, my_guide_chats: { data: [{ guide: 'Community guide', from: 'you', body: 'Hi' }] } } });
    expect(await live.exportMyData(maya())).toEqual({ ok: true, value: { format: 'x', posts: [], guideLog: [], guideChats: [{ guide: 'Community guide', from: 'you', body: 'Hi' }] } });
    const refused = fakeClient({ rpc: { request_account_deletion: { error: dbError('Type your handle to confirm.') } } });
    expect(await live.deleteMyAccount(maya(), 'wrong')).toEqual({ ok: false, errors: ['Type your handle to confirm.'] });
    expect(refused.client.auth.signOut).not.toHaveBeenCalled();
    const ok = fakeClient();
    expect(await live.deleteMyAccount(maya(), 'mayaokafor')).toEqual({ ok: true, value: true });
    expect(ok.calls.map((c) => c.name)).toEqual(['request_account_deletion', 'signOut']);
    expect(calls[0]).toMatchObject({ name: 'export_my_data' });
  });
});

describe('the mock (what the preview uses)', () => {
  it('walks a new member through setup with the same rules, and resumes where they stopped', async () => {
    mock.beginOnboarding('m-maya');
    expect(await mock.getOnboarding(maya())).toMatchObject({ next: 'photo', left: ['photo', 'cover', 'basics', 'roles', 'bio'] });
    expect(await mock.saveOnboardingStep(maya(), 'photo', null)).toMatchObject({ ok: true, value: { next: 'cover', skipped: ['photo'] } });
    expect(await mock.saveOnboardingStep(maya(), 'cover', { banner: { src: 'ftp://nope', focusX: 50, focusY: 50, zoom: 1 } })).toEqual({ ok: false, errors: ['That picture can’t be used.'] });
    expect(await mock.saveOnboardingStep(maya(), 'basics', { displayName: 'M', location: 'Newark, NJ' })).toEqual({ ok: false, errors: ['Add your name (at least 2 characters).'] });
    expect(await mock.saveOnboardingStep(maya(), 'roles', { roles: [{ roleId: 'editor', rank: 2 }] })).toMatchObject({ ok: false });
    await mock.saveOnboardingStep(maya(), 'cover', null);
    await mock.saveOnboardingStep(maya(), 'basics', { displayName: 'Maya Okafor', location: 'Newark, NJ' });
    await mock.saveOnboardingStep(maya(), 'roles', { roles: [{ roleId: 'cinematographer', rank: 1 }] });
    const done = await mock.saveOnboardingStep(maya(), 'bio', { bio: 'Night exteriors.' });
    expect(done.ok && done.value).toMatchObject({ next: null, left: ['photo', 'cover'] });
    expect(store.byId('m-maya')!.bio).toBe('Night exteriors.');
  });

  it('saves settings with the same checks as the database', async () => {
    const next = { ...DEFAULT_SETTINGS, theme: 'system' as const };
    expect(await mock.saveMySettings(maya(), next)).toEqual({ ok: true, value: next });
    expect(await mock.getMySettings(maya())).toEqual(next);
    expect((await mock.saveMySettings(mock.buildViewer(null), next)).ok).toBe(false);
  });

  it('exports only your own data, and never deletes the Super Admin', async () => {
    const result = await mock.exportMyData(maya());
    expect(result.ok && (result.value.profile as { id: string }).id).toBe('m-maya');
    expect(result.ok && (result.value.posts as { authorId: string }[]).every((p) => p.authorId === 'm-maya')).toBe(true);
    expect(await mock.deleteMyAccount(joseph(), 'josepheulo')).toEqual({ ok: false, errors: ['The super-admin account can’t be deleted here.'] });
    expect(await mock.deleteMyAccount(maya(), 'someone')).toEqual({ ok: false, errors: ['Type your handle to confirm.'] });
  });

  it('checks sign-up input, then says the preview uses demo accounts', async () => {
    expect(await mock.signUp({ email: 'x', password: 'reel2reel42', firstName: 'Jo', lastName: '' })).toEqual({ ok: false, errors: ['Enter a valid email address.'] });
    expect(await mock.signUp({ email: 'jo@example.test', password: 'reel2reel42', firstName: 'Jo', lastName: '' })).toEqual({ ok: false, errors: [mock.DEMO_AUTH_MESSAGE] });
    expect(await mock.requestPasswordReset('jo@example.test')).toEqual({ ok: true, value: true });
  });
});
