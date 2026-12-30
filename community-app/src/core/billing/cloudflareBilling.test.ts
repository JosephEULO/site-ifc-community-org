/**
 * Piece 11 of the move to Cloudflare (App-Switch-Map.md): memberships and payments against a stand-in data service.
 * They send what the data service needs (never a Stripe key) and shape its answers the same way supabaseBilling.ts
 * shaped Supabase's, and the reads the screens call without waiting never reject.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareBilling';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const admin = { member: { id: 'a1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
const NOT_CONNECTED = 'Not connected yet: Stripe. The Super Admin connects it in Admin, Billing.';

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}` === k || `${method} ${path}`.startsWith(`${k}?`));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string, status = 400): Answer => ({ status, body: { error: 'refused', errors: [words] } });
const summary = { tier: 'talent', source: 'hand', handTier: { tier: 'talent', endsAt: null, note: null }, subscription: null, trialAvailable: true, billingConnected: false, isAmbassador: false, canHaveReferralLink: false };

describe('summary, plans and settings', () => {
  it('reads the summary for yourself or a member, and nothing for a visitor', async () => {
    expect(await cf.getBillingSummary(visitor)).toBeNull();
    expect(calls).toHaveLength(0);
    script['GET /billing/summary'] = { body: summary };
    expect(await cf.getBillingSummary(me)).toEqual(summary);
    expect(await cf.getBillingSummary(admin, 'p 2')).toEqual(summary);
    expect(calls.map((c) => c.url)).toEqual(['/billing/summary', '/billing/summary?member=p%202']);
    script['GET /billing/summary'] = refusal('Member not found.');
    expect(await cf.getBillingSummary(me, 'p2')).toBeNull();
  });

  it('maps plans and settings as supabaseBilling.ts does', async () => {
    script['GET /billing/plans'] = { body: [{ tier: 'storyteller', price_cents: 999, trial_days: 7, stripe_price_id: null }] };
    expect(await cf.getTierPlans()).toEqual([{ tier: 'storyteller', priceCents: 999, trialDays: 7, stripePriceId: null }]);
    script['POST /billing/plans/talent'] = { body: { tier: 'talent', price_cents: 1999, trial_days: 14, stripe_price_id: 'price_T1', updated_at: 'x' } };
    expect(await cf.saveTierPlan(admin, 'talent', 14, 'price_T1')).toEqual({ ok: true, value: { tier: 'talent', priceCents: 1999, trialDays: 14, stripePriceId: 'price_T1' } });
    expect(calls.at(-1)!.body).toEqual({ trial_days: 14, stripe_price_id: 'price_T1' });
    script['POST /billing/plans/talent'] = refusal('A trial is off, 7, 14 or 30 days.');
    expect(await cf.saveTierPlan(admin, 'talent', 5 as never, null)).toEqual({ ok: false, errors: ['A trial is off, 7, 14 or 30 days.'] });
    script['GET /billing/plans'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getTierPlans()).toEqual([]);

    const row = { grace_days: 7, referral_links_for: 'ambassadors', referral_reward_kind: 'credit', referral_reward_cents: 999, referral_window_days: 30, stripe_mode: null };
    const settings = { graceDays: 7, referralLinksFor: 'ambassadors', referralRewardKind: 'credit', referralRewardCents: 999, referralWindowDays: 30 } as const;
    script['GET /billing/settings'] = { body: null };
    expect(await cf.getBillingSettings(me)).toBeNull();
    script['GET /billing/settings'] = { body: row };
    expect(await cf.getBillingSettings(admin)).toEqual(settings);
    script['POST /billing/settings'] = { body: row };
    expect(await cf.saveBillingSettings(admin, settings)).toEqual({ ok: true, value: settings });
    expect(calls.at(-1)!.body).toEqual({ grace_days: 7, referral_links_for: 'ambassadors', referral_reward_kind: 'credit', referral_reward_cents: 999, referral_window_days: 30 });
  });
});

describe('the Stripe connection, off by default', () => {
  it('never sends a key, passes the dashboard refusal through, and says Stripe isn’t connected', async () => {
    script['POST /billing/stripe/keys'] = refusal('Stripe keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.');
    expect(await cf.saveStripeKeys(admin, { secretKey: 'sk_test_' + 'x'.repeat(20), webhookSecret: 'whsec_' + 'y'.repeat(20) })).toEqual({ ok: false,
      errors: ['Stripe keys are added and removed in the data service’s settings in the Cloudflare dashboard, not here.'] });
    expect(calls.at(-1)!.body).toEqual({});
    expect(JSON.stringify(calls)).not.toMatch(/sk_test|whsec/);
    script['POST /billing/stripe/keys/remove'] = refusal('Only the Super Admin connects Stripe.');
    expect((await cf.removeStripeKeys(me)).ok).toBe(false);
    script['POST /billing/stripe/check'] = { status: 503, body: { error: 'refused', errors: [NOT_CONNECTED], connected: false } };
    expect(await cf.checkStripeConnection(admin)).toEqual({ ok: false, errors: [NOT_CONNECTED] });
    script['POST /billing/checkout-plan'] = { body: { tier: 'talent', priceCents: 1999, trialDays: 0, stripePriceId: null, code: null, ready: false } };
    script['POST /billing/checkout'] = { status: 503, body: { error: 'refused', errors: [NOT_CONNECTED], connected: false } };
    expect(await cf.startCheckout(me, 'talent')).toEqual({ ok: false, errors: [NOT_CONNECTED] });
    script['POST /billing/portal'] = { status: 503, body: { error: 'refused', errors: [NOT_CONNECTED] } };
    expect(await cf.openBillingPortal(me)).toEqual({ ok: false, errors: [NOT_CONNECTED] });
    const status = { mode: null, publishableKey: null, secretKeySaved: false, secretKeyHint: null, webhookSecretSaved: false, webhookSecretHint: null, connectedAt: null, checkedAt: null, checkOk: null, checkMessage: null, lastEventAt: null };
    script['GET /billing/stripe'] = { body: status };
    expect(await cf.getStripeStatus(admin)).toEqual(status);
    script['GET /billing/stripe'] = refusal('Only the Super Admin can see the Stripe connection.');
    expect(await cf.getStripeStatus(me)).toBeNull();
  });

  it('checks out and opens the portal when connected; demo actions refuse plainly', async () => {
    script['POST /billing/checkout-plan'] = { body: { tier: 'talent', priceCents: 1999, trialDays: 14, stripePriceId: 'price_T1', stripeCustomerId: null, profileId: 'p1', codeId: null, promotionCodeId: null, code: null, ready: true } };
    expect(await cf.getCheckoutPlan(me, 'talent', ' FEST ')).toEqual({ ok: true, value: { tier: 'talent', priceCents: 1999, trialDays: 14, code: null, ready: true } });
    expect(calls.at(-1)!.body).toEqual({ tier: 'talent', code: 'FEST' });
    script['POST /billing/checkout'] = { body: { url: 'https://checkout.stripe.test/c/1' } };
    expect(await cf.startCheckout(me, 'talent', '')).toEqual({ ok: true, value: { kind: 'redirect', url: 'https://checkout.stripe.test/c/1' } });
    // The price shown goes with it, so the data service can refuse if it changed meanwhile (MOD-001).
    expect(calls.at(-1)!.body).toEqual({ tier: 'talent', code: null, price_cents: 1999 });
    await cf.startCheckout(me, 'talent', '', 1899);
    expect(calls.at(-1)!.body).toMatchObject({ price_cents: 1899 });
    script['POST /billing/checkout-plan'] = refusal('You already have a membership. Change it from Manage billing.');
    expect(await cf.startCheckout(me, 'talent')).toEqual({ ok: false, errors: ['You already have a membership. Change it from Manage billing.'] });
    script['POST /billing/portal'] = { body: { url: 'https://billing.stripe.test/p/1' } };
    expect(await cf.openBillingPortal(me)).toEqual({ ok: true, value: { kind: 'redirect', url: 'https://billing.stripe.test/p/1' } });
    expect(await cf.completeDemoCheckout(me, 'talent')).toEqual({ ok: false, errors: ['On the live site, payments go through Stripe.'] });
    expect(await cf.demoPortalAction(me, 'cancel')).toEqual({ ok: false, errors: ['On the live site, Manage billing opens Stripe.'] });
  });
});

describe('codes, tiers, Ambassadors, referrals and a Room’s tier', () => {
  it('maps discount codes and checks', async () => {
    const row = { id: 'c1', code: 'FEST', percent_off: 10, amount_off_cents: null, ends_at: null, max_uses: null, use_count: 0, space_ids: ['s1'], stripe_promotion_code_id: null, active: true, created_at: '2026-11-20T00:00:00.000Z' };
    const code = { id: 'c1', code: 'FEST', percentOff: 10, amountOffCents: null, endsAt: null, maxUses: null, useCount: 0, spaceIds: ['s1'], stripePromotionCodeId: null, active: true, createdAt: '2026-11-20T00:00:00.000Z' };
    script['GET /billing/codes'] = { body: [row] };
    expect(await cf.listDiscountCodes(admin)).toEqual([code]);
    expect(await cf.listDiscountCodes(visitor)).toBeNull();
    script['POST /billing/codes'] = { body: row };
    expect(await cf.createDiscountCode(admin, { code: 'FEST', percentOff: 10, spaceIds: ['s1'] })).toEqual({ ok: true, value: code });
    expect(calls.at(-1)!.body).toEqual({ code: 'FEST', percent_off: 10, amount_off_cents: null, ends_at: null, max_uses: null, space_ids: ['s1'], stripe_promotion_code_id: null });
    script['POST /billing/codes/c1/active'] = { body: { ...row, active: false } };
    expect(await cf.setDiscountCodeActive(admin, 'c1', false)).toEqual({ ok: true, value: { ...code, active: false } });
    script['POST /billing/codes/check'] = { body: { valid: false, problem: 'That code has ended.' } };
    expect(await cf.checkDiscountCode(me, 'OLD')).toEqual({ valid: false, problem: 'That code has ended.' });
    script['POST /billing/codes/check'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.checkDiscountCode(me, 'OLD')).toEqual({ valid: false, problem: 'Sign in first.' });
  });

  it('sets and clears a hand-set tier, then reads the summary back', async () => {
    setSessionToken('A'.repeat(43));
    script['POST /billing/members/p2/tier'] = { body: { tier: 'talent', endsAt: null, source: 'hand' } };
    script['GET /billing/summary'] = { body: summary };
    expect(await cf.setMemberTier(admin, 'p2', 'talent', null, 'Comp')).toEqual({ ok: true, value: summary });
    expect(calls.find((c) => c.url === '/billing/members/p2/tier')!.body).toEqual({ tier: 'talent', ends_at: null, note: 'Comp' });
    expect(calls.at(-1)!.url).toBe('/billing/summary?member=p2');
    script['POST /billing/members/p2/tier/clear'] = refusal('This member has no hand-set tier.');
    expect(await cf.clearMemberTier(admin, 'p2')).toEqual({ ok: false, errors: ['This member has no hand-set tier.'] });
  });

  it('Ambassadors and referral links; the reads that aren’t awaited never reject', async () => {
    script['GET /billing/ambassadors'] = { body: [
      { profile_id: 'p2', space_id: null, added_at: 't2', profiles: { display_name: 'Zoe', handle: 'zoe' } },
      { profile_id: 'p3', space_id: 's1', added_at: 't3', profiles: null },
    ] };
    expect(await cf.listAmbassadors(admin)).toEqual([
      { memberId: 'p3', name: 'Deleted member', handle: '', spaceId: 's1', addedAt: 't3' },
      { memberId: 'p2', name: 'Zoe', handle: 'zoe', spaceId: null, addedAt: 't2' },
    ]);
    script['POST /billing/ambassadors'] = { body: { ambassador: true, spaceId: 's1' } };
    expect(await cf.setAmbassador(admin, 'p2', true, 's1')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ member: 'p2', on_program: true, space: 's1' });
    script['GET /billing/ambassadors/p2'] = { body: true };
    expect(await cf.isAmbassador('p2')).toBe(true);
    expect(await cf.isAmbassador('p9')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await cf.isAmbassador('p2')).toBe(false);
    expect(await cf.referralClick('tok')).toEqual({ valid: false });
    expect(await cf.getTierPlans()).toEqual([]);
  });

  it('referral links, claims and the dashboard', async () => {
    expect(await cf.getMyReferralLink(visitor)).toBeNull();
    const link = { id: 'l1', token: 'T'.repeat(43), tokenHint: 'TTTT', createdAt: 'x', clicks: 0, signups: 0 };
    script['POST /billing/referral-link'] = { body: link };
    expect(await cf.createReferralLink(me)).toEqual({ ok: true, value: link });
    script['POST /billing/referral-link/revoke'] = refusal('You have no referral link to turn off.');
    expect(await cf.revokeReferralLink(me)).toEqual({ ok: false, errors: ['You have no referral link to turn off.'] });
    script['POST /billing/referral-click'] = { body: { valid: true, referrer: 'Ana' } };
    expect(await cf.referralClick('tok')).toEqual({ valid: true, referrer: 'Ana' });
    script['POST /billing/referral-claim'] = { body: { referrer: 'Ana' } };
    expect(await cf.claimReferral(me, 'tok')).toEqual({ ok: true, value: { referrer: 'Ana' } });
    expect(calls.at(-1)!.body).toEqual({ token: 'tok' });
    script['GET /billing/ambassador-dashboard'] = refusal('This is for Ambassadors.');
    expect(await cf.getAmbassadorDashboard(me)).toBeNull();
  });

  it('a Room’s tier: read into the cache, set by the Super Admin', async () => {
    expect(cf.getSpaceMinTier('s1')).toBeNull();
    script['GET /billing/spaces/s1/min-tier'] = { body: 'talent' };
    expect(await cf.loadSpaceMinTier('s1')).toBe('talent');
    expect(cf.getSpaceMinTier('s1')).toBe('talent');
    script['POST /billing/spaces/s1/min-tier'] = { body: null };
    script['GET /billing/spaces/s1/min-tier'] = { body: null };
    expect(await cf.setSpaceMinTier(admin, 's1', 'community')).toEqual({ ok: true, value: null });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ tier: null });
    script['POST /billing/spaces/s1/min-tier'] = refusal('Only the Super Admin sets the tier a Room needs.');
    expect(await cf.setSpaceMinTier(me, 's1', 'talent')).toEqual({ ok: false, errors: ['Only the Super Admin sets the tier a Room needs.'] });
    expect(() => { cf.refreshDemoTiers(); cf.resetDemoBilling(); }).not.toThrow();
  });
});

describe('the webhook address in Admin, Billing', () => {
  it('is the data service’s /stripe-webhook on Cloudflare, with nothing to switch back to', () => {
    expect(cf.dataServiceWebhookUrls({ VITE_BACKEND: 'cloudflare', VITE_DATA_URL: 'https://ifc-data-staging.example.workers.dev/' })).toEqual({
      active: 'https://ifc-data-staging.example.workers.dev/stripe-webhook', fallback: null, onCloudflare: true,
    });
    expect(cf.dataServiceWebhookUrls({ VITE_BACKEND: 'supabase', VITE_DATA_URL: 'https://data.test' })).toBeNull();
    expect(cf.dataServiceWebhookUrls({ VITE_BACKEND: 'cloudflare', VITE_DATA_URL: 'http://localhost:8787' })).toBeNull();
  });
});

describe('the invite page photo (invite_page_welcome)', () => {
  it('passes an https photo (and the primary role id) through, turns a picture path into the media address, and adds nothing when none is sent', async () => {
    vi.stubEnv('VITE_MEDIA_BACKEND', 'r2');
    vi.stubEnv('VITE_MEDIA_URL', 'https://media.test');
    script['POST /billing/referral-click'] = { body: { valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://img.test/member/p1/avatar/400/a.webp', referrerRole: 'actor' } };
    expect(await cf.referralClick('ana')).toEqual({ valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://img.test/member/p1/avatar/400/a.webp', referrerRole: 'actor' });
    script['POST /billing/referral-click'] = { body: { valid: true, referrer: 'Ana Reyes', referrerPhoto: 'member/p1/avatar/400/a.webp' } };
    expect(await cf.referralClick('ana')).toEqual({ valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://media.test/pictures/member/p1/avatar/400/a.webp' });
    script['POST /billing/referral-click'] = { body: { valid: true, referrer: 'Ana Reyes' } };
    expect(await cf.referralClick('ana')).toEqual({ valid: true, referrer: 'Ana Reyes' });
    // A role with no usable photo is dropped: the outline only goes with a photo.
    script['POST /billing/referral-click'] = { body: { valid: true, referrer: 'Ana Reyes', referrerPhoto: '../x', referrerRole: 'actor' } };
    expect(await cf.referralClick('ana')).toEqual({ valid: true, referrer: 'Ana Reyes' });
  });
});

describe('the Copy my invite link check (copy_invite_link)', () => {
  it('asks the data service with the code, and passes on only on and valid', async () => {
    script['POST /billing/invite-link-check'] = { body: { on: true, valid: true, referrer: 'Ana Reyes' } };
    expect(await cf.checkInviteLink('anareyes')).toEqual({ on: true, valid: true });
    expect(calls.at(-1)).toEqual({ url: '/billing/invite-link-check', method: 'POST', body: { code: 'anareyes' } });
    script['POST /billing/invite-link-check'] = { body: { on: true, valid: false } };
    expect(await cf.checkInviteLink('T'.repeat(43))).toEqual({ on: true, valid: false });
    script['POST /billing/invite-link-check'] = { body: { on: false } };
    expect(await cf.checkInviteLink('anareyes')).toEqual({ on: false, valid: false });
  });

  it('never sends a malformed code, and an unreadable answer counts as not valid', async () => {
    expect(await cf.checkInviteLink('../etc')).toEqual({ on: true, valid: false });
    expect(await cf.checkInviteLink('a'.repeat(44))).toEqual({ on: true, valid: false });
    expect(calls).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await cf.checkInviteLink('anareyes')).toEqual({ on: true, valid: false });
  });
});
