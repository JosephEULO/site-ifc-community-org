/**
 * MOCK BILLING: memberships and payments for the claude.ai preview. Nothing is charged and nothing leaves the
 * browser. It follows the same rules as the database (supabase/migrations/20261113100000_memberships_payments.sql):
 * a tier comes from Stripe or the Super Admin's hand, one trial per person, a code skips the trial, codes and
 * referrals never open Indie Film Lab, and only the Super Admin changes plans, codes, Ambassadors or the Stripe keys.
 *
 * Stripe keys: the preview never keeps them. Saving shows only their last 4 characters, as the live dashboard
 * does; the values themselves are dropped straight away. Checkout and the billing portal show a demo instead of
 * Stripe's pages.
 */
import { store } from '../api/store';
import { membershipStore } from '../api/membershipStore';
import { adminStore, spaceStore } from '../api/adminStore';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '../api/seed';
import { isSuperAdmin } from '../permissions';
import { editedLevelPrice, withLevelNames } from '../membership/levelWords';
import { assignPlanExtras, assignTier, baseTierFor, isTierId, levelOfPlan, NOT_AVAILABLE_PLANS, tierFor, tierRank, TALENT_CREATOR_PLAN } from '../membership/tiers';
import { spaceTierStore } from './spaceTiers';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { discountWords, money, tierName } from './format';
import { t } from '@/core/i18n';
import type {
  AmbassadorDashboard, AmbassadorRow, InviteCountRow, BillingSettings, BillingSummary, CheckoutPlan, CheckoutStart, CodeCheck, DiscountCode,
  NewDiscountCode, PlanId, ReferralLink, StripeKeysInput, StripeStatus, SubscriptionInfo, TierId, TierPlan, TrialDays,
} from './types';
import { isInviteCodeShape, type InviteLinkCheck } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 160;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

export const PREVIEW_STRIPE_LABEL = 'Preview: nothing is charged. On the live site this opens Stripe.';
/** PREVIEW_STRIPE_LABEL in the member's language, for screens. */
export const previewStripeLabel = () => t('core:Billing.previewStripe');
export const ADMIN_ONLY = 'Only the Super Admin can do that.';

interface Grant { tier: TierId; endsAt: string | null; note: string }
interface StoredLink { id: string; token: string; tokenHint: string; shortCode?: string | null; createdAt: string; clicks: number; signups: number; revoked: boolean }
interface Referral { referredId: string; referrerId: string; joinedAt: string; firstPaidAt: string | null }
interface Reward { referralId: string; referrerId: string; kind: 'credit' | 'discount'; amountCents: number; status: 'pending' | 'applied' | 'void'; createdAt: string }

interface State {
  plans: Record<PlanId, Omit<TierPlan, 'tier'>>;
  settings: BillingSettings;
  stripe: StripeStatus;
  subs: Record<string, SubscriptionInfo>;
  grants: Record<string, Grant>;
  trialUsed: Record<string, true>;
  codes: DiscountCode[];
  codeUses: { codeId: string; memberId: string; at: string; spacesAdded: string[] }[];
  ambassadors: Record<string, { spaceId: string | null; addedAt: string }>;
  links: Record<string, StoredLink[]>;
  referrals: Referral[];
  rewards: Reward[];
  /** invite_request_credit: one per sign-up card that came through a member's link. */
  inviteRequests: { referrerId: string; at: string }[];
}

const KEY = 'ifc-demo-billing-v1';

function fresh(): State {
  return {
    plans: {
      storyteller: { priceCents: 999, trialDays: 0, stripePriceId: null },
      talent: { priceCents: 1999, trialDays: 0, stripePriceId: null },
      filmmaker: { priceCents: 2999, trialDays: 0, stripePriceId: null },
      // PLUS-002 (owner, Dec 22, 2026): Collective+ Talent & Creator, a path at $39.99 (level Creator, with Talent added).
      talent_creator: { priceCents: 3999, trialDays: 0, stripePriceId: null },
      studio: { priceCents: 4999, trialDays: 0, stripePriceId: null },
    },
    // Placeholders until Joey decides (plan 2l, decisions 5 and 6).
    settings: { graceDays: 7, referralLinksFor: 'ambassadors', referralRewardKind: 'credit', referralRewardCents: 999, referralWindowDays: 30 },
    stripe: { mode: null, publishableKey: null, secretKeySaved: false, secretKeyHint: null, webhookSecretSaved: false, webhookSecretHint: null, connectedAt: null, checkedAt: null, checkOk: null, checkMessage: null, lastEventAt: null },
    subs: {}, grants: {}, trialUsed: {}, codes: [], codeUses: [], ambassadors: {}, links: {}, referrals: [], rewards: [], inviteRequests: [],
  };
}

function load(): State {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<State>;
      // A browser that saved the plans before Talent & Creator existed gets it added.
      return { ...fresh(), ...saved, plans: { ...fresh().plans, ...(saved.plans ?? {}) } };
    }
  } catch { /* ignore */ }
  return fresh();
}

let state = load();
function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

