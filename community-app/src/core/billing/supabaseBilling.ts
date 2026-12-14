/**
 * Memberships and payments on Supabase (milestone 6). The database decides every rule; these only call its
 * functions (supabase/migrations/20261113100000_memberships_payments.sql) and the Edge Functions that talk to
 * Stripe. The Stripe secret key and webhook signing secret are sent once, to save_stripe_keys(), and never read
 * back: the dashboard only ever gets their last 4 characters.
 */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type {
  AmbassadorDashboard, AmbassadorRow, InviteCountRow, BillingSettings, BillingSummary, CheckoutPlan, CheckoutStart, CodeCheck, DiscountCode,
  NewDiscountCode, PaidTierId, ReferralClick, ReferralLink, StripeKeysInput, StripeStatus, TierId, TierPlan, TrialDays,
} from './types';
import { isInviteCodeShape, type InviteLinkCheck } from './types';
import type { DemoPortalAction } from './mockBilling';

export { PREVIEW_STRIPE_LABEL, previewStripeLabel, ADMIN_ONLY } from './mockBilling';

const err = <T,>(e: { message?: string } | null | undefined, fallback = 'That didn’t work. Try again.'): WriteResult<T> =>
  ({ ok: false, errors: [(e?.message ?? fallback).replace(/^Please fix: /, '')] });

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<WriteResult<T>> {
  const { data, error } = await supabase().rpc(name, args);
  return error ? err<T>(error) : { ok: true, value: data as T };
}

/** An Edge Function's answer; a 503 means Stripe isn't connected yet. */
async function invoke<T>(name: string, body: Record<string, unknown> = {}): Promise<WriteResult<T>> {
  const { data, error } = await supabase().functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') message = ((await ctx.json()) as { error?: string }).error ?? message;
    } catch { /* keep the generic message */ }
    return { ok: false, errors: [message] };
  }
  return { ok: true, value: data as T };
}

export async function getBillingSummary(_viewer: Viewer, memberId?: string): Promise<BillingSummary | null> {
  const r = await rpc<BillingSummary>('billing_summary', memberId ? { member: memberId } : {});
  return r.ok ? r.value : null;
}

interface PlanRow { tier: PaidTierId; price_cents: number; trial_days: TrialDays; stripe_price_id: string | null }

export async function getTierPlans(): Promise<TierPlan[]> {
  const { data } = await supabase().from('tier_plans').select('tier, price_cents, trial_days, stripe_price_id').order('price_cents');
  return ((data ?? []) as PlanRow[]).map((p) => ({ tier: p.tier, priceCents: p.price_cents, trialDays: p.trial_days, stripePriceId: p.stripe_price_id }));
}

export async function saveTierPlan(_viewer: Viewer, tier: PaidTierId, trialDays: TrialDays, stripePriceId: string | null): Promise<WriteResult<TierPlan>> {
  const r = await rpc<PlanRow>('save_tier_plan', { tier, trial_days: trialDays, stripe_price_id: stripePriceId });
  return r.ok ? { ok: true, value: { tier: r.value.tier, priceCents: r.value.price_cents, trialDays: r.value.trial_days, stripePriceId: r.value.stripe_price_id } } : r;
}

interface SettingsRow { grace_days: number; referral_links_for: BillingSettings['referralLinksFor']; referral_reward_kind: BillingSettings['referralRewardKind']; referral_reward_cents: number; referral_window_days: number }
const toSettings = (s: SettingsRow): BillingSettings => ({
  graceDays: s.grace_days, referralLinksFor: s.referral_links_for, referralRewardKind: s.referral_reward_kind, referralRewardCents: s.referral_reward_cents, referralWindowDays: s.referral_window_days,
});

export async function getBillingSettings(_viewer: Viewer): Promise<BillingSettings | null> {
  const { data } = await supabase().from('billing_settings').select('grace_days, referral_links_for, referral_reward_kind, referral_reward_cents, referral_window_days').maybeSingle<SettingsRow>();
  return data ? toSettings(data) : null;
}

export async function saveBillingSettings(_viewer: Viewer, s: BillingSettings): Promise<WriteResult<BillingSettings>> {
  const r = await rpc<SettingsRow>('save_billing_settings', {
    grace_days: s.graceDays, referral_links_for: s.referralLinksFor, referral_reward_kind: s.referralRewardKind, referral_reward_cents: s.referralRewardCents, referral_window_days: s.referralWindowDays,
  });
  return r.ok ? { ok: true, value: toSettings(r.value) } : r;
}

export async function getStripeStatus(_viewer: Viewer): Promise<StripeStatus | null> {
  const r = await rpc<StripeStatus>('stripe_status');
  return r.ok ? r.value : null;
}

