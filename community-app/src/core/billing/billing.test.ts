/**
 * Milestone 6 in the preview: the mock billing follows the database's rules (supabase/tests/billing.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { buildViewer, joinSpace, joinState } from '@/core/api';
import { membershipStore } from '@/core/api/membershipStore';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '@/core/api/seed';
import { spaceStore } from '@/core/api/adminStore';
import { tierFor } from '@/core/membership/tiers';
import * as billing from './mockBilling';

const joseph = () => buildViewer('m-joseph');
const theo = () => buildViewer('m-theo');
const sam = () => buildViewer('m-sam');
const anyGroup = () => spaceStore.all().find((s) => s.visibility === 'private')!;
const openGroup = () => spaceStore.all().find((s) => (s.visibility === 'public' || s.visibility === 'members') && s.id !== LOUNGE_SPACE_ID)!;

describe('checkout and trials (demo)', () => {
  it('a trial gives the tier at once, only once per person; a code skips it', async () => {
    await billing.saveTierPlan(joseph(), 'talent', 14, null);
    const plan = await billing.getCheckoutPlan(theo(), 'talent');
    expect(plan.ok && plan.value.trialDays).toBe(14);
    const done = await billing.completeDemoCheckout(theo(), 'talent');
    expect(done.ok && done.value.subscription?.status).toBe('trialing');
    expect(tierFor('m-theo').id).toBe('talent');
    expect(await billing.getCheckoutPlan(theo(), 'studio')).toEqual({ ok: false, errors: ['You already have a membership. Change it from Manage billing.'] });

    // After it ends and they leave, there's no second trial.
    await billing.demoPortalAction(theo(), 'cancel');
    const summary = await billing.getBillingSummary(theo());
    expect(summary?.trialAvailable).toBe(false);
  });

  it('a failed payment keeps the tier through the grace period; paying clears it', async () => {
    await billing.completeDemoCheckout(theo(), 'filmmaker');
    const failed = await billing.demoPortalAction(theo(), 'fail-payment');
    expect(failed.ok && failed.value.subscription?.status).toBe('past_due');
    expect(failed.ok && failed.value.tier).toBe('filmmaker');
    const paid = await billing.demoPortalAction(theo(), 'pay');
    expect(paid.ok && paid.value.subscription?.graceUntil).toBeNull();
  });

  it('only the Super Admin changes plans, and a trial is off, 7, 14 or 30 days', async () => {
    expect(await billing.saveTierPlan(sam(), 'talent', 7, null)).toMatchObject({ ok: false });
    expect(await billing.saveTierPlan(joseph(), 'talent', 10 as 7, null)).toEqual({ ok: false, errors: ['A trial is off, 7, 14 or 30 days.'] });
    expect(await billing.saveTierPlan(joseph(), 'talent', 7, 'prod_123')).toMatchObject({ ok: false, errors: [expect.stringMatching(/price_/)] });
  });
});

describe('hand-set tiers', () => {
  it('win over a subscription until they end, and only the Super Admin sets them', async () => {
    await billing.completeDemoCheckout(theo(), 'storyteller');
    expect(await billing.setMemberTier(sam(), 'm-theo', 'studio', null)).toMatchObject({ ok: false });
    const set = await billing.setMemberTier(joseph(), 'm-theo', 'studio', new Date(Date.now() + 86_400_000).toISOString(), 'Instructor');
    expect(set.ok && set.value).toMatchObject({ tier: 'studio', source: 'hand' });
    expect(tierFor('m-theo').id).toBe('studio');
    const cleared = await billing.clearMemberTier(joseph(), 'm-theo');
    expect(cleared.ok && cleared.value).toMatchObject({ tier: 'storyteller', source: 'stripe' });
  });
});

describe('the Stripe keys in the preview', () => {
  it('only the Super Admin saves them; only their last 4 characters are kept', async () => {
    const sk = 'sk_test_' + 'Abc123'.repeat(5) + 'WXYZ';
    expect(await billing.saveStripeKeys(sam(), { secretKey: sk })).toMatchObject({ ok: false, errors: ['Only the Super Admin connects Stripe.'] });
    expect(await billing.saveStripeKeys(joseph(), { secretKey: 'nope' })).toMatchObject({ ok: false });
    expect(await billing.saveStripeKeys(joseph(), { publishableKey: 'pk_live_abcdefghijkl', secretKey: sk })).toEqual({ ok: false, errors: ['The keys don’t match: one is a test key and the other a live key.'] });
    const saved = await billing.saveStripeKeys(joseph(), { publishableKey: 'pk_test_abcdefghijkl', secretKey: sk, webhookSecret: 'whsec_abcdefghijklmnop' });
    expect(saved.ok && saved.value).toMatchObject({ mode: 'test', secretKeySaved: true, secretKeyHint: 'WXYZ', webhookSecretHint: 'mnop' });
    expect(JSON.stringify(window.localStorage)).not.toContain(sk);
    expect(JSON.stringify(saved)).not.toContain(sk);
    expect(await billing.getStripeStatus(sam())).toBeNull();
    const removed = await billing.removeStripeKeys(joseph());
    expect(removed.ok && removed.value.secretKeySaved).toBe(false);
  });
});

describe('discount codes', () => {
  it('only the Super Admin makes them; never the Lab or the Lounge; adds Spaces once paid, once', async () => {
    const writers = anyGroup();
    expect(await billing.createDiscountCode(sam(), { code: 'SAMS', percentOff: 10 })).toMatchObject({ ok: false });
    expect(await billing.createDiscountCode(joseph(), { code: 'LABPASS', percentOff: 100, spaceIds: [LAB_SPACE_ID] })).toMatchObject({ ok: false, errors: [expect.stringMatching(/never add anyone to Indie Film Lab/)] });
    expect(await billing.createDiscountCode(joseph(), { code: 'LOUNGE', percentOff: 10, spaceIds: [LOUNGE_SPACE_ID] })).toMatchObject({ ok: false });
    const made = await billing.createDiscountCode(joseph(), { code: 'Writers', amountOffCents: 500, maxUses: 1, spaceIds: [writers.id] });
    expect(made.ok).toBe(true);
    expect(await billing.createDiscountCode(joseph(), { code: 'writers', percentOff: 5 })).toMatchObject({ ok: false, errors: ['That code already exists.'] });

    expect(await billing.checkDiscountCode(theo(), 'WRITERS')).toMatchObject({ valid: true, addsToSpaces: 1, skipsTrial: true });
    const plan = await billing.getCheckoutPlan(theo(), 'talent', 'writers');
    expect(plan.ok && plan.value.trialDays).toBe(0);
    await billing.completeDemoCheckout(theo(), 'talent', 'writers');
    expect(membershipStore.has('m-theo', writers.id)).toBe(true);
    expect(membershipStore.has('m-theo', LAB_SPACE_ID)).toBe(false);
    expect(await billing.checkDiscountCode(buildViewer('m-maya'), 'writers')).toEqual({ valid: false, problem: 'That code has been used up.' });
  });
});

describe('referrals and Ambassadors', () => {
  it('links go to Ambassadors by default; clicks and sign-ups count; a first payment earns a pending reward; nothing else is granted', async () => {
    expect(await billing.createReferralLink(theo())).toMatchObject({ ok: false, errors: ['Referral links are for Ambassadors right now.'] });
    await billing.setAmbassador(joseph(), 'm-sam', true);
    const link = await billing.createReferralLink(sam());
    if (!link.ok || !link.value.token) throw new Error('no link');
    expect(await billing.referralClick(link.value.token)).toEqual({ valid: true, referrer: 'Sam Whitlock' });
    expect(await billing.claimReferral(sam(), link.value.token)).toMatchObject({ ok: false, errors: ['You can’t refer yourself.'] });
    expect(await billing.claimReferral(theo(), link.value.token)).toEqual({ ok: true, value: { referrer: 'Sam Whitlock' } });
    await billing.completeDemoCheckout(theo(), 'storyteller');
    const dash = await billing.getAmbassadorDashboard(sam());
    expect(dash?.link).toMatchObject({ clicks: 1, signups: 1 });
    expect(dash?.referrals).toEqual([expect.objectContaining({ name: 'Theo Marsh', paid: true })]);
    expect(dash?.rewards).toEqual([expect.objectContaining({ status: 'pending', amountCents: 999 })]);
    expect(membershipStore.has('m-sam', LAB_SPACE_ID)).toBe(false);
    // Leaving the program turns the link off.
    await billing.setAmbassador(joseph(), 'm-sam', false);
    expect(await billing.referralClick(link.value.token)).toEqual({ valid: false });
  });

  it('an Ambassador can host a group Space but never the Lab or the Lounge', async () => {
    expect(await billing.setAmbassador(joseph(), 'm-sam', true, LAB_SPACE_ID)).toMatchObject({ ok: false });
    expect(await billing.setAmbassador(joseph(), 'm-sam', true, LOUNGE_SPACE_ID)).toMatchObject({ ok: false });
  });
});

describe('Spaces that need a tier', () => {
  it('members below the tier can’t join themselves; the Super Admin sets it; never on the Lab', async () => {
    const space = openGroup();
    membershipStore.remove('m-theo', space.id);
    expect(await billing.setSpaceMinTier(sam(), space.id, 'talent')).toMatchObject({ ok: false });
    expect(await billing.setSpaceMinTier(joseph(), LAB_SPACE_ID, 'talent')).toMatchObject({ ok: false });
    await billing.setSpaceMinTier(joseph(), space.id, 'talent');
    expect(joinState(theo(), space)).toBe('needs-tier');
    expect(await joinSpace(theo(), space.id)).toMatchObject({ ok: false, errors: [expect.stringMatching(/Talent members and up/)] });
    await billing.setMemberTier(joseph(), 'm-theo', 'talent', null);
    expect(joinState(theo(), space)).toBe('can-join');
  });
});
