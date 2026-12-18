/**
 * Onboarding sign-ups (file 67, Joey Nov 17): the cards people fill in on the public front site, read and invited from
 * Admin, Members, Onboarding. The front site writes them through public.onboarding_signup with the anon key.
 */
import type { MockStill } from '../types';

export const WHY_JOINING = ['find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen', 'find_paid_work', 'come_to_events'] as const;
export type WhyJoining = (typeof WHY_JOINING)[number];
export type SignupStatus = 'new' | 'invited' | 'joined';

export interface OnboardingSignup {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** As the card showed it, or 'other' with roleOther. */
  role: string;
  roleOther: string | null;
  country: string;
  state: string | null;
  city: string;
  workLink: string | null;
  whyJoining: WhyJoining[];
  status: SignupStatus;
  invitedAt: string | null;
  inviteCount: number;
  joinedAt: string | null;
  createdAt: string;
  /** Front door v2 (front_door_v2): the card's short bio and pronouns, and whether it has a photo (Super Admin only). */
  bio?: string | null;
  pronouns?: string | null;
  hasPhoto?: boolean;
  /**
   * Front door v2: what the website card holds beyond the community's copy, read live from the website's database (the
   * agreement and when, the policies read, the place as picked, the other roles). null when it couldn't be read here.
   */
  website?: WebsiteCard | null;
  /**
   * Email tracking (email_tracking): what Brevo reported for each email of the sign-up series, keyed by its id (0 to 7,
   * A to C); an email with nothing reported is missing. Sent only while the switch is on (Super Admin only).
   */
  /**
   * Front door v2: the community member who joined from this card (their public profile card), so the card shows their own
   * picture; null when not joined or the account is gone.
   */
  member?: CardMember | null;
  emails?: Partial<Record<SeriesEmail, SeriesEmailEvents>>;
}

/** A joined member's public card, as the avatar needs it. */
export interface CardMember { id: string; handle: string; displayName: string; avatar: MockStill }

/** The sign-up series: 0 to 7 in order, then A to C, sent when something happens. */
export const SERIES_EMAILS = ['0', '1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C'] as const;
export type SeriesEmail = (typeof SERIES_EMAILS)[number];
/** Times are ISO, newest first. */
export interface SeriesEmailEvents {
  sent: string[];
  delivered: string[];
  opened: string[];
  clicks: { link: string | null; at: string }[];
  bounce: { kind: string; at: string } | null;
  complained: string | null;
  unsubscribed: string | null;
}

/** The agreements the website knows: launch-v1, the old notice ("Get your invite when we launch."); launch-v2, the box
 * "I'm 18 or older, and I've read and agree to the Terms of Service, Privacy Policy and The Collective Kindness Code." */
export type Consent = 'launch-v1' | 'launch-v2';
export const POLICY_DOCS = ['terms-of-service', 'privacy-policy', 'code-of-conduct'] as const;
export type PolicyDoc = (typeof POLICY_DOCS)[number];
export const POLICY_STEPS = ['opened', 'listen_started', 'listened', 'reached_end', 'confirmed'] as const;
export type PolicyStep = (typeof POLICY_STEPS)[number];

/** One policy the person looked at before signing up: its version and the steps taken (each with the time from their device). */
export interface PolicyRead { doc: PolicyDoc; version: string; steps: Partial<Record<PolicyStep, string>> }

export interface WebsiteCard {
  /** null: no agreement stored. */
  consent: Consent | null;
  /** The website's server time when it saved the agreement. */
  consentAt: string | null;
  countryName: string | null;
  regionCode: string | null;
  /** The picked city's label, e.g. "Newark, New Jersey, United States". */
  placeLabel: string | null;
  /** The second and third roles, as the community's labels. */
  roles: string[];
  policies: PolicyRead[];
}

/** What the join page fills in from an invite link. */
export interface InvitePreview { email: string; firstName: string; lastName: string }

/** Where the join page keeps an invite link's token until it has been used. */
export const INVITE_TOKEN_KEY = 'ifc-onboarding-invite';
export const isInviteToken = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t);

/** Where the join page keeps an invite link's token until the person has joined and confirmed their email (Governor M1). */
export const INVITE_KEY = 'ifc-onboarding-invite';
export function rememberInvite(token: string) { try { localStorage.setItem(INVITE_KEY, token); } catch { /* the profile just won't be filled */ } }
export function rememberedInvite(): string | null { try { const t = localStorage.getItem(INVITE_KEY); return isInviteToken(t) ? t : null; } catch { return null; } }
export function forgetInvite() { try { localStorage.removeItem(INVITE_KEY); } catch { /* nothing kept */ } }
