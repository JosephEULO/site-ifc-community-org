/**
 * Memberships and payments on the Cloudflare data service (piece 11 of App-Switch-Map.md). The data service follows the
 * rules supabaseBilling.ts relied on (the functions in 20261113100000_memberships_payments.sql, the billing row rules,
 * guard_space_tier, and the create-checkout, billing-portal, stripe-status and stripe-webhook Edge Functions) and answers
 * in the same row shapes, so these map them the way supabaseBilling.ts does and the screens get identical objects.
 *
 * Off by default, as on Supabase: until the data service's STRIPE_SECRET_KEY secret is set, checkout, the billing portal
 * and Check connection answer "Not connected yet: Stripe". The Stripe keys are the data service's own secrets, which the
 * owner sets in the Cloudflare dashboard; saving or removing keys in Admin, Billing is refused plainly by the data
 * service, and no key is ever sent from here.
 */
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockBilling';
import { call, type DataError } from '../api/cloudflareClient';
import { pictureSrc } from '../api/supabaseApi';
import type {
  AmbassadorDashboard, AmbassadorRow, InviteCountRow, BillingSettings, BillingSummary, CheckoutPlan, CodeCheck, DiscountCode, PlanId, ReferralClick, ReferralLink,
  StripeStatus, TierId, TierPlan, TrialDays,
} from './types';
import { isInviteCodeShape, type InviteLinkCheck } from './types';

export { PREVIEW_STRIPE_LABEL, previewStripeLabel, ADMIN_ONLY } from './mockBilling';

type Answer<T> = { ok: true; value: T } | { ok: false; error: DataError };
const id = (s: string) => encodeURIComponent(s);
const refused = <T>(r: { ok: false; error: DataError }): WriteResult<T> => ({ ok: false, errors: r.error.errors });
const result = <T>(r: Answer<T>): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : refused(r));
const member = (viewer: { member: { id: string } | null } | null | undefined) => Boolean(viewer?.member);

// The same row mappings supabaseBilling.ts uses -------------------------------------------------------------------------

interface PlanRow { tier: PlanId; price_cents: number; trial_days: TrialDays; stripe_price_id: string | null }
const toPlan = (p: PlanRow): TierPlan => ({ tier: p.tier, priceCents: p.price_cents, trialDays: p.trial_days, stripePriceId: p.stripe_price_id });

interface SettingsRow { grace_days: number; referral_links_for: BillingSettings['referralLinksFor']; referral_reward_kind: BillingSettings['referralRewardKind']; referral_reward_cents: number; referral_window_days: number }
const toSettings = (s: SettingsRow): BillingSettings => ({
  graceDays: s.grace_days, referralLinksFor: s.referral_links_for, referralRewardKind: s.referral_reward_kind, referralRewardCents: s.referral_reward_cents, referralWindowDays: s.referral_window_days,
});

interface CodeRow { id: string; code: string; percent_off: number | null; amount_off_cents: number | null; ends_at: string | null; max_uses: number | null; use_count: number; space_ids: string[]; stripe_promotion_code_id: string | null; active: boolean; created_at: string }
const toCode = (c: CodeRow): DiscountCode => ({
  id: c.id, code: c.code, percentOff: c.percent_off, amountOffCents: c.amount_off_cents, endsAt: c.ends_at, maxUses: c.max_uses, useCount: c.use_count,
  spaceIds: c.space_ids ?? [], stripePromotionCodeId: c.stripe_promotion_code_id, active: c.active, createdAt: c.created_at,
});

// Summary, plans and settings -------------------------------------------------------------------------------------------

export const getBillingSummary: typeof Mock.getBillingSummary = async (viewer, memberId) => {
  if (!member(viewer)) return null;
  const r = await call<BillingSummary>(`/billing/summary${memberId ? `?member=${id(memberId)}` : ''}`);
  return r.ok ? r.value : null;
};

export const getTierPlans: typeof Mock.getTierPlans = async () => {
  const r = await call<PlanRow[]>('/billing/plans');
  return r.ok && Array.isArray(r.value) ? r.value.map(toPlan) : [];
};