export function resetDemoBilling() {
  state = fresh();
  spaceTierStore.reset();
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${++seq}`;
const isAdmin = (v: Viewer) => isSuperAdmin(v);
const nameOf = (id: string) => store.byId(id)?.displayName ?? 'a member';
const log = (actorId: string | undefined, summary: string, detail?: string) =>
  adminStore.log({ actorId: actorId ?? 'system', area: 'billing', summary, detail });

// Working out a tier -------------------------------------------------------------------------------------------------

function subGivesAccess(s: SubscriptionInfo | undefined, now = Date.now()): boolean {
  if (!s) return false;
  if (s.status === 'trialing' || s.status === 'active') return true;
  if (s.status === 'past_due') return !!s.graceUntil && Date.parse(s.graceUntil) > now;
  if (s.status === 'canceled') return !!s.currentPeriodEnd && Date.parse(s.currentPeriodEnd) > now;
  return false;
}

function grantActive(g: Grant | undefined, now = Date.now()): boolean {
  return !!g && (!g.endsAt || Date.parse(g.endsAt) > now);
}

/** Same rule as private.effective_tier(): hand-set until it ends, else a paying subscription, else free. */
export function effectiveTier(memberId: string): TierId {
  const g = state.grants[memberId];
  const s = state.subs[memberId];
  if (!g && !s) return tierFor(memberId).id;
  if (grantActive(g)) return g!.tier;
  if (subGivesAccess(s)) return s!.tier;
  return 'community';
}

/** The plan whose subscription decides the member's level right now (none while a hand-set level is in force). */
function paidPlanOf(memberId: string): PlanId | null {
  const s = state.subs[memberId];
  if (grantActive(state.grants[memberId]) || !subGivesAccess(s)) return null;
  return s!.plan ?? s!.tier;
}

/** Talent, for a member whose paid path is Collective+ Talent & Creator (the data Worker's collectivePlus.js planExtras). */
function syncExtras(memberId: string) {
  assignPlanExtras(memberId, paidPlanOf(memberId) === TALENT_CREATOR_PLAN ? ['talent'] : []);
}

function sync(memberId: string) {
  if (state.grants[memberId] || state.subs[memberId]) assignTier(memberId, effectiveTier(memberId));
  syncExtras(memberId);
  save();
}

/** Keeps demo tiers in step once a hand-set tier, a trial, a paid period or a grace period ends. */
export function refreshDemoTiers() {
  for (const id of new Set([...Object.keys(state.grants), ...Object.keys(state.subs)])) {
    if (baseTierFor(id).id !== effectiveTier(id)) assignTier(id, effectiveTier(id));
    syncExtras(id);
  }
}

function summaryFor(memberId: string): BillingSummary {
  refreshDemoTiers();
  const g = state.grants[memberId];
  const s = state.subs[memberId] ?? null;
  const tier = effectiveTier(memberId);
  // Demo accounts with a tier and no billing rows count as set by hand (like a tier on a profile).
  const source = grantActive(g) ? 'hand' : subGivesAccess(s ?? undefined) ? 'stripe' : !g && !s && tier !== 'community' ? 'hand' : 'free';
  const isAmb = !!state.ambassadors[memberId];
  return {
    tier, source,
    handTier: g ? { tier: g.tier, endsAt: g.endsAt, note: g.note } : null,
    subscription: s,
    trialAvailable: !state.trialUsed[memberId] && !s,
    billingConnected: state.stripe.secretKeySaved,
    isAmbassador: isAmb,
    canHaveReferralLink: state.settings.referralLinksFor === 'everyone' || isAmb,
  };
}

export function getBillingSummary(viewer: Viewer, memberId?: string): Promise<BillingSummary | null> {
  if (!viewer.member) return delay(null);
  const who = memberId ?? viewer.member.id;
  if (who !== viewer.member.id && !isAdmin(viewer)) return delay(null);
  return delay(summaryFor(who));
}

// Plans and settings -------------------------------------------------------------------------------------------------

/** What a new sign-up pays now: the Super Admin's edited price while the Member levels editor is on, else the plan's own. */
const priceNow = (tier: PlanId): number => editedLevelPrice(tier) ?? state.plans[tier].priceCents;

export function getTierPlans(): Promise<TierPlan[]> {
  return delay((Object.entries(state.plans) as [PlanId, Omit<TierPlan, 'tier'>][]).map(([tier, p]) => ({ tier, ...p, priceCents: priceNow(tier) })).sort((a, b) => a.priceCents - b.priceCents));
}

export function saveTierPlan(viewer: Viewer, tier: PlanId, trialDays: TrialDays, stripePriceId: string | null): Promise<WriteResult<TierPlan>> {
  if (!isAdmin(viewer)) return fail(ADMIN_ONLY);
  const plan = state.plans[tier];
  if (!plan) return fail('The free tier has no plan.');
  if (![0, 7, 14, 30].includes(trialDays)) return fail('A trial is off, 7, 14 or 30 days.');
  const price = stripePriceId?.trim() || null;
  if (price && !/^price_[A-Za-z0-9]{6,100}$/.test(price)) return fail('A Stripe price ID starts with price_ (copy it from the product in Stripe).');
  const before = plan.trialDays;
  state.plans = { ...state.plans, [tier]: { ...plan, trialDays, stripePriceId: price } };
  save();
  log(viewer.member?.id, `Changed the ${tierName(tier)} plan`, `Trial: ${trialDays ? `${trialDays} days` : 'off'} (was ${before ? `${before} days` : 'off'}).`);
  return ok({ tier, ...state.plans[tier] });
}

export function getBillingSettings(viewer: Viewer): Promise<BillingSettings | null> {
  return delay(isAdmin(viewer) ? { ...state.settings } : null);
}

export function saveBillingSettings(viewer: Viewer, next: BillingSettings): Promise<WriteResult<BillingSettings>> {
  if (!isAdmin(viewer)) return fail(ADMIN_ONLY);
  const errors: string[] = [];
  if (!Number.isInteger(next.graceDays) || next.graceDays < 0 || next.graceDays > 30) errors.push('The grace period is 0 to 30 days.');
  if (!['everyone', 'ambassadors'].includes(next.referralLinksFor)) errors.push('Referral links go to everyone or to Ambassadors.');
  if (!['credit', 'discount'].includes(next.referralRewardKind)) errors.push('The reward is account credit or a discount.');
  if (!Number.isInteger(next.referralRewardCents) || next.referralRewardCents < 0 || next.referralRewardCents > 10000) errors.push('The reward is $0 to $100.');
  if (!Number.isInteger(next.referralWindowDays) || next.referralWindowDays < 1 || next.referralWindowDays > 90) errors.push('A referral counts for 1 to 90 days after joining.');
  if (errors.length) return fail(...errors);
  state.settings = { ...next };
  save();
  log(viewer.member?.id, 'Changed billing settings', `Grace ${next.graceDays} days; referral links for ${next.referralLinksFor}; reward ${next.referralRewardKind} ${money(next.referralRewardCents)}.`);
  return ok({ ...state.settings });
}

// Stripe connection (the preview keeps only the last 4 characters) ---------------------------------------------------

const PK = /^pk_(test|live)_[A-Za-z0-9]{10,200}$/;
const SK = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,200}$/;
const WH = /^whsec_[A-Za-z0-9+/=]{10,200}$/;

export function getStripeStatus(viewer: Viewer): Promise<StripeStatus | null> {
  return delay(isAdmin(viewer) ? { ...state.stripe } : null);
}

export function saveStripeKeys(viewer: Viewer, input: StripeKeysInput): Promise<WriteResult<StripeStatus>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin connects Stripe.');
  const pk = input.publishableKey?.trim() || null;
  const sk = input.secretKey?.trim() || null;
  const wh = input.webhookSecret?.trim() || null;
  if (!pk && !sk && !wh) return fail('Paste at least one key.');
  const errors: string[] = [];
  if (pk && !PK.test(pk)) errors.push('The publishable key starts with pk_test_ or pk_live_.');
  if (sk && !SK.test(sk)) errors.push('The secret key starts with sk_test_, sk_live_, rk_test_ or rk_live_.');
  if (wh && !WH.test(wh)) errors.push('The webhook signing secret starts with whsec_.');
  if (errors.length) return fail(...errors);
  const pkMode = (pk ?? state.stripe.publishableKey)?.match(/^pk_(test|live)_/)?.[1] as 'test' | 'live' | undefined;
  const skMode = (sk?.match(/^[sr]k_(test|live)_/)?.[1] as 'test' | 'live' | undefined) ?? (sk ? undefined : state.stripe.mode ?? undefined);
  if (pkMode && skMode && pkMode !== skMode) return fail('The keys don’t match: one is a test key and the other a live key.');
  const s = state.stripe;
  state.stripe = {
    ...s,
    publishableKey: pk ?? s.publishableKey,
    secretKeySaved: s.secretKeySaved || !!sk, secretKeyHint: sk ? sk.slice(-4) : s.secretKeyHint,
    webhookSecretSaved: s.webhookSecretSaved || !!wh, webhookSecretHint: wh ? wh.slice(-4) : s.webhookSecretHint,
    mode: skMode ?? pkMode ?? s.mode,
    connectedAt: sk ? new Date().toISOString() : s.connectedAt,
    checkedAt: sk ? null : s.checkedAt, checkOk: sk ? null : s.checkOk, checkMessage: sk ? null : s.checkMessage,
  };
  save();
  const changed = [sk && `secret key ending …${sk.slice(-4)}`, wh && `webhook secret ending …${wh.slice(-4)}`, pk && `publishable key ending …${pk.slice(-4)}`].filter(Boolean).join(', ');
  log(viewer.member?.id, `Saved Stripe keys (${state.stripe.mode ?? 'unknown'} mode)`, `${changed}.`);
  return ok({ ...state.stripe });
}

export function removeStripeKeys(viewer: Viewer): Promise<WriteResult<StripeStatus>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin connects Stripe.');
  state.stripe = fresh().stripe;
  save();
  log(viewer.member?.id, 'Disconnected Stripe', 'Keys removed. Checkout and the billing portal are off until new keys are saved.');
  return ok({ ...state.stripe });
}

export function checkStripeConnection(viewer: Viewer): Promise<WriteResult<StripeStatus>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin can check the Stripe connection.');
  if (!state.stripe.secretKeySaved) return fail('Save the secret key first.');
  state.stripe = { ...state.stripe, checkedAt: new Date().toISOString(), checkOk: null, checkMessage: 'Preview: the key is checked with Stripe on the live site, not here.' };
  save();
  return ok({ ...state.stripe });
}

// Discount codes -------------------------------------------------------------------------------------------------------

function codeProblem(c: DiscountCode | undefined, memberId?: string): string | null {
  if (!c || !c.active) return 'That code isn’t valid.';
  if (c.endsAt && Date.parse(c.endsAt) <= Date.now()) return 'That code has ended.';
  if (c.maxUses != null && c.useCount >= c.maxUses) return 'That code has been used up.';
  if (memberId && state.codeUses.some((u) => u.codeId === c.id && u.memberId === memberId)) return 'You’ve already used that code.';
  return null;
}

const findCode = (code: string) => state.codes.find((c) => c.code.toLowerCase() === code.trim().toLowerCase());

export function checkDiscountCode(viewer: Viewer, code: string): Promise<CodeCheck> {
  if (!viewer.member) return delay({ valid: false, problem: 'Sign in to use a code.' });
  const c = findCode(code);
  const problem = codeProblem(c, viewer.member.id);
  if (problem || !c) return delay({ valid: false, problem: problem ?? 'That code isn’t valid.' });
  return delay({ valid: true, code: c.code, percentOff: c.percentOff, amountOffCents: c.amountOffCents, endsAt: c.endsAt, addsToSpaces: c.spaceIds.length, skipsTrial: true });
}

export function listDiscountCodes(viewer: Viewer): Promise<DiscountCode[] | null> {
  return delay(isAdmin(viewer) ? [...state.codes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : null);
}

export function createDiscountCode(viewer: Viewer, input: NewDiscountCode): Promise<WriteResult<DiscountCode>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin makes discount codes.');
  const code = input.code.trim();
  const errors: string[] = [];
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(code)) errors.push('A code is 3 to 32 letters, numbers or dashes.');
  const percent = input.percentOff ?? null;
  const amount = input.amountOffCents ?? null;
  if ((percent == null) === (amount == null)) errors.push('Choose a percent off or an amount off.');
  if (percent != null && (!Number.isInteger(percent) || percent < 1 || percent > 100)) errors.push('Percent off is 1 to 100.');
  if (amount != null && (!Number.isInteger(amount) || amount < 1 || amount > 100000)) errors.push('The amount off is $0.01 to $1,000.');
  if (input.endsAt && Date.parse(input.endsAt) <= Date.now()) errors.push('Pick an end date in the future, or leave it empty.');
  if (input.maxUses != null && (!Number.isInteger(input.maxUses) || input.maxUses < 1 || input.maxUses > 100000)) errors.push('A code can be used 1 to 100,000 times.');
  const spaceIds = [...new Set(input.spaceIds ?? [])];
  if (spaceIds.length > 10) errors.push('A code can add someone to up to 10 Rooms.');
  if (spaceIds.includes(LAB_SPACE_ID) || spaceIds.some((id) => spaceStore.byId(id)?.visibility === 'application')) errors.push('A code can never add anyone to Indie Film Lab: every Lab application is reviewed by hand.');
  if (spaceIds.includes(LOUNGE_SPACE_ID)) errors.push('Everyone is in the Lounge already, so a code doesn’t need to add it.');
  if (spaceIds.some((id) => !spaceStore.byId(id))) errors.push('Room not found.');
  const promo = input.stripePromotionCodeId?.trim() || null;
  if (promo && !/^promo_[A-Za-z0-9]{6,100}$/.test(promo)) errors.push('A Stripe promotion code ID starts with promo_.');
  if (!errors.length && findCode(code)) errors.push('That code already exists.');
  if (errors.length) return fail(...errors);
  const created: DiscountCode = {
    id: newId('code'), code, percentOff: percent, amountOffCents: amount, endsAt: input.endsAt || null, maxUses: input.maxUses ?? null,
    useCount: 0, spaceIds, stripePromotionCodeId: promo, active: true, createdAt: new Date().toISOString(),
  };
  state.codes = [...state.codes, created];
  save();
  const spaces = spaceIds.map((id) => spaceStore.byId(id)?.name).filter(Boolean).join(', ');
  log(viewer.member?.id, `Made discount code ${code}`, `${discountWords(created)}${spaces ? `; adds to ${spaces}` : ''}.`);
  return ok(created);
}

export function setDiscountCodeActive(viewer: Viewer, id: string, active: boolean): Promise<WriteResult<DiscountCode>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin manages discount codes.');
  const c = state.codes.find((x) => x.id === id);
  if (!c) return fail('Code not found.');
  const next = { ...c, active };
  state.codes = state.codes.map((x) => (x.id === id ? next : x));
  save();
  log(viewer.member?.id, `${active ? 'Turned on' : 'Turned off'} discount code ${c.code}`, `${c.useCount} used it.`);
  return ok(next);
}

function useCode(c: DiscountCode, memberId: string) {
  if (state.codeUses.some((u) => u.codeId === c.id && u.memberId === memberId)) return;
  const added: string[] = [];
  for (const id of c.spaceIds) {
    const space = spaceStore.byId(id);
    // Never the Lab or the Lounge (membershipStore.add refuses the Lab as well).
    if (!space || space.visibility === 'application' || id === LOUNGE_SPACE_ID) continue;
    if (!membershipStore.has(memberId, id)) { membershipStore.add(memberId, id); added.push(id); }
  }
  state.codeUses = [...state.codeUses, { codeId: c.id, memberId, at: new Date().toISOString(), spacesAdded: added }];
  state.codes = state.codes.map((x) => (x.id === c.id ? { ...x, useCount: x.useCount + 1 } : x));
  log(undefined, `${nameOf(memberId)} used discount code ${c.code}`, added.length ? `Added to ${added.map((id) => spaceStore.byId(id)?.name).join(', ')}.` : 'No Rooms added.');
}

// Checkout (demo) ------------------------------------------------------------------------------------------------------

/** Studio isn't available yet (owner, Dec 22, 2026); the same words as the data Worker's billing.js. */
export const STUDIO_NOT_AVAILABLE = 'Studio isn’t available yet.';
export const TALENT_CREATOR_NEEDS_PLUS = 'Collective+ Talent & Creator is offered while Collective+ levels is on.';

function planFor(memberId: string, tier: TierId | PlanId, code?: string | null): WriteResult<CheckoutPlan> {
  const plan = tier === 'community' ? undefined : state.plans[tier as PlanId];
  if (!plan) return { ok: false, errors: ['Community is free: there’s nothing to pay.'] };
  if (subGivesAccess(state.subs[memberId])) return { ok: false, errors: ['You already have a membership. Change it from Manage billing.'] };
  if (NOT_AVAILABLE_PLANS.includes(tier)) return { ok: false, errors: [STUDIO_NOT_AVAILABLE] };
  if (tier === TALENT_CREATOR_PLAN && !adminStore.isModuleOn('collective_plus')) return { ok: false, errors: [withLevelNames(TALENT_CREATOR_NEEDS_PLUS)] };
  let codeCheck: CodeCheck | null = null;
  if (code?.trim()) {
    const c = findCode(code);
    const problem = codeProblem(c, memberId);
    if (problem || !c) return { ok: false, errors: [problem ?? 'That code isn’t valid.'] };
    codeCheck = { valid: true, code: c.code, percentOff: c.percentOff, amountOffCents: c.amountOffCents, endsAt: c.endsAt, addsToSpaces: c.spaceIds.length, skipsTrial: true };
  }
  const trialDays = codeCheck || state.trialUsed[memberId] || state.subs[memberId] ? 0 : plan.trialDays;
  return { ok: true, value: { tier: tier as PlanId, priceCents: priceNow(tier as PlanId), trialDays, code: codeCheck, ready: state.stripe.secretKeySaved && !!plan.stripePriceId } };
}

export function getCheckoutPlan(viewer: Viewer, tier: PlanId, code?: string | null): Promise<WriteResult<CheckoutPlan>> {
  if (!viewer.member) return fail('Join the Collective first. It’s free.');
  return delay(planFor(viewer.member.id, tier, code));
}

/** In the preview, checkout is always the demo. */
export const PRICE_CHANGED = 'The price has changed since this page opened. Nothing was charged. Reload the page to see it, then try again.';

/** `shownCents`: the price the member was shown. If it isn't the price now, checkout doesn't open (as on the data service). */
export function startCheckout(viewer: Viewer, tier: PlanId, code?: string | null, shownCents?: number): Promise<WriteResult<CheckoutStart>> {
  if (!viewer.member) return fail('Join the Collective first. It’s free.');
  const plan = planFor(viewer.member.id, tier, code);
  if (!plan.ok) return delay(plan);
  if (shownCents !== undefined && shownCents !== plan.value.priceCents) return fail(PRICE_CHANGED);
  return ok({ kind: 'demo', plan: plan.value });
}

function firstPayment(memberId: string) {
  const r = state.referrals.find((x) => x.referredId === memberId && !x.firstPaidAt);
  if (!r) return;
  state.referrals = state.referrals.map((x) => (x === r ? { ...x, firstPaidAt: new Date().toISOString() } : x));
  if (!state.rewards.some((w) => w.referralId === memberId)) {
    state.rewards = [...state.rewards, { referralId: memberId, referrerId: r.referrerId, kind: state.settings.referralRewardKind, amountCents: state.settings.referralRewardCents, status: 'pending', createdAt: new Date().toISOString() }];
    log(undefined, `Referral reward for ${nameOf(r.referrerId)}`, `${nameOf(memberId)} made a first payment. ${state.settings.referralRewardKind} of ${money(state.settings.referralRewardCents)}, pending.`);
  }
}

/** What Stripe would tell the webhook after a successful checkout, applied straight away. */
export function completeDemoCheckout(viewer: Viewer, tier: PlanId, code?: string | null, shownCents?: number): Promise<WriteResult<BillingSummary>> {
  if (!viewer.member) return fail('Join the Collective first. It’s free.');
  const id = viewer.member.id;
  const plan = planFor(id, tier, code);
  if (!plan.ok) return delay(plan);
  if (shownCents !== undefined && shownCents !== plan.value.priceCents) return fail(PRICE_CHANGED);
  const now = Date.now();
  const trial = plan.value.trialDays > 0;
  state.subs = { ...state.subs, [id]: {
    tier: levelOfPlan(plan.value.tier), plan: plan.value.tier, status: trial ? 'trialing' : 'active', trialEnd: trial ? iso(now + plan.value.trialDays * DAY) : null,
    currentPeriodEnd: iso(now + (trial ? plan.value.trialDays : 30) * DAY), cancelAtPeriodEnd: false, graceUntil: null, priceCents: plan.value.priceCents,
  } };
  if (trial) state.trialUsed = { ...state.trialUsed, [id]: true };
  const c = code?.trim() ? findCode(code) : undefined;
  if (c) useCode(c, id);
  if (!trial) firstPayment(id);
  log(id, `${nameOf(id)} started ${tierName(plan.value.tier)}`, trial ? `${plan.value.trialDays}-day free trial (demo).` : 'Paid (demo).');
  sync(id);
  return ok(summaryFor(id));
}

// Billing portal (demo) -------------------------------------------------------------------------------------------------

export type DemoPortalAction = 'cancel' | 'resume' | 'fail-payment' | 'pay' | 'end-trial' | { switchTo: PlanId };

export function openBillingPortal(viewer: Viewer): Promise<WriteResult<{ kind: 'demo' } | { kind: 'redirect'; url: string }>> {
  if (!viewer.member) return fail('Sign in first.');
  if (!state.subs[viewer.member.id]) return fail('You don’t have a paid membership yet. Choose a tier first.');
  return ok({ kind: 'demo' });
}

export function demoPortalAction(viewer: Viewer, action: DemoPortalAction): Promise<WriteResult<BillingSummary>> {
  if (!viewer.member) return fail('Sign in first.');
  const id = viewer.member.id;
  const s = state.subs[id];
  if (!s) return fail('You don’t have a paid membership yet.');
  const now = Date.now();
  let next: SubscriptionInfo = { ...s };
  if (action === 'cancel') next = { ...s, cancelAtPeriodEnd: true };
  else if (action === 'resume') next = { ...s, cancelAtPeriodEnd: false, status: s.status === 'canceled' ? 'active' : s.status };
  else if (action === 'fail-payment') next = { ...s, status: 'past_due', graceUntil: s.graceUntil ?? iso(now + state.settings.graceDays * DAY) };
  else if (action === 'pay' || action === 'end-trial') {
    next = { ...s, status: 'active', graceUntil: null, trialEnd: action === 'end-trial' ? iso(now) : s.trialEnd, currentPeriodEnd: iso(now + 30 * DAY) };
    firstPayment(id);
  } else if (typeof action === 'object') {
    // Stripe's portal offers the same paths as checkout: never Studio (not available yet), Talent & Creator only with Collective+ on.
    if (!state.plans[action.switchTo] || NOT_AVAILABLE_PLANS.includes(action.switchTo)) return fail(STUDIO_NOT_AVAILABLE);
    if (action.switchTo === TALENT_CREATOR_PLAN && !adminStore.isModuleOn('collective_plus')) return fail(withLevelNames(TALENT_CREATOR_NEEDS_PLUS));
    next = { ...s, tier: levelOfPlan(action.switchTo), plan: action.switchTo, priceCents: priceNow(action.switchTo) };
  }
  state.subs = { ...state.subs, [id]: next };
  sync(id);
  return ok(summaryFor(id));
}

// Hand-set tiers --------------------------------------------------------------------------------------------------------

export function setMemberTier(viewer: Viewer, memberId: string, tier: TierId, endsAt: string | null, note = ''): Promise<WriteResult<BillingSummary>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin sets tiers by hand.');
  const m = store.byId(memberId);
  if (!m || m.deletedAt) return fail('Member not found.');
  if (!isTierId(tier)) return fail('Choose a tier.');
  if (endsAt && Date.parse(endsAt) <= Date.now()) return fail('Pick an end date in the future, or leave it empty.');
  if (note.length > 300) return fail('Keep the note under 300 characters.');
  state.grants = { ...state.grants, [memberId]: { tier, endsAt, note } };
  log(viewer.member?.id, `Set ${m.displayName}'s tier by hand to ${tierName(tier)}`, endsAt ? `Until ${endsAt.slice(0, 10)}.` : 'No end date.');
  assignTier(memberId, effectiveTier(memberId));
  save();
  return ok(summaryFor(memberId));
}

