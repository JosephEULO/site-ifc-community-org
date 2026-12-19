/**
 * admin_card_v2: one status per email, from what Brevo reported, with one map of words, colour and icon (the owner's
 * status table, Dec 18, 2026). Strength: bounced, spam, clicked, opened, delivered, sent; then the invite sent before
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

export function emailStatus(email: SequenceEmail, events: SeriesEmailEvents | undefined, card: Pick<OnboardingSignup, 'invitedAt' | 'createdAt'>): EmailStatus {
  if (events?.bounce) return 'bounced';
  if (events?.complained) return 'complained';
  if (events?.clicks.length) return 'clicked';
  if (events?.opened.length) return 'opened';
  if (events?.delivered.length) return 'delivered';
  if (events?.sent.length) return 'sent';
  // The invite went out before Email tracking was on: the card's own invited date is real, but there is no delivery data.
  if (email.id === '1' && card.invitedAt) return 'untracked';
  // Email 0 is the website's own confirmation: it went out when they signed up, which made this card (review L3). Without
  // Email tracking (or before it was on) there is no delivery data, so it reads "Sent <date>, no tracking".
  if (email.id === '0' && card.createdAt) return 'untracked';
  return email.sender ? 'not_sent' : 'not_set_up';
}

/** The date an untracked email went out: the sign-up for email 0, the card's invited date for email 1. */
export function untrackedDate(emailId: string, card: Pick<OnboardingSignup, 'invitedAt' | 'createdAt'>): string | null {
  return emailId === '0' ? card.createdAt ?? null : emailId === '1' ? card.invitedAt ?? null : null;
}
