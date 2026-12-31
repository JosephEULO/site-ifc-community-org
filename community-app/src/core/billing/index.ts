/**
 * Memberships and payments (milestone 6): one door for the screens. The preview uses the mock (nothing is
 * charged; checkout and the billing portal are demos); with VITE_BACKEND=supabase the database and the Stripe
 * Edge Functions answer instead.
 */
import { BACKEND } from '../api/backend';
import * as mockBilling from './mockBilling';
import { referralClick as mockReferralClick } from './mockInvitePhoto';
import * as live from './supabaseBilling';
import * as cf from './cloudflareBilling';
import { chooseBackend } from '../api/chooseBackend';

export * from './types';
export * from './format';
export { PREVIEW_STRIPE_LABEL, previewStripeLabel, ADMIN_ONLY, type DemoPortalAction } from './mockBilling';
export { meetsSpaceTier } from './spaceTiers';

// The preview's referral click adds the invite page photo (mockInvitePhoto.ts) without touching the mock billing store.
const mock = { ...mockBilling, referralClick: mockReferralClick };
const api = chooseBackend(mock as unknown as typeof mock, live as unknown as typeof mock, cf as unknown as Partial<typeof mock>);

/** True in the claude.ai preview, where checkout and the portal are demos and nothing is charged. */
export const BILLING_IS_DEMO = BACKEND === 'mock';

export const getBillingSummary = api.getBillingSummary;
export const getTierPlans = api.getTierPlans;
export const saveTierPlan = api.saveTierPlan;
export const getBillingSettings = api.getBillingSettings;
export const saveBillingSettings = api.saveBillingSettings;
export const getStripeStatus = api.getStripeStatus;
export const saveStripeKeys = api.saveStripeKeys;
export const removeStripeKeys = api.removeStripeKeys;
export const checkStripeConnection = api.checkStripeConnection;
export const checkDiscountCode = api.checkDiscountCode;
export const listDiscountCodes = api.listDiscountCodes;
export const createDiscountCode = api.createDiscountCode;
export const setDiscountCodeActive = api.setDiscountCodeActive;
export const getCheckoutPlan = api.getCheckoutPlan;
export const startCheckout = api.startCheckout;
export const completeDemoCheckout = api.completeDemoCheckout;
export const openBillingPortal = api.openBillingPortal;
export const demoPortalAction = api.demoPortalAction;
export const setMemberTier = api.setMemberTier;
export const clearMemberTier = api.clearMemberTier;
export const listAmbassadors = api.listAmbassadors;
export const isAmbassador = api.isAmbassador;
export const setAmbassador = api.setAmbassador;
export const getMyReferralLink = api.getMyReferralLink;
export const createReferralLink = api.createReferralLink;
export const revokeReferralLink = api.revokeReferralLink;
export const referralClick = api.referralClick;
export const checkInviteLink = api.checkInviteLink;
export const claimReferral = api.claimReferral;
export const getAmbassadorDashboard = api.getAmbassadorDashboard;
export const getInviteCounts = api.getInviteCounts;
export const getSpaceMinTier = api.getSpaceMinTier;
export const setSpaceMinTier = api.setSpaceMinTier;
export const refreshDemoTiers = api.refreshDemoTiers;
export const resetDemoBilling = api.resetDemoBilling;

/**
 * The webhook address to paste into Stripe, and the other one to switch back to. Its own switch, like the other
 * Cloudflare modules (Joey, 2026-11-17): VITE_STRIPE_WEBHOOK_BACKEND=cloudflare points Stripe at the functions Worker
 * (VITE_FUNCTIONS_URL); otherwise the Supabase Edge Function. Both run the same code and read the same signing secret
 * from Admin, Billing, and editing an endpoint's address in Stripe keeps its signing secret, so switching is one edit in
 * Stripe. Each event is applied once, even if both ever receive it.
 */
export function stripeWebhookUrls(env: Record<string, unknown> = import.meta.env): { active: string; fallback: string | null; onCloudflare: boolean } {
  const onDataService = cf.dataServiceWebhookUrls(env);
  if (onDataService) return onDataService;
  const str = (k: string) => (typeof env[k] === 'string' ? (env[k] as string).trim().replace(/\/+$/, '') : '');
  const base = str('VITE_SUPABASE_URL');
  const supabaseUrl = base ? `${base}/functions/v1/stripe-webhook` : 'https://<your-project>.supabase.co/functions/v1/stripe-webhook';
  const worker = str('VITE_FUNCTIONS_URL');
  const workerUrl = /^https:\/\//.test(worker) ? `${worker}/stripe-webhook` : null;
  if (str('VITE_STRIPE_WEBHOOK_BACKEND') === 'cloudflare' && workerUrl) return { active: workerUrl, fallback: supabaseUrl, onCloudflare: true };
  return { active: supabaseUrl, fallback: workerUrl, onCloudflare: false };
}

/** The webhook address to paste into Stripe now. */
export function stripeWebhookUrl(): string {
  return stripeWebhookUrls().active;
}

/** Where a referral link points. */
export function referralUrl(token: string): string {
  const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' ? window.location.origin : 'https://community.theindiefilmcollective.org';
  return `${origin}/r/${token}`;
}

/** The main domain. The front site forwards /r/<code> there to this site's /r/<code> (Joey, Nov 29: "Any way we could
 * just use the main domain"). */
export const MAIN_SITE_ORIGIN = 'https://theindiefilmcollective.org';
const COMMUNITY_SITE_ORIGIN = 'https://community.theindiefilmcollective.org';

/** Where a short referral link points: the main domain on the community's own address, this site anywhere else (a dev or
 * preview address, where the front site doesn't forward). */
export function shortReferralUrl(code: string): string {
  const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' ? window.location.origin : COMMUNITY_SITE_ORIGIN;
  return `${origin === COMMUNITY_SITE_ORIGIN ? MAIN_SITE_ORIGIN : origin}/r/${encodeURIComponent(code)}`;
}

/** The invite link the "Copy my invite link" page shows and copies (copy_invite_link): always the main domain, the address the
 *  welcome email promises, whatever site the page is opened on. Only for a code that passed isInviteCodeShape. */
export function inviteLinkFor(code: string): string {
  return `${MAIN_SITE_ORIGIN}/r/${encodeURIComponent(code)}`;
}

/** Remembers a referral link someone opened, so Join can claim it after sign-up. */
const PENDING_KEY = 'ifc-pending-referral';
export function rememberReferral(token: string) {
  try { window.sessionStorage.setItem(PENDING_KEY, token); } catch { /* ignore */ }
  window.dispatchEvent(new Event(PENDING_KEY)); // links already on the page pick it up (useOnboardingUrl)
}
/** Calls back when a referral link is remembered in this tab; returns how to stop. */
export function onReferralRemembered(changed: () => void): () => void {
  window.addEventListener(PENDING_KEY, changed);
  return () => window.removeEventListener(PENDING_KEY, changed);
}
export function pendingReferral(): string | null {
  try { return window.sessionStorage.getItem(PENDING_KEY); } catch { return null; }
}
export function forgetReferral() {
  try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}
