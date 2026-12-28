/**
 * admin_card_v2: the email sequences a request card shows, as settings rather than screen code, so adding email 8 or D
 * is a change here, not a redesign. Each email says whether it counts toward the onboarding progress ("2 of 8") and who
 * sends it today: 'website' (the front site's own confirmation), 'community' (the data service, so it can be resent from
 * the card), or null (not written or set up to send yet, so the card shows "Not set up", never "Scheduled").
 * Must match the data service's SERIES (emailTracking.js) and RESENDABLE (invitationCard.js); sequences.test.ts checks.
 */
import type { SeriesEmail } from './types';

export type EmailSender = 'website' | 'community' | null;
export interface SequenceEmail { id: SeriesEmail; counts: boolean; sender: EmailSender }
export interface EmailSequence { id: 'onboarding' | 'additional'; emails: SequenceEmail[] }

export const SEQUENCES: readonly EmailSequence[] = [
  { id: 'onboarding', emails: [
    { id: '0', counts: true, sender: 'website' },
    { id: '1', counts: true, sender: 'community' },
    ...(['2', '3', '4', '5', '6', '7'] as const).map((id) => ({ id, counts: true, sender: null })),
  ] },
  { id: 'additional', emails: (['A', 'B', 'C'] as const).map((id) => ({ id, counts: false, sender: null })) },
];

/** The sequence a person follows. Everyone follows the same one today; the question is asked so a second one is small. */
export const sequencesFor = (): readonly EmailSequence[] => SEQUENCES;

/** Emails the card can resend: only those this service sends (the invite). */
export const RESENDABLE_EMAILS: ReadonlySet<SeriesEmail> = new Set(
  SEQUENCES.flatMap((s) => s.emails).filter((e) => e.sender === 'community').map((e) => e.id),
);