export const saveTierPlan: typeof Mock.saveTierPlan = async (_viewer, tier, trialDays, stripePriceId) => {
  const r = await call<PlanRow>(`/billing/plans/${id(tier)}`, { body: { trial_days: trialDays, stripe_price_id: stripePriceId } });
  return r.ok ? { ok: true, value: toPlan(r.value) } : refused(r);
};

export const getBillingSettings: typeof Mock.getBillingSettings = async (viewer) => {
  if (!member(viewer)) return null;
  const r = await call<SettingsRow | null>('/billing/settings');
  return r.ok && r.value ? toSettings(r.value) : null;
};

export const saveBillingSettings: typeof Mock.saveBillingSettings = async (_viewer, s) => {
  const r = await call<SettingsRow>('/billing/settings', { body: {
    grace_days: s.graceDays, referral_links_for: s.referralLinksFor, referral_reward_kind: s.referralRewardKind, referral_reward_cents: s.referralRewardCents, referral_window_days: s.referralWindowDays,
  } });
  return r.ok ? { ok: true, value: toSettings(r.value) } : refused(r);
};

// The Stripe connection -------------------------------------------------------------------------------------------------

export const getStripeStatus: typeof Mock.getStripeStatus = async (viewer) => {
  if (!member(viewer)) return null;
  const r = await call<StripeStatus>('/billing/stripe');
  return r.ok ? r.value : null;
};

/** Refused by the data service: the keys are its own secrets, set in the Cloudflare dashboard. No key leaves this browser. */
export const saveStripeKeys: typeof Mock.saveStripeKeys = async () => result(await call<StripeStatus>('/billing/stripe/keys', { body: {} }));

export const removeStripeKeys: typeof Mock.removeStripeKeys = async () => result(await call<StripeStatus>('/billing/stripe/keys/remove', { body: {} }));

export const checkStripeConnection: typeof Mock.checkStripeConnection = async () => result(await call<StripeStatus>('/billing/stripe/check', { body: {} }));

// Discount codes --------------------------------------------------------------------------------------------------------

export const checkDiscountCode: typeof Mock.checkDiscountCode = async (_viewer, code) => {
  const r = await call<CodeCheck>('/billing/codes/check', { body: { code } });
  return r.ok ? r.value : { valid: false, problem: r.error.errors[0] ?? 'That code isn’t valid.' };
};

export const listDiscountCodes: typeof Mock.listDiscountCodes = async (viewer) => {
  if (!member(viewer)) return null;
  const r = await call<CodeRow[]>('/billing/codes');
  return r.ok && Array.isArray(r.value) ? r.value.map(toCode) : null;
};

export const createDiscountCode: typeof Mock.createDiscountCode = async (_viewer, input) => {
  const r = await call<CodeRow>('/billing/codes', { body: {
    code: input.code, percent_off: input.percentOff ?? null, amount_off_cents: input.amountOffCents ?? null, ends_at: input.endsAt || null,
    max_uses: input.maxUses ?? null, space_ids: input.spaceIds ?? [], stripe_promotion_code_id: input.stripePromotionCodeId || null,
  } });
  return r.ok ? { ok: true, value: toCode(r.value) } : refused(r);
};

export const setDiscountCodeActive: typeof Mock.setDiscountCodeActive = async (_viewer, codeId, active) => {
  const r = await call<CodeRow>(`/billing/codes/${id(codeId)}/active`, { body: { active } });
  return r.ok ? { ok: true, value: toCode(r.value) } : refused(r);
};

// Checkout and the billing portal ---------------------------------------------------------------------------------------

export const getCheckoutPlan: typeof Mock.getCheckoutPlan = async (_viewer, tier, code) => {
  const r = await call<CheckoutPlan>('/billing/checkout-plan', { body: { tier, code: code?.trim() || null } });
  return r.ok ? { ok: true, value: { tier: r.value.tier, priceCents: r.value.priceCents, trialDays: r.value.trialDays, code: r.value.code, ready: r.value.ready } } : refused(r);
};

export const startCheckout: typeof Mock.startCheckout = async (viewer, tier, code, shownCents) => {
  const plan = await getCheckoutPlan(viewer, tier, code);
  if (!plan.ok) return plan;
  // The data service opens checkout only if the price the member was shown is the price now.
  const r = await call<{ url: string }>('/billing/checkout', { body: { tier, code: code?.trim() || null, price_cents: shownCents ?? plan.value.priceCents } });
  return r.ok ? { ok: true, value: { kind: 'redirect', url: r.value.url } } : refused(r);
};

