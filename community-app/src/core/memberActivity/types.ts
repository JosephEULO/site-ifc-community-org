/**
 * Member activity page (switch member_activity_page, off to start; ACT-001): the shapes the page reads, as
 * cloudflare/data/src/modules/memberActivityPage.js sends them (memberActivityRules.test.ts checks the filter list).
 */
/** The filter buttons after All, in the order the page shows them. A button shows only when it has entries. */
export const ACTIVITY_FILTERS = ['moderation', 'account', 'profile', 'posts', 'projects', 'invites', 'staff'] as const;
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number];
export type ActivityFilterOrAll = 'all' | ActivityFilter;
export const isActivityFilter = (s: string | null | undefined): s is ActivityFilterOrAll =>
  s === 'all' || (ACTIVITY_FILTERS as readonly string[]).includes(s ?? '');

/** Who acted: this member, the AI Moderator, a staff member by name, another person, someone unnamed, or the system. */
export type ActivityActor =
  | { type: 'member' | 'ai' | 'system' | 'someone' }
  | { type: 'staff' | 'person'; name: string | null };

export interface ActivityDetails {
  action?: string; area?: string; text?: string; level?: number; days?: number; postKind?: string; title?: string;
  postId?: string; projectId?: string; role?: string; version?: string; policy?: string; status?: string; removed?: boolean; onComment?: boolean;
}
export interface ActivityEntry {
  id: string;
  at: string;
  kind: string;
  category: ActivityFilter | 'other';
  staff: boolean;
  actor: ActivityActor;
  reason: string | null;
  details: ActivityDetails;
}
export interface ActivityPage {
  member: { id: string; name: string };
  /** A moderator sees the Moderation filter only. */
  scope: 'all' | 'moderation';
  filter: ActivityFilterOrAll;
  total: number;
  filters: { id: ActivityFilter; count: number }[];
  entries: ActivityEntry[];
  /** The "Load more" cursor, or null at the end. */
  next: string | null;
}
export type ActivityResult = { ok: true; value: ActivityPage } | { ok: false; error: 'off' | 'forbidden' | 'not_found' | 'failed'; message?: string };
