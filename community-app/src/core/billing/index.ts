/**
 * Memberships and payments (milestone 6): one door for the screens. The preview uses the mock (nothing is
 * charged; checkout and the billing portal are demos); with VITE_BACKEND=supabase the database and the Stripe
 * Edge Functions answer instead.
 */
import { BACKEND } from '../api/backend';
import * as mock from './mockBilling';
import * as live from './supabaseBilling';

export * from './types';
export * from './format';
export { PREVIEW_STRIPE_LABEL, previewStripeLabel, ADMIN_ONLY, type DemoPortalAction } from './mockBilling';
export { meetsSpaceTier } from './spaceTiers';

const api = (BACKEND === 'supabase' ? live : mock) as unknown as typeof mock;

/** True in the claude.ai preview, where checkout and the portal are demos and nothing is charged. */
export const BILLING_IS_DEMO = BACKEND !== 'supabase';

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
export const claimReferral = api.claimReferral;
export const getAmbassadorDashboard = api.getAmbassadorDashboard;
export const getSpaceMinTier = api.getSpaceMinTier;
export const setSpaceMinTier = api.setSpaceMinTier;
export const refreshDemoTiers = api.refreshDemoTiers;
export const resetDemoBilling = api.resetDemoBilling;

/** The webhook address to paste into Stripe (live site), from the Supabase project's address. */
export function stripeWebhookUrl(): string {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
  return base ? `${base}/functions/v1/stripe-webhook` : 'https://<your-project>.supabase.co/functions/v1/stripe-webhook';
}

/** Where a referral link points. */
export function referralUrl(token: string): string {
  const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' ? window.location.origin : 'https://community.theindiefilmcollective.org';
  return `${origin}/r/${token}`;
}

/** Remembers a referral link someone opened, so Join can claim it after sign-up. */
const PENDING_KEY = 'ifc-pending-referral';
export function rememberReferral(token: string) {
  try { window.sessionStorage.setItem(PENDING_KEY, token); } catch { /* ignore */ }
}
export function pendingReferral(): string | null {
  try { return window.sessionStorage.getItem(PENDING_KEY); } catch { return null; }
}
export function forgetReferral() {
  try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}