export const completeDemoCheckout: typeof Mock.completeDemoCheckout = async () => ({ ok: false, errors: ['On the live site, payments go through Stripe.'] });

export const openBillingPortal: typeof Mock.openBillingPortal = async () => {
  const r = await call<{ url: string }>('/billing/portal', { body: {} });
  return r.ok ? { ok: true, value: { kind: 'redirect', url: r.value.url } } : refused(r);
};

export const demoPortalAction: typeof Mock.demoPortalAction = async () => ({ ok: false, errors: ['On the live site, Manage billing opens Stripe.'] });

// Hand-set tiers --------------------------------------------------------------------------------------------------------

async function summaryAfter(viewer: Parameters<typeof Mock.getBillingSummary>[0], memberId: string): Promise<WriteResult<BillingSummary>> {
  const s = await getBillingSummary(viewer, memberId);
  return s ? { ok: true, value: s } : { ok: false, errors: ['Saved, but the new tier couldn’t be read back.'] };
}

export const setMemberTier: typeof Mock.setMemberTier = async (viewer, memberId, tier, endsAt, note = '') => {
  const r = await call(`/billing/members/${id(memberId)}/tier`, { body: { tier, ends_at: endsAt, note } });
  return r.ok ? summaryAfter(viewer, memberId) : refused(r);
};

export const clearMemberTier: typeof Mock.clearMemberTier = async (viewer, memberId) => {
  const r = await call(`/billing/members/${id(memberId)}/tier/clear`, { body: {} });
  return r.ok ? summaryAfter(viewer, memberId) : refused(r);
};

// Ambassadors and referral links ----------------------------------------------------------------------------------------

type AmbassadorDbRow = { profile_id: string; space_id: string | null; added_at: string; profiles: { display_name: string; handle: string } | null };

