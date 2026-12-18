/**
 * Onboarding sign-ups (file 67, Joey Nov 17): the cards people fill in on the public front site, read and invited from
 * Admin, Members, Onboarding. The front site writes them through public.onboarding_signup with the anon key.
 */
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
