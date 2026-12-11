/**
 * Badges (Joey, Nov 17: "Build badges"; file 68). A badge is for something a member has done, not a score level, and
 * stays once earned. Each one is private to its member until they pin it; pinned badges show on their profile.
 */
export const BADGE_IDS = ['profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project', 'joined_crew',
  'first_challenge_entry', 'first_event', 'luminary'] as const;
export type BadgeId = (typeof BADGE_IDS)[number];

/**
 * Luminary, the top badge (Joey, Nov 29-30: a badge named Luminary for a SparkScore of 100, with a pop-up, in the festival
 * laurel style). Earned the first time a member's SparkScore reaches 100 and kept if it dips later. Its own switch,
 * luminary_badge, starts off; it shows only while the SparkScore is on too. It has its own art (LuminaryMark), not a clapper.
 */
export const TOP_BADGE = 'luminary' satisfies BadgeId;
export type ClapperBadgeId = Exclude<BadgeId, typeof TOP_BADGE>;

/** The icon inside each badge's clapper (design-system Icon names). */
export const BADGE_ICON: Record<ClapperBadgeId, 'creator' | 'pen' | 'comment' | 'link' | 'projects' | 'users' | 'challenges' | 'events'> = {
  profile_ready: 'creator',
  first_post: 'pen',
  ten_comments: 'comment',
  first_connection: 'link',
  first_project: 'projects',
  joined_crew: 'users',
  first_challenge_entry: 'challenges',
  first_event: 'events',
};

/** One of the member's own badges: when it was earned (null: not yet) and whether it's pinned to their profile. */
export interface MyBadge { id: BadgeId; earnedAt: string | null; pinned: boolean }
/** A badge someone pinned, as anyone sees it on their profile. */
export interface PinnedBadge { id: BadgeId; earnedAt: string }

export const isBadgeId = (id: unknown): id is BadgeId => typeof id === 'string' && (BADGE_IDS as readonly string[]).includes(id);
