/**
 * Onboarding sign-ups (file 67) on the Cloudflare data service, against a stand-in: what each function sends, and that the
 * answers are shaped as supabaseOnboarding.ts shaped the Supabase rows, with the data service's words passed through.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareOnboarding';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
let offline = false;
const boss = { member: { id: 'p1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  offline = false;
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (offline) throw new TypeError('Failed to fetch');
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
const row = {
  id: 'c1', email: 'nia@example.test', first_name: 'Nia', last_name: 'Reyes', role: 'Cinematographer', role_other: null, country: 'United States',
  state: 'New Jersey', city: 'Newark', work_link: 'https://vimeo.com/x', why_joining: ['find_collaborators'], status: 'invited',
  invite_token: 'f'.repeat(64), invite_expires_at: '2026-12-20T00:00:00.000Z', invited_at: '2026-11-19T10:00:00.000Z', invited_by: 'p1',
  invite_count: 1, joined_at: null, profile_id: null, created_at: '2026-11-18T10:00:00.000Z', updated_at: '2026-11-19T10:00:00.000Z',
};

describe('the Super Admin’s cards', () => {
  it('lists the cards shaped like the Supabase rows; none for others, null when it fails', async () => {
    script['GET /admin/onboarding'] = { body: { cards: [row] } };
    expect(await cf.listOnboardingSignups(boss)).toEqual([{
      id: 'c1', email: 'nia@example.test', firstName: 'Nia', lastName: 'Reyes', role: 'Cinematographer', roleOther: null, country: 'United States',
      state: 'New Jersey', city: 'Newark', workLink: 'https://vimeo.com/x', whyJoining: ['find_collaborators'], status: 'invited',
      invitedAt: '2026-11-19T10:00:00.000Z', inviteCount: 1, joinedAt: null, createdAt: '2026-11-18T10:00:00.000Z',
    }]);
    expect(calls[0]).toMatchObject({ url: '/admin/onboarding', method: 'GET' });
    script['GET /admin/onboarding'] = { status: 403, body: { error: 'forbidden' } };
    expect(await cf.listOnboardingSignups(boss)).toEqual([]);
    script['GET /admin/onboarding'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.listOnboardingSignups(boss)).toBeNull();
  });

  it('makes the join link from the token, passing refusals through', async () => {
    script['POST /admin/onboarding/link'] = { body: { token: 'a'.repeat(64), expiresAt: 'x', email: 'nia@example.test', firstName: 'Nia', lastName: 'Reyes' } };
    expect(await cf.onboardingInviteLink(boss, 'c1', 'https://ifc.test')).toEqual({ ok: true, value: `https://ifc.test/join?invite=${'a'.repeat(64)}` });
    expect(calls.at(-1)).toEqual({ url: '/admin/onboarding/link', method: 'POST', body: { signup: 'c1', fresh: false } });
    script['POST /admin/onboarding/link'] = refusal('They have already joined.');
    expect(await cf.onboardingInviteLink(boss, 'c1', 'https://ifc.test')).toEqual({ ok: false, errors: ['They have already joined.'] });
    script['POST /admin/onboarding/link'] = { body: {} };
    expect(await cf.onboardingInviteLink(boss, 'c1', 'https://ifc.test')).toEqual({ ok: false, errors: ['The link couldn’t be made.'] });
  });

  it('sends the invite (again with a fresh link), passing the function’s own words through', async () => {
    script['POST /admin/onboarding/invite'] = { body: { ok: true, signup: row } };
    expect(await cf.sendOnboardingInvite(boss, 'c1', true)).toEqual({ ok: true, value: null });
    expect(calls.at(-1)).toEqual({ url: '/admin/onboarding/invite', method: 'POST', body: { signupId: 'c1', fresh: true } });
    script['POST /admin/onboarding/invite'] = { status: 429, body: { error: 'Today’s 300 emails through Brevo are used up. Try again tomorrow.' } };
    expect(await cf.sendOnboardingInvite(boss, 'c1', false)).toEqual({ ok: false, errors: ['Today’s 300 emails through Brevo are used up. Try again tomorrow.'] });
    expect(calls.at(-1)!.body).toEqual({ signupId: 'c1', fresh: false });
    script['POST /admin/onboarding/invite'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.sendOnboardingInvite(boss, 'c1', false)).toEqual({ ok: false, errors: ['The invite couldn’t be sent. Try again, or copy the invite link.'] });
    offline = true;
    expect(await cf.sendOnboardingInvite(boss, 'c1', false)).toEqual({ ok: false, errors: ['The invite couldn’t be sent. Try again, or copy the invite link.'] });
  });

  it('removes a card, passing refusals through', async () => {
    script['POST /admin/onboarding/remove'] = { body: true };
    expect(await cf.removeOnboardingSignup(boss, 'c1')).toEqual({ ok: true, value: null });
    expect(calls.at(-1)).toEqual({ url: '/admin/onboarding/remove', method: 'POST', body: { signup: 'c1' } });
    script['POST /admin/onboarding/remove'] = refusal('permission denied for function remove_onboarding_signup');
    expect(await cf.removeOnboardingSignup(boss, 'c1')).toEqual({ ok: false, errors: ['permission denied for function remove_onboarding_signup'] });
  });

  it('has nothing to reset', () => {
    expect(cf.resetDemoOnboarding()).toBeUndefined();
    expect(calls).toHaveLength(0);
  });
});

describe('the join page and the claim', () => {
  it('previews a live invite link, or null', async () => {
    script['POST /onboarding/invite-preview'] = { body: { email: 'nia@example.test', firstName: 'Nia', lastName: 'Reyes' } };
    expect(await cf.onboardingInvitePreview('b'.repeat(64))).toEqual({ email: 'nia@example.test', firstName: 'Nia', lastName: 'Reyes' });
    expect(calls.at(-1)).toEqual({ url: '/onboarding/invite-preview', method: 'POST', body: { token: 'b'.repeat(64) } });
    script['POST /onboarding/invite-preview'] = { body: null };
    expect(await cf.onboardingInvitePreview('b'.repeat(64))).toBeNull();
    offline = true;
    expect(await cf.onboardingInvitePreview('b'.repeat(64))).toBeNull();
  });

  it('claims the card: true only when it was used, and never rejects', async () => {
    script['POST /onboarding/claim'] = { body: true };
    expect(await cf.claimMyOnboardingSignup(boss, 'c'.repeat(64))).toBe(true);
    expect(calls.at(-1)).toEqual({ url: '/onboarding/claim', method: 'POST', body: { invite: 'c'.repeat(64) } });
    script['POST /onboarding/claim'] = { body: false };
    expect(await cf.claimMyOnboardingSignup(boss, 'c'.repeat(64))).toBe(false);
    script['POST /onboarding/claim'] = refusal('permission denied for function claim_my_onboarding_signup');
    expect(await cf.claimMyOnboardingSignup(boss, 'c'.repeat(64))).toBe(false);
    offline = true;
    await expect(cf.claimMyOnboardingSignup(boss, 'c'.repeat(64))).resolves.toBe(false);
  });
});