export function clearMemberTier(viewer: Viewer, memberId: string): Promise<WriteResult<BillingSummary>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin sets tiers by hand.');
  const g = state.grants[memberId];
  if (!g) return fail('This member has no hand-set tier.');
  const { [memberId]: _gone, ...rest } = state.grants;
  state.grants = rest;
  assignTier(memberId, state.subs[memberId] ? effectiveTier(memberId) : 'community');
  log(viewer.member?.id, `Removed ${nameOf(memberId)}'s hand-set tier`, `Was ${tierName(g.tier)}. Billing decides from now on.`);
  save();
  return ok(summaryFor(memberId));
}

// Ambassadors and referrals ------------------------------------------------------------------------------------------------

export function listAmbassadors(viewer: Viewer): Promise<AmbassadorRow[] | null> {
  if (!isAdmin(viewer)) return delay(null);
  return delay(Object.entries(state.ambassadors).map(([memberId, a]) => {
    const m = store.byId(memberId);
    return { memberId, name: m?.displayName ?? 'Deleted member', handle: m?.handle ?? '', spaceId: a.spaceId, addedAt: a.addedAt };
  }).sort((a, b) => a.name.localeCompare(b.name)));
}

export function setAmbassador(viewer: Viewer, memberId: string, on: boolean, spaceId: string | null = null): Promise<WriteResult<true>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin invites Ambassadors.');
  const m = store.byId(memberId);
  if (!m || m.deletedAt) return fail('Member not found.');
  if (!on) {
    const { [memberId]: _gone, ...rest } = state.ambassadors;
    state.ambassadors = rest;
    if (state.settings.referralLinksFor === 'ambassadors') state.links = { ...state.links, [memberId]: (state.links[memberId] ?? []).map((l) => ({ ...l, revoked: true })) };
    save();
    log(viewer.member?.id, `Removed ${m.displayName} from the Ambassador program`);
    return ok(true);
  }
  if (spaceId) {
    const space = spaceStore.byId(spaceId);
    if (!space) return fail('Room not found.');
    if (space.visibility === 'application' || space.id === LOUNGE_SPACE_ID) return fail('An Ambassador hosts a group Room, never the Lounge or Indie Film Lab.');
    if (!membershipStore.has(memberId, spaceId)) membershipStore.add(memberId, spaceId);
  }
  state.ambassadors = { ...state.ambassadors, [memberId]: { spaceId: spaceId ?? state.ambassadors[memberId]?.spaceId ?? null, addedAt: state.ambassadors[memberId]?.addedAt ?? new Date().toISOString() } };
  save();
  log(viewer.member?.id, `Made ${m.displayName} an Ambassador`, spaceId ? `Hosts ${spaceStore.byId(spaceId)?.name}.` : undefined);
  return ok(true);
}

