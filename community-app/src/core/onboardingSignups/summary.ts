/**
 * admin_card_v2: the three summary tiles (Agreement, Onboarding, Engagement) and the list's filters, as plain rules the
 * screen never decides for itself.
 */
import { emailStatus, WENT_OUT, type EmailStatus } from './emailStatus';
import { sequencesFor } from './sequences';
import type { OnboardingSignup, WebsiteCard } from './types';

/** Accepted (launch-v2), Update required (an older version), Pending (none stored), or Couldn't check (website unread). */
export type AgreementState = 'accepted' | 'update_required' | 'pending' | 'unknown';
export const CURRENT_AGREEMENT = 'launch-v2';
export function agreementState(site: WebsiteCard | null | undefined): AgreementState {
  if (!site) return 'unknown';
  if (!site.consent) return 'pending';
  return site.consent === CURRENT_AGREEMENT ? 'accepted' : 'update_required';
}

/** Each email of the person's sequences with its status. */
export function emailStatuses(card: OnboardingSignup) {
  return sequencesFor().map((seq) => ({ ...seq, emails: seq.emails.map((e) => ({ ...e, status: emailStatus(e, card.emails?.[e.id], card) })) }));
}

/** "2 of 8": the counted emails that went out, out of all counted emails (senders or not, as designed). */
export function onboardingProgress(card: OnboardingSignup): { done: number; total: number } {
  const counted = emailStatuses(card).flatMap((s) => s.emails).filter((e) => e.counts);
  return { done: counted.filter((e) => WENT_OUT.has(e.status)).length, total: counted.length };
}

/** The strongest thing across all the person's emails; a failure comes first because it needs action. */
export type Engagement = 'failed' | 'clicked' | 'opened' | 'delivered' | 'sent' | 'none';
const ORDER: [Engagement, EmailStatus[]][] = [
  ['failed', ['bounced', 'complained']], ['clicked', ['clicked']], ['opened', ['opened']], ['delivered', ['delivered']], ['sent', ['sent', 'untracked']],
];
export function engagement(card: OnboardingSignup): Engagement {
  const all = new Set(emailStatuses(card).flatMap((s) => s.emails.map((e) => e.status)));
  return ORDER.find(([, s]) => s.some((x) => all.has(x)))?.[0] ?? 'none';
}

/** Needs attention: an email failed, or the agreement is missing or out of date (never when the website couldn't be read). */
export function needsAttention(card: OnboardingSignup): boolean {
  if (card.status === 'joined') return false;
  if (card.approval === 'waiting') return true;
  const a = agreementState(card.website);
  return engagement(card) === 'failed' || a === 'pending' || a === 'update_required';
}

export type InvitationFilter = 'all' | 'new' | 'invited' | 'joined' | 'attention' | 'referred' | 'archived';
export const INVITATION_FILTERS: readonly InvitationFilter[] = ['all', 'new', 'invited', 'joined', 'attention', 'referred', 'archived'];
/** Archived cards show only under Archived; every other filter leaves them out. */
export function matchesFilter(card: OnboardingSignup, f: InvitationFilter): boolean {
  if (f === 'archived') return Boolean(card.archivedAt);
  if (card.archivedAt) return false;
  switch (f) {
    case 'all': return true;
    case 'attention': return needsAttention(card);
    case 'referred': return card.referral?.status === 'referred';
    default: return card.status === f;
  }
}
export function matchesSearch(card: OnboardingSignup, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return `${card.firstName} ${card.lastName} ${card.email}`.toLowerCase().includes(s);
}