export function saveStripeKeys(_viewer: Viewer, input: StripeKeysInput): Promise<WriteResult<StripeStatus>> {
  return rpc<StripeStatus>('save_stripe_keys', {
    publishable_key: input.publishableKey?.trim() || null, secret_key: input.secretKey?.trim() || null, webhook_secret: input.webhookSecret?.trim() || null,
  });
}

export function removeStripeKeys(_viewer: Viewer): Promise<WriteResult<StripeStatus>> {
  return rpc<StripeStatus>('remove_stripe_keys');
}

export function checkStripeConnection(_viewer: Viewer): Promise<WriteResult<StripeStatus>> {
  return invoke<StripeStatus>('stripe-status');
}

export async function checkDiscountCode(_viewer: Viewer, code: string): Promise<CodeCheck> {
  const r = await rpc<CodeCheck>('check_discount_code', { code });
  return r.ok ? r.value : { valid: false, problem: r.errors[0] ?? 'That code isn’t valid.' };
}

interface CodeRow { id: string; code: string; percent_off: number | null; amount_off_cents: number | null; ends_at: string | null; max_uses: number | null; use_count: number; space_ids: string[]; stripe_promotion_code_id: string | null; active: boolean; created_at: string }
const toCode = (c: CodeRow): DiscountCode => ({
  id: c.id, code: c.code, percentOff: c.percent_off, amountOffCents: c.amount_off_cents, endsAt: c.ends_at, maxUses: c.max_uses, useCount: c.use_count,
  spaceIds: c.space_ids ?? [], stripePromotionCodeId: c.stripe_promotion_code_id, active: c.active, createdAt: c.created_at,
});

export async function listDiscountCodes(_viewer: Viewer): Promise<DiscountCode[] | null> {
  const { data, error } = await supabase().from('discount_codes').select('*').order('created_at', { ascending: false });
  return error ? null : ((data ?? []) as CodeRow[]).map(toCode);
}

export async function createDiscountCode(_viewer: Viewer, input: NewDiscountCode): Promise<WriteResult<DiscountCode>> {
  const r = await rpc<CodeRow>('create_discount_code', {
    code: input.code, percent_off: input.percentOff ?? null, amount_off_cents: input.amountOffCents ?? null, ends_at: input.endsAt || null,
    max_uses: input.maxUses ?? null, space_ids: input.spaceIds ?? [], stripe_promotion_code_id: input.stripePromotionCodeId || null,
  });
  return r.ok ? { ok: true, value: toCode(r.value) } : r;
}

export async function setDiscountCodeActive(_viewer: Viewer, id: string, active: boolean): Promise<WriteResult<DiscountCode>> {
  const r = await rpc<CodeRow>('set_discount_code_active', { code_id: id, active });
  return r.ok ? { ok: true, value: toCode(r.value) } : r;
}

export async function getCheckoutPlan(_viewer: Viewer, tier: TierId, code?: string | null): Promise<WriteResult<CheckoutPlan>> {
  const r = await rpc<CheckoutPlan>('checkout_plan', { tier, code: code?.trim() || null });
  return r.ok ? { ok: true, value: { tier: r.value.tier, priceCents: r.value.priceCents, trialDays: r.value.trialDays, code: r.value.code, ready: r.value.ready } } : r;
}

export async function startCheckout(viewer: Viewer, tier: TierId, code?: string | null): Promise<WriteResult<CheckoutStart>> {
  const plan = await getCheckoutPlan(viewer, tier, code);
  if (!plan.ok) return plan;
  const r = await invoke<{ url: string }>('create-checkout', { tier, code: code?.trim() || null });
  return r.ok ? { ok: true, value: { kind: 'redirect', url: r.value.url } } : r;
}

export async function completeDemoCheckout(): Promise<WriteResult<BillingSummary>> {
  return { ok: false, errors: ['On the live site, payments go through Stripe.'] };
}

export async function openBillingPortal(_viewer: Viewer): Promise<WriteResult<{ kind: 'demo' } | { kind: 'redirect'; url: string }>> {
  const r = await invoke<{ url: string }>('billing-portal');
  return r.ok ? { ok: true, value: { kind: 'redirect', url: r.value.url } } : r;
}

export async function demoPortalAction(_viewer: Viewer, _action: DemoPortalAction): Promise<WriteResult<BillingSummary>> {
  return { ok: false, errors: ['On the live site, Manage billing opens Stripe.'] };
}

