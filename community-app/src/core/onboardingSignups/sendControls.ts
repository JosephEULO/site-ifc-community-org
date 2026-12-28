/**
 * email_send_controls (EMAILSEND-001): the rules the Send, Resend and Batch send controls follow, decided here and not in
 * the screens. Off (or admin_card_v2 off), nothing here shows and the card is exactly as before.
 *   * Which emails can go from the card: only those this service sends (the invite, email 1). Email 0 is sent by the
 *     website; 2 to 7 and A to C aren't set up yet.
 *   * A card's own reason not to send: joined, archived, unsubscribed (or marked as spam), no address.
 *   * Send now when it never went out (as recorded), Resend when it did.
 *   * The onboarding emails read 1 to 8 on screen; their ids (0 to 7) stay the same everywhere else.
 */
import { adminStore } from '../api/adminStore';
import { WENT_OUT, type EmailStatus } from './emailStatus';
import { RESENDABLE_EMAILS, SEQUENCES } from './sequences';
import type { OnboardingSignup, SeriesEmail } from './types';

export const sendControlsOn = (): boolean => adminStore.isModuleOn('email_send_controls') && adminStore.isModuleOn('admin_card_v2');

/** The emails a batch can send (set up and sent by this service), in order. */
export const SENDABLE_EMAILS: readonly SeriesEmail[] = SEQUENCES.flatMap((s) => s.emails).map((e) => e.id).filter((id) => RESENDABLE_EMAILS.has(id));

/** The number an email shows: the onboarding series as 1 to 8 (id 0 is 1); the additional emails keep their letters. */
export function displayNumber(id: SeriesEmail): string {
  const n = Number(id);
  return Number.isInteger(n) && /^[0-7]$/.test(id) ? String(n + 1) : id;
}

export type SendBlock = 'website' | 'not_set_up' | 'joined' | 'archived' | 'unsubscribed' | 'no_email';
export type SendState = { action: 'send' | 'resend' } | { action: null; reason: SendBlock };

export const isUnsubscribed = (c: Pick<OnboardingSignup, 'emails'>): boolean => Object.values(c.emails ?? {}).some((e) => Boolean(e?.unsubscribed || e?.complained));

/** What the card can do with this email now. */
export function sendState(c: Pick<OnboardingSignup, 'status' | 'archivedAt' | 'email' | 'emails'>, id: SeriesEmail, status: EmailStatus): SendState {
  if (id === '0') return { action: null, reason: 'website' };
  if (!RESENDABLE_EMAILS.has(id)) return { action: null, reason: 'not_set_up' };
  if (c.status === 'joined') return { action: null, reason: 'joined' };
  if (c.archivedAt) return { action: null, reason: 'archived' };
  if (isUnsubscribed(c)) return { action: null, reason: 'unsubscribed' };
  if (!String(c.email ?? '').trim()) return { action: null, reason: 'no_email' };
  return { action: WENT_OUT.has(status) ? 'resend' : 'send' };
}

/** The preview page for one person's email (opened in a new tab; Super Admin only). */
export const previewPath = (signupId: string, id: SeriesEmail): string =>
  `/admin/email-preview?signup=${encodeURIComponent(signupId)}&email=${encodeURIComponent(id)}`;