export const listAmbassadors: typeof Mock.listAmbassadors = async () => {
  const r = await call<AmbassadorDbRow[]>('/billing/ambassadors');
  if (!r.ok || !Array.isArray(r.value)) return null;
  return r.value
    .map((a): AmbassadorRow => ({ memberId: a.profile_id, name: a.profiles?.display_name ?? 'Deleted member', handle: a.profiles?.handle ?? '', spaceId: a.space_id, addedAt: a.added_at }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const setAmbassador: typeof Mock.setAmbassador = async (_viewer, memberId, on, spaceId = null) => {
  const r = await call('/billing/ambassadors', { body: { member: memberId, on_program: on, space: spaceId } });
  return r.ok ? { ok: true, value: true } : refused(r);
};

/** Never rejects: false when it can't be read. */
export const isAmbassador: typeof Mock.isAmbassador = async (memberId) => {
  const r = await call<boolean>(`/billing/ambassadors/${id(memberId)}`);
  return r.ok && r.value === true;
};

export const getMyReferralLink: typeof Mock.getMyReferralLink = async (viewer) => {
  if (!member(viewer)) return null;
  const r = await call<ReferralLink | null>('/billing/referral-link');
  return r.ok ? r.value : null;
};

export const createReferralLink: typeof Mock.createReferralLink = async () => result(await call<ReferralLink>('/billing/referral-link', { body: {} }));

export const revokeReferralLink: typeof Mock.revokeReferralLink = async () => {
  const r = await call('/billing/referral-link/revoke', { body: {} });
  return r.ok ? { ok: true, value: true } : refused(r);
};

/** The "Copy my invite link" page's check (copy_invite_link). Never rejects: an unreadable answer counts as a link that isn't
 *  working. A malformed code isn't sent at all. */
export const checkInviteLink = async (code: string): Promise<InviteLinkCheck> => {
  if (!isInviteCodeShape(code)) return { on: true, valid: false };
  const r = await call<{ on?: unknown; valid?: unknown }>('/billing/invite-link-check', { body: { code } });
  if (!r.ok || !r.value) return { on: true, valid: false };
  return { on: r.value.on === true, valid: r.value.on === true && r.value.valid === true };
};

/** Never rejects: an unreadable answer counts as a link that isn't working. */
export const referralClick = async (token: string): Promise<ReferralClick> => {
  const r = await call<ReferralClick>('/billing/referral-click', { body: { token } });
  if (!r.ok || !r.value) return { valid: false };
  // invite_page_welcome: the inviter's photo comes as an https address, or as a picture path this site's media settings
  // turn into one (the data service doesn't know the media address).
  // The primary role id (for the avatar's role-colour outline) only goes with a photo.
  const { referrerPhoto, referrerRole, ...rest } = r.value;
  const safePath = (p: string) => /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(p) && !p.includes('..');
  const photo = typeof referrerPhoto !== 'string' ? undefined
    : /^https:\/\//.test(referrerPhoto) ? referrerPhoto
    : safePath(referrerPhoto) ? pictureSrc({ path: referrerPhoto }) : undefined;
  if (!photo) return rest;
  return { ...rest, referrerPhoto: photo, ...(typeof referrerRole === 'string' ? { referrerRole } : {}) };
};

export const claimReferral: typeof Mock.claimReferral = async (_viewer, token) => result(await call<{ referrer: string }>('/billing/referral-claim', { body: { token } }));

export const getAmbassadorDashboard: typeof Mock.getAmbassadorDashboard = async (viewer, memberId) => {
  if (!member(viewer)) return null;
  const r = await call<AmbassadorDashboard>(`/billing/ambassador-dashboard${memberId ? `?member=${id(memberId)}` : ''}`);
  return r.ok ? r.value : null;
};

/** null while invite_request_credit is off, or for anyone but the Super Admin. */
export const getInviteCounts: typeof Mock.getInviteCounts = async (viewer) => {
  if (!member(viewer)) return null;
  const r = await call<{ on: boolean; members?: InviteCountRow[] }>('/billing/invite-counts');
  return r.ok && r.value?.on && Array.isArray(r.value.members) ? r.value.members : null;
};

// A Space's tier --------------------------------------------------------------------------------------------------------

const minTierCache = new Map<string, TierId | null>();

/** Synchronous, from what loadSpaceMinTier last read. */
export const getSpaceMinTier: typeof Mock.getSpaceMinTier = (spaceId) => minTierCache.get(spaceId) ?? null;

export async function loadSpaceMinTier(spaceId: string): Promise<TierId | null> {
  const r = await call<TierId | null>(`/billing/spaces/${id(spaceId)}/min-tier`);
  const tier = r.ok ? r.value ?? null : null;
  minTierCache.set(spaceId, tier);
  return tier;
}

export const setSpaceMinTier: typeof Mock.setSpaceMinTier = async (_viewer, spaceId, tier) => {
  const r = await call<TierId | null>(`/billing/spaces/${id(spaceId)}/min-tier`, { body: { tier: tier && tier !== 'community' ? tier : null } });
  if (!r.ok) return refused(r);
  return { ok: true, value: await loadSpaceMinTier(spaceId) };
};

export const refreshDemoTiers: typeof Mock.refreshDemoTiers = () => { /* the data service works tiers out live */ };
export const resetDemoBilling: typeof Mock.resetDemoBilling = () => { /* nothing to reset on the live site */ };

// The webhook address in Admin, Billing ---------------------------------------------------------------------------------

/**
 * The Stripe webhook address when the app runs on the Cloudflare data service (VITE_BACKEND=cloudflare): the data
 * service's own /stripe-webhook (VITE_DATA_URL), because that is where the billing records live. There is no address to
 * switch back to from there (the Supabase function writes to Supabase's records), so fallback is null. Any other
 * backend: null here, and index.ts keeps its own choice (Supabase, or the functions Worker when switched).
 */
export function dataServiceWebhookUrls(env: Record<string, unknown> = import.meta.env): { active: string; fallback: null; onCloudflare: true } | null {
  const str = (k: string) => (typeof env[k] === 'string' ? (env[k] as string).trim().replace(/\/+$/, '') : '');
  const data = str('VITE_DATA_URL');
  if (str('VITE_BACKEND') !== 'cloudflare' || !/^https:\/\//.test(data)) return null;
  return { active: `${data}/stripe-webhook`, fallback: null, onCloudflare: true };
}
