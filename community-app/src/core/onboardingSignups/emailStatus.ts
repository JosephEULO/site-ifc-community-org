/**
 * admin_card_v2: one status per email, from what Brevo reported, with one map of words, colour and icon (the owner's
 * status table, Dec 18, 2026). Strength: bounced, spam, clicked, opened, delivered, sent; then the invite recorded as sent before
 * tracking was on ("Sent <date>, no tracking"), then Not sent (has a sender) or Not set up (no sender yet). Nothing is
 * shown as Scheduled until a real schedule exists.
 */
import type { SequenceEmail } from './sequences';
import type { OnboardingSignup, SeriesEmailEvents } from './types';

export type EmailStatus = 'bounced' | 'complained' | 'clicked' | 'opened' | 'delivered' | 'sent' | 'untracked' | 'scheduled' | 'not_sent' | 'not_set_up';
export type StatusTone = 'gray' | 'amber' | 'blue' | 'green' | 'red';
export type StatusIcon = 'envelope' | 'clock' | 'send' | 'envelopeCheck' | 'envelopeOpen' | 'cursorClick' | 'warning';

export const STATUS_LOOK: Record<EmailStatus, { tone: StatusTone; icon: StatusIcon }> = {
  not_sent: { tone: 'gray', icon: 'envelope' },
  not_set_up: { tone: 'gray', icon: 'envelope' },
  scheduled: { tone: 'amber', icon: 'clock' },
  sent: { tone: 'blue', icon: 'send' },
  untracked: { tone: 'blue', icon: 'send' },
  delivered: { tone: 'green', icon: 'envelopeCheck' },
  opened: { tone: 'green', icon: 'envelopeOpen' },
  clicked: { tone: 'green', icon: 'cursorClick' },
  bounced: { tone: 'red', icon: 'warning' },
  complained: { tone: 'red', icon: 'warning' },
};

/** Text colour per tone (design tokens; gold stays for buttons and links). */
export const TONE_TEXT: Record<StatusTone, string> = {
  gray: 'text-muted', amber: 'text-warning', blue: 'text-info', green: 'text-success', red: 'text-danger',
};

/** Statuses that mean the email went out (count toward "x of 8"). */
export const WENT_OUT: ReadonlySet<EmailStatus> = new Set(['bounced', 'complained', 'clicked', 'opened', 'delivered', 'sent', 'untracked']);

/**
 * Only what was RECORDED counts as sent (owner, Dec 20, 2026: cards said "Sent Dec 19" for confirmations that never went
 * out; the website's sign-up emails were switched off). Email 0 is never assumed from the sign-up date: it reads sent only
 * from Brevo's events. Email 1 without events reads "Sent <date>, no tracking" only when the data service recorded the invite
 * going out (card.inviteSentAt, from the audit log; onboardingShared.js inviteSendsFor), never from invitedAt alone.
 */
export function emailStatus(email: SequenceEmail, events: SeriesEmailEvents | undefined, card: Pick<OnboardingSignup, 'inviteSentAt'>): EmailStatus {
  if (events?.bounce) return 'bounced';
  if (events?.complained) return 'complained';
  if (events?.clicks.length) return 'clicked';
  if (events?.opened.length) return 'opened';
  if (events?.delivered.length) return 'delivered';
  if (events?.sent.length) return 'sent';
  // The invite went out (recorded) before Email tracking was on, or while it is off: there is no delivery data.
  if (email.id === '1' && card.inviteSentAt) return 'untracked';
  return email.sender ? 'not_sent' : 'not_set_up';
}

/** The date an untracked email went out: the recorded invite send for email 1; no other email is ever untracked. */
export function untrackedDate(emailId: string, card: Pick<OnboardingSignup, 'inviteSentAt'>): string | null {
  return emailId === '1' ? card.inviteSentAt ?? null : null;
}
