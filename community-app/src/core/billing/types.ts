/**
 * Memberships and payments (milestone 6): what the screens show and send. The same shapes come from the mock
 * (the claude.ai preview) and from Supabase (public.billing_summary() and friends).
 */
import type { Tier } from '../membership/tiers';

export type TierId = Tier['id'];
export type PaidTierId = Exclude<TierId, 'community'>;
/**
 * A path a member can pay for (PLUS-002, owner, Dec 22, 2026: "Choose a path"): a paid level, or Collective+ Talent &
 * Creator, which is a plan and not a level (its level is Creator, with Talent added: membership/tiers.ts levelOfPlan).
 */
export type PlanId = PaidTierId | 'talent_creator';
export type TrialDays = 0 | 7 | 14 | 30;
export const TRIAL_CHOICES: readonly TrialDays[] = [0, 7, 14, 30];

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'unpaid' | 'incomplete' | 'incomplete_expired' | 'paused';

export interface SubscriptionInfo {
  /** The member level the subscription gives (Creator for Talent & Creator). */
  tier: PaidTierId;
  /** The plan paid for; missing on older rows, where it is the same as tier. */
  plan?: PlanId;
  status: SubscriptionStatus;
  trialEnd: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  graceUntil: string | null;
  /** What it was sold at, in cents a month before any discount; missing when it isn't known. A later price change never changes it. */
  priceCents?: number | null;
}

/** Where the member's tier comes from right now. */
export type TierSource = 'free' | 'stripe' | 'hand';

export interface BillingSummary {
  tier: TierId;
  source: TierSource;
  handTier: { tier: TierId; endsAt: string | null; note?: string | null } | null;
  subscription: SubscriptionInfo | null;
  trialAvailable: boolean;
  billingConnected: boolean;
  isAmbassador: boolean;
  canHaveReferralLink: boolean;
}

export interface TierPlan {
  tier: PlanId;
  priceCents: number;
  trialDays: TrialDays;
  stripePriceId: string | null;
}

export interface BillingSettings {
  graceDays: number;
  referralLinksFor: 'everyone' | 'ambassadors';
  referralRewardKind: 'credit' | 'discount';
  referralRewardCents: number;
  referralWindowDays: number;
}

export interface StripeStatus {
  mode: 'test' | 'live' | null;
  publishableKey: string | null;
  secretKeySaved: boolean;
  secretKeyHint: string | null;
  webhookSecretSaved: boolean;
  webhookSecretHint: string | null;
  connectedAt: string | null;
  checkedAt: string | null;
  checkOk: boolean | null;
  checkMessage: string | null;
  lastEventAt: string | null;
}

export interface StripeKeysInput {
  publishableKey?: string;
  secretKey?: string;
  webhookSecret?: string;
}

export interface DiscountCode {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  endsAt: string | null;
  maxUses: number | null;
  useCount: number;
  spaceIds: string[];
  stripePromotionCodeId: string | null;
  active: boolean;
  createdAt: string;
}

export interface NewDiscountCode {
  code: string;
  percentOff?: number | null;
  amountOffCents?: number | null;
  endsAt?: string | null;
  maxUses?: number | null;
  spaceIds?: string[];
  stripePromotionCodeId?: string | null;
}

export type CodeCheck =
  | { valid: true; code: string; percentOff: number | null; amountOffCents: number | null; endsAt: string | null; addsToSpaces: number; skipsTrial: true }
  | { valid: false; problem: string };

export interface CheckoutPlan {
  tier: PlanId;
  priceCents: number;
  trialDays: number;
  code: CodeCheck | null;
  ready: boolean;
}

/** Starting checkout: the live site goes to Stripe; the preview (or an unconnected site) shows a demo instead. */
export type CheckoutStart = { kind: 'redirect'; url: string } | { kind: 'demo'; plan: CheckoutPlan };

/**
 * What a referral link's page is told: whether it works, who shared it and, with invite_page_welcome on, their photo and
 * primary role id (for the role-colour outline of their avatar).
 */
export interface ReferralClick { valid: boolean; referrer?: string; referrerPhoto?: string; referrerRole?: string }

/**
 * An invite code with the shape an /r/<code> link carries (copy_invite_link): a short code, 3 to 30 letters, digits, _ and -
 * (short_referral_links), or a long token of exactly 43 (base64url). The data Worker checks the same shape
 * (billing.js INVITE_CODE_SHAPE).
 */
export const INVITE_CODE_SHAPE = /^(?:[A-Za-z0-9_-]{3,30}|[A-Za-z0-9_-]{43})$/;
export const isInviteCodeShape = (code: string): boolean => INVITE_CODE_SHAPE.test(code);

/** What the "Copy my invite link" page is told: whether the switch is on and whether the code is a live invite link. Nothing
 *  about the member. */
export interface InviteLinkCheck { on: boolean; valid: boolean }

export interface ReferralLink {
  id: string;
  token?: string;
  tokenHint: string;
  /** The short code (short_referral_links): the member's handle, or 6 random characters. Null for a long-token-only link. */
  shortCode?: string | null;
  createdAt: string;
  clicks: number;
  signups: number;
}

export interface AmbassadorDashboard {
  ambassador: boolean;
  spaceId: string | null;
  link: { tokenHint: string; shortCode?: string | null; clicks: number; signups: number; createdAt: string } | null;
  referrals: { name: string; handle: string; joinedAt: string; paid: boolean; lastPostAt: string | null; quiet: boolean }[];
  rewards: { kind: 'credit' | 'discount'; amountCents: number; status: 'pending' | 'applied' | 'void'; createdAt: string; for: string }[];
  /** invite_request_credit: people who sent the sign-up card through this member's link ("Invited"). Present only while
   *  that switch is on; "Became members" is referrals.length. */
  invited?: number;
}

/** One inviter's two counts, for the Super Admin (invite_request_credit). Counts only. */
export interface InviteCountRow {
  memberId: string;
  name: string;
  handle: string;
  invited: number;
  becameMembers: number;
}

export interface AmbassadorRow {
  memberId: string;
  name: string;
  handle: string;
  spaceId: string | null;
  addedAt: string;
}
