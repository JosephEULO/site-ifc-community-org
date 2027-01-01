/**
 * Onboarding sign-ups (file 67, Joey Nov 17): the cards people fill in on the public front site, read and invited from
 * Admin, Members, Onboarding. The front site writes them through public.onboarding_signup with the anon key.
 */
import type { MockStill } from '../types';

export const WHY_JOINING = ['find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen', 'find_paid_work', 'come_to_events'] as const;
export type WhyJoining = (typeof WHY_JOINING)[number];
export type SignupStatus = 'new' | 'invited' | 'joined';
/** KC-008: the social platforms the sign-up card offers (stored lower case; migration 0093). */
export const SOCIAL_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'vimeo', 'linkedin', 'x', 'facebook', 'other'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export const SOCIAL_URL_MAX = 300;
export const WHY_OTHER_MAX = 200;
/** KC-008: a card's social profile. */
export interface SocialProfile { platform: SocialPlatform; url: string }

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
  /** admin_card_v2: when the Super Admin archived the card (null: not archived). Sent only while the switch is on. */
  archivedAt?: string | null;
  /** admin_card_v2: who referred the person (never the raw code); null when they came directly. */
  referral?: CardReferral | null;
  /** admin_card_v2: the channel they came from (the website's utm_source / ?src=), when known. */
  source?: CardSource | null;
  /** signup_card_edit: what the Super Admin edited on the card. Sent only while the switch is on (Super Admin only). */
  edited?: CardEdits;
  /**
   * admin_card_v2: when the invite (email 1) was last RECORDED as sent by the data service (null: no send recorded, even
   * when invitedAt is set). Email status reads "Sent" only from this or Brevo's events, never from invitedAt alone.
   */
  inviteSentAt?: string | null;
  /** KC-008 (migration 0093): the card's social profile (null: none) and its "why joining" Other answer. Super Admin only. */
  social?: SocialProfile | null;
  whyOther?: string | null;
  /** approve_after_signup: the finished sign-up waits for the Super Admin's OK, or has it; null for neither. Sent only while the switch is on. */
  approval?: 'waiting' | 'approved' | null;
}

/** signup_card_edit: the card's columns only the edit form writes, and when it last did (null: never edited). */
export interface CardEdits {
  role2: string | null;
  role3: string | null;
  placeLabel: string | null;
  editedAt: string | null;
  bio: string | null;
  pronouns: string | null;
}

/**
 * signup_card_edit: what the edit form sends. Roles are role ids from the community list (primary first, then up to two
 * more); the country is its ISO code. Empty optional fields are sent as ''.
 */
export interface SignupCardEdit {
  email: string;
  firstName: string;
  lastName: string;
  pronouns: string;
  roles: string[];
  country: string;
  state: string;
  city: string;
  placeLabel: string;
  workLink: string;
  whyJoining: WhyJoining[];
  bio: string;
  /** KC-008: the social profile ('' for none) and the Other reason ('' for none). */
  socialPlatform: SocialPlatform | '';
  socialUrl: string;
  whyOther: string;
}
/** What a card edit answers: done, or the reason with the field it is about when there is one. */
export type CardEditResult = { ok: true; value: null } | { ok: false; errors: string[]; field?: string; code?: string };

/** admin_card_v2: a card's code resolved to the member whose live link it is, or a code nothing answers to. */
export type CardReferral = { status: 'referred'; profile: CardMember } | { status: 'unrecognised' };
/** admin_card_v2: a short channel slug (instagram, festival-qr, newsletter) and an optional campaign. */
export interface CardSource { source: string; campaign: string | null }
/** What Bulk invite did: the cards sent, those that failed, and those skipped (joined, archived, or after Brevo's limit). */
export interface BulkInviteResult { sent: string[]; failed: string[]; skipped: string[] }

/** email_send_controls: why a batch skips people (counts only). */
export interface EmailBatchSkips { unsubscribed: number; alreadySent: number; noEmail: number; notEligible: number }
/** email_send_controls: one step of a batch send (or its dry run: toSend, and nothing sent). */
export interface EmailBatchStep {
  toSend?: number; done: boolean; stopped: 'daily_limit' | 'email_service' | null; remaining: number;
  sentNow: number; failedNow: number; sent: number; failed: number; skipped: EmailBatchSkips;
}
/** email_send_controls: the exact email as it would go to this person, every link turned off. */
export interface EmailPreview {
  subject: string; html: string; text: string;
  /** Which words were drawn: a wording version (EMAILSEND-002), or version 0 for the built-in words. */
  wording?: { id: string | null; version: number };
}

/** email_insights: a card's kept copies of one email (newest first), and the one shown, drawn with every link off. */
export interface SentCopyView {
  copies: { id: string; sentAt: string; wordingVersion: number }[];
  copy: { id: string; sentAt: string; wordingVersion: number; subject: string; html: string; text: string } | null;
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
export interface InvitePreview { email: string; firstName: string; lastName: string; /** They finish the main site's sign-up first (switch finish_signup_first). */ finishSignup?: true; /** Their sign-up is done and waits for the Super Admin's OK (switch approve_after_signup). */ awaitingApproval?: true }

/** Where the join page keeps an invite link's token until it has been used. */
export const INVITE_TOKEN_KEY = 'ifc-onboarding-invite';
export const isInviteToken = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t);

/** Where the join page keeps an invite link's token until the person has joined and confirmed their email (Governor M1). */
export const INVITE_KEY = 'ifc-onboarding-invite';
export function rememberInvite(token: string) { try { localStorage.setItem(INVITE_KEY, token); } catch { /* the profile just won't be filled */ } }
export function rememberedInvite(): string | null { try { const t = localStorage.getItem(INVITE_KEY); return isInviteToken(t) ? t : null; } catch { return null; } }
export function forgetInvite() { try { localStorage.removeItem(INVITE_KEY); } catch { /* nothing kept */ } }