export function isAmbassador(memberId: string): Promise<boolean> {
  return delay(!!state.ambassadors[memberId]);
}

const mayHaveLink = (memberId: string) => state.settings.referralLinksFor === 'everyone' || !!state.ambassadors[memberId];
const activeLink = (memberId: string) => (state.links[memberId] ?? []).find((l) => !l.revoked);
const publicLink = (l: StoredLink): ReferralLink => ({ id: l.id, tokenHint: l.tokenHint, shortCode: l.shortCode ?? null, createdAt: l.createdAt, clicks: l.clicks, signups: l.signups });

// Short codes, as the data Worker gives them (short_referral_links): the handle, else 6 random characters, never changed.
const SHORT_CODE = /^[a-z0-9_-]{3,30}$/i;
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const codeHeldByOther = (code: string, owner: string) => Object.entries(state.links).some(([o, ls]) => o !== owner && ls.some((l) => l.shortCode?.toLowerCase() === code.toLowerCase()));
function shortCodeFor(owner: string): string {
  const mine = [...(state.links[owner] ?? [])].reverse().find((l) => l.shortCode);
  if (mine?.shortCode) return mine.shortCode;
  const handle = (store.byId(owner)?.handle ?? '').toLowerCase();
  if (SHORT_CODE.test(handle) && !codeHeldByOther(handle, owner)) return handle;
  for (;;) {
    const code = Array.from({ length: 6 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
    if (!codeHeldByOther(code, owner) && !store.all().some((m) => m.handle.toLowerCase() === code)) return code;
  }
}

export function getMyReferralLink(viewer: Viewer): Promise<ReferralLink | null> {
  if (!viewer.member) return delay(null);
  const l = activeLink(viewer.member.id);
  return delay(l ? publicLink(l) : null);
}

export function createReferralLink(viewer: Viewer): Promise<WriteResult<ReferralLink>> {
  if (!viewer.member) return fail('Sign in to get a referral link.');
  const id = viewer.member.id;
  if (!mayHaveLink(id)) return fail('Referral links are for Ambassadors right now.');
  const short = adminStore.isModuleOn('short_referral_links');
  const active = activeLink(id);
  if (short && active?.shortCode) return ok(publicLink(active));
  if (short && active) {
    const code = shortCodeFor(id);
    state.links = { ...state.links, [id]: (state.links[id] ?? []).map((l) => (l.id === active.id ? { ...l, shortCode: code } : { ...l, shortCode: null })) };
    save();
    return ok(publicLink(activeLink(id)!));
  }
  const token = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 22);
  const shortCode = short ? shortCodeFor(id) : null;
  const link: StoredLink = { id: newId('ref'), token, tokenHint: token.slice(-4), shortCode, createdAt: new Date().toISOString(), clicks: 0, signups: 0, revoked: false };
  state.links = { ...state.links, [id]: [...(state.links[id] ?? []).map((l) => ({ ...l, revoked: true, ...(shortCode ? { shortCode: null } : {}) })), link] };
  save();
  return ok({ ...publicLink(link), token });
}

export function revokeReferralLink(viewer: Viewer): Promise<WriteResult<true>> {
  if (!viewer.member) return fail('Sign in first.');
  if (!activeLink(viewer.member.id)) return fail('You have no referral link to turn off.');
  state.links = { ...state.links, [viewer.member.id]: (state.links[viewer.member.id] ?? []).map((l) => ({ ...l, revoked: true })) };
  save();
  return ok(true);
}

function linkByToken(token: string): { ownerId: string; link: StoredLink } | null {
  for (const [ownerId, links] of Object.entries(state.links)) {
    const link = links.find((l) => !l.revoked && (l.token === token || (!!l.shortCode && l.shortCode.toLowerCase() === token.toLowerCase())));
    if (link) return { ownerId, link };
  }
  return null;
}

export function referralClick(token: string): Promise<{ valid: boolean; referrer?: string }> {
  const found = linkByToken(token);
  if (!found) return delay({ valid: false });
  found.link.clicks += 1;
  save();
  return delay({ valid: true, referrer: nameOf(found.ownerId) });
}

/** The "Copy my invite link" page's check (copy_invite_link), as the data Worker's /billing/invite-link-check: no click is
 *  counted and nothing about the member is sent. */
export function checkInviteLink(code: string): Promise<InviteLinkCheck> {
  if (adminStore.isModuleOn('copy_invite_link') !== true) return delay({ on: false, valid: false });
  if (!isInviteCodeShape(code)) return delay({ on: true, valid: false });
  const found = linkByToken(code);
  const owner = found ? store.byId(found.ownerId) : undefined;
  return delay({ on: true, valid: Boolean(found && owner) });
}

export function claimReferral(viewer: Viewer, token: string): Promise<WriteResult<{ referrer: string }>> {
  if (!viewer.member) return fail('Join the Collective first.');
  const found = linkByToken(token);
  if (!found) return fail('That referral link isn’t working any more.');
  if (found.ownerId === viewer.member.id) return fail('You can’t refer yourself.');
  if (state.referrals.some((r) => r.referredId === viewer.member!.id)) return fail('You’ve already said who referred you.');
  state.referrals = [...state.referrals, { referredId: viewer.member.id, referrerId: found.ownerId, joinedAt: new Date().toISOString(), firstPaidAt: null }];
  found.link.signups += 1;
  save();
  // Green Rooms: the inviter's room, made if needed, with the new member added (as greenRooms.js does on the live site).
  for (const hook of referralHooks) hook(found.ownerId, viewer.member.id);
  return ok({ referrer: nameOf(found.ownerId) });
}

/** Called after each new referral (the Green Rooms preview registers one), without an import cycle. */
const referralHooks: ((referrerId: string, referredId: string) => void)[] = [];
export function onDemoReferral(hook: (referrerId: string, referredId: string) => void) { referralHooks.push(hook); }

/** The preview's referrals ("Became members") and invite requests ("Invited"), for Green Rooms and the Collective Fellow badges. */
export function demoReferrals(): readonly { referrerId: string; referredId: string; joinedAt: string }[] { return state.referrals; }
export function demoInviteRequests(): readonly { referrerId: string; at: string }[] { return state.inviteRequests; }
/** The preview's stand-in for someone becoming a member through a member's link, for tests and the preview's seed. */
export function recordDemoReferral(referrerId: string, referredId: string, joinedAt = new Date().toISOString()) {
  if (state.referrals.some((r) => r.referredId === referredId)) return;
  state.referrals = [...state.referrals, { referredId, referrerId, joinedAt, firstPaidAt: null }];
  save();
  for (const hook of referralHooks) hook(referrerId, referredId);
}

export function getAmbassadorDashboard(viewer: Viewer, memberId?: string): Promise<AmbassadorDashboard | null> {
  if (!viewer.member) return delay(null);
  const who = memberId ?? viewer.member.id;
  if (who !== viewer.member.id && !isAdmin(viewer)) return delay(null);
  if (!state.ambassadors[who] && !mayHaveLink(who)) return delay(null);
  const link = activeLink(who);
  return delay({
    ambassador: !!state.ambassadors[who],
    spaceId: state.ambassadors[who]?.spaceId ?? null,
    link: link ? { tokenHint: link.tokenHint, shortCode: link.shortCode ?? null, clicks: link.clicks, signups: link.signups, createdAt: link.createdAt } : null,
    referrals: state.referrals.filter((r) => r.referrerId === who).map((r) => {
      const m = store.byId(r.referredId);
      return { name: m?.displayName ?? 'Deleted member', handle: m?.handle ?? '', joinedAt: r.joinedAt, paid: !!r.firstPaidAt, lastPostAt: null, quiet: Date.parse(r.joinedAt) < Date.now() - 30 * DAY };
    }),
    rewards: state.rewards.filter((w) => w.referrerId === who).map((w) => ({ kind: w.kind, amountCents: w.amountCents, status: w.status, createdAt: w.createdAt, for: nameOf(w.referralId) })),
    ...(adminStore.isModuleOn('invite_request_credit') ? { invited: state.inviteRequests.filter((r) => r.referrerId === who).length } : {}),
  });
}

/** The preview's stand-in for a sign-up card arriving through a member's link (the data service records these itself). */
export function recordDemoInviteRequest(referrerId: string) {
  state.inviteRequests = [...state.inviteRequests, { referrerId, at: new Date().toISOString() }];
  save();
}

/** Each inviter's two counts, for the Super Admin, while invite_request_credit is on; otherwise null. */
export function getInviteCounts(viewer: Viewer): Promise<InviteCountRow[] | null> {
  if (!isAdmin(viewer) || !adminStore.isModuleOn('invite_request_credit')) return delay(null);
  const ids = [...new Set([...state.inviteRequests.map((r) => r.referrerId), ...state.referrals.map((r) => r.referrerId)])];
  return delay(ids.filter((id) => store.byId(id)).map((id) => ({
    memberId: id, name: nameOf(id), handle: store.byId(id)?.handle ?? '',
    invited: state.inviteRequests.filter((r) => r.referrerId === id).length,
    becameMembers: state.referrals.filter((r) => r.referrerId === id).length,
  })).sort((a, b) => b.invited - a.invited || b.becameMembers - a.becameMembers || a.name.localeCompare(b.name)));
}

// Spaces that need a tier ----------------------------------------------------------------------------------------------------

export function getSpaceMinTier(spaceId: string): TierId | null {
  return spaceTierStore.get(spaceId);
}

export function setSpaceMinTier(viewer: Viewer, spaceId: string, tier: TierId | null): Promise<WriteResult<TierId | null>> {
  if (!isAdmin(viewer)) return fail('Only the Super Admin sets the tier a Room needs.');
  const space = spaceStore.byId(spaceId);
  if (!space) return fail('Room not found.');
  if (space.visibility === 'application' || space.id === LOUNGE_SPACE_ID) return fail('The Lounge and Indie Film Lab can’t need a tier.');
  spaceTierStore.set(spaceId, tier);
  log(viewer.member?.id, `Set who can join ${space.name}`, tier && tier !== 'community' ? `${tierName(tier)} and up.` : 'Every member.');
  return ok(spaceTierStore.get(spaceId));
}

/** For tests: whether a tier meets another (each tier includes everything below it). */
export const tierAtLeast = (have: TierId, need: TierId) => tierRank(have) >= tierRank(need);
