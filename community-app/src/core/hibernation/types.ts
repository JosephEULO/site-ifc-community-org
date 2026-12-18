/**
 * Account hibernation (switch account_hibernation, owner, Dec 2026): the rules, as
 * cloudflare/data/src/modules/hibernation.js keeps them (hibernationRules.test.ts checks they match), and the shapes.
 */
/** Days without activity before an account is hibernated (owner to confirm). */
export const INACTIVE_DAYS = 60;
/** How many days before that the member is warned. */
export const WARN_DAYS_BEFORE = 7;

export interface HibernationRow { profileId: string; name: string; handle: string | null; lastActiveAt: string | null; warnedAt: string | null; hibernatedAt: string | null }
export interface HibernationBoard {
  on: boolean; inactiveDays: number; warnDays: number;
  counts: { hibernated: number; warned: number; exempt: number };
  hibernated: HibernationRow[]; warned: HibernationRow[]; exempt: HibernationRow[];
}