export async function setMemberTier(_viewer: Viewer, memberId: string, tier: TierId, endsAt: string | null, note = ''): Promise<WriteResult<BillingSummary>> {
  const r = await rpc('set_member_tier', { member: memberId, tier, ends_at: endsAt, note });
  if (!r.ok) return r;
  const s = await getBillingSummary(_viewer, memberId);
  return s ? { ok: true, value: s } : err({ message: 'Saved, but the new tier couldn’t be read back.' });
}

export async function clearMemberTier(_viewer: Viewer, memberId: string): Promise<WriteResult<BillingSummary>> {
  const r = await rpc('clear_member_tier', { member: memberId });
  if (!r.ok) return r;
  const s = await getBillingSummary(_viewer, memberId);
  return s ? { ok: true, value: s } : err({ message: 'Saved, but the new tier couldn’t be read back.' });
}

export async function listAmbassadors(_viewer: Viewer): Promise<AmbassadorRow[] | null> {
  const { data, error } = await supabase().from('ambassadors').select('profile_id, space_id, added_at, profiles!ambassadors_profile_id_fkey(display_name, handle)');
  if (error) return null;
  return ((data ?? []) as unknown as { profile_id: string; space_id: string | null; added_at: string; profiles: { display_name: string; handle: string } | null }[])
    .map((a) => ({ memberId: a.profile_id, name: a.profiles?.display_name ?? 'Deleted member', handle: a.profiles?.handle ?? '', spaceId: a.space_id, addedAt: a.added_at }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function setAmbassador(_viewer: Viewer, memberId: string, on: boolean, spaceId: string | null = null): Promise<WriteResult<true>> {
  const r = await rpc('set_ambassador', { member: memberId, on_program: on, space: spaceId });
  return r.ok ? { ok: true, value: true } : r;
}

export async function isAmbassador(memberId: string): Promise<boolean> {
  const { data } = await supabase().from('ambassadors').select('profile_id').eq('profile_id', memberId).maybeSingle();
  return !!data;
}

export async function getMyReferralLink(_viewer: Viewer): Promise<ReferralLink | null> {
  const r = await rpc<ReferralLink | null>('my_referral_link');
  return r.ok ? r.value : null;
}

export function createReferralLink(_viewer: Viewer): Promise<WriteResult<ReferralLink>> {
  return rpc<ReferralLink>('create_referral_link');
}

export async function revokeReferralLink(_viewer: Viewer): Promise<WriteResult<true>> {
  const r = await rpc('revoke_referral_link');
  return r.ok ? { ok: true, value: true } : r;
}

/** Supabase has no check that leaves the click count alone (referral_click counts one), so there the "Copy my invite link"
 *  page checks the code's shape only. */
export async function checkInviteLink(code: string): Promise<InviteLinkCheck> {
  return { on: true, valid: isInviteCodeShape(code) };
}

/** Supabase's referral_click has no photo: the invite page shows the warm headline without one there. */
export async function referralClick(token: string): Promise<ReferralClick> {
  const r = await rpc<{ valid: boolean; referrer?: string }>('referral_click', { token });
  return r.ok ? r.value : { valid: false };
}

export function claimReferral(_viewer: Viewer, token: string): Promise<WriteResult<{ referrer: string }>> {
  return rpc<{ referrer: string }>('claim_referral', { token });
}

export async function getAmbassadorDashboard(_viewer: Viewer, memberId?: string): Promise<AmbassadorDashboard | null> {
  const r = await rpc<AmbassadorDashboard>('ambassador_dashboard', memberId ? { member: memberId } : {});
  return r.ok ? r.value : null;
}

/** Invite requests are counted by the Cloudflare data service only. */
export async function getInviteCounts(_viewer: Viewer): Promise<InviteCountRow[] | null> {
  return null;
}

const minTierCache = new Map<string, TierId | null>();

export function getSpaceMinTier(spaceId: string): TierId | null {
  return minTierCache.get(spaceId) ?? null;
}

export async function loadSpaceMinTier(spaceId: string): Promise<TierId | null> {
  const { data } = await supabase().from('spaces').select('min_tier').eq('id', spaceId).maybeSingle<{ min_tier: TierId | null }>();
  minTierCache.set(spaceId, data?.min_tier ?? null);
  return data?.min_tier ?? null;
}

export async function setSpaceMinTier(_viewer: Viewer, spaceId: string, tier: TierId | null): Promise<WriteResult<TierId | null>> {
  const { error } = await supabase().from('spaces').update({ min_tier: tier && tier !== 'community' ? tier : null }).eq('id', spaceId);
  if (error) return err(error);
  return { ok: true, value: await loadSpaceMinTier(spaceId) };
}

export function refreshDemoTiers() { /* the database works tiers out live */ }
export function resetDemoBilling() { /* nothing to reset on the live site */ }
