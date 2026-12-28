/**
 * The Founding Member rule (switch founding_member_badge), the same as the data service's
 * cloudflare/data/src/modules/foundingMember.js: an account created before 2027-01-01T05:00:00Z, midnight in New York on
 * Jan 1, 2027, is a Founding Member. A hand-set grant or revoke by the Super Admin wins over the join date.
 */
export const FOUNDING_CUTOFF = '2027-01-01T05:00:00.000Z';
const CUTOFF_MS = Date.parse(FOUNDING_CUTOFF);

/** A Super Admin's hand-set exception; 'auto' (no exception) follows the join date. */
export type FoundingStatus = 'granted' | 'revoked' | 'auto';

/** Whether an account created at `createdAt` is a Founding Member. An unreadable or missing date is not before the cutoff. */
export function isFoundingMember(createdAt: string | null | undefined, override: FoundingStatus | null = null): boolean {
  if (override === 'granted') return true;
  if (override === 'revoked') return false;
  const t = Date.parse(createdAt ?? '');
  return Number.isFinite(t) && t < CUTOFF_MS;
}
