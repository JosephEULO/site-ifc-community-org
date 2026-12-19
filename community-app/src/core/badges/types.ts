/**
 * Badges (Joey, Nov 17: "Build badges"; file 68). A badge is for something a member has done, not a score level, and
 * stays once earned. Each one is private to its member until they pin it; pinned badges show on their profile.
 */
export const BADGE_IDS = ['profile_ready', 'first_post', 'ten_comments', 'first_connection', 'first_project', 'joined_crew',
  'first_challenge_entry', 'first_event', 'fellow_starter', 'collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3',
  'collective_fellow_4', 'beta_tester', 'beta_builder', 'founding_builder', 'luminary'] as const;
export type BadgeId = (typeof BADGE_IDS)[number];

/**
 * Luminary, the top badge (Joey, Nov 29-30: a badge named Luminary for a SparkScore of 100, with a pop-up, in the festival
 * laurel style). Earned the first time a member's SparkScore reaches 100 and kept if it dips later. Its own switch,
 * luminary_badge, starts off; it shows only while the SparkScore is on too. It has its own art (LuminaryMark), not a clapper.
 */
export const TOP_BADGE = 'luminary' satisfies BadgeId;
export type ClapperBadgeId = Exclude<BadgeId, typeof TOP_BADGE>;

/** The icon inside each badge's clapper (design-system Icon names). */
export const BADGE_ICON: Record<ClapperBadgeId, 'creator' | 'pen' | 'comment' | 'link' | 'projects' | 'users' | 'challenges' | 'events' | 'heart' | 'bug' | 'bulb' | 'spark'> = {
  profile_ready: 'creator',
  first_post: 'pen',
  ten_comments: 'comment',
  first_connection: 'link',
  first_project: 'projects',
  joined_crew: 'users',
  first_challenge_entry: 'challenges',
  first_event: 'events',
  fellow_starter: 'link',
  collective_fellow_1: 'heart',
  collective_fellow_2: 'heart',
  collective_fellow_3: 'heart',
  collective_fellow_4: 'heart',
  // Beta Builder levels (switch beta_builder_scorecard): given by the scorecard, shown while it is on.
  beta_tester: 'bug',
  beta_builder: 'bulb',
  founding_builder: 'spark',
};
export const BUILDER_BADGES = ['beta_tester', 'beta_builder', 'founding_builder'] as const satisfies readonly BadgeId[];
export const isBuilderBadge = (id: BadgeId): boolean => (BUILDER_BADGES as readonly string[]).includes(id);

/**
 * Collective Fellow (switch collective_fellow, off to start; cloudflare/data/src/modules/badges.js): an effort badge for
 * 10 people "Invited" through the member's link, and four levels for 5, 10, 20 and 50 people who "Became members". Kept
 * once earned. Each opens a pop-up (FellowDialog). The ids stay; the names live in badges.json, so they're easy to rename.
 */
export const FELLOW_BADGES = ['fellow_starter', 'collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3', 'collective_fellow_4'] as const satisfies readonly BadgeId[];
export type FellowBadgeId = (typeof FELLOW_BADGES)[number];
export const isFellowBadge = (id: BadgeId): id is FellowBadgeId => (FELLOW_BADGES as readonly string[]).includes(id);
/** What each one needs: people Invited (the starter badge) or people who Became members (the four levels). */
export const FELLOW_NEEDS: Record<FellowBadgeId, { invited?: number; joined?: number }> = {
  fellow_starter: { invited: 10 }, collective_fellow_1: { joined: 5 }, collective_fellow_2: { joined: 10 }, collective_fellow_3: { joined: 20 }, collective_fellow_4: { joined: 50 },
};
/** The level's numeral on the badge (the starter badge has none). */
export const FELLOW_LEVEL: Partial<Record<FellowBadgeId, string>> = { collective_fellow_1: 'I', collective_fellow_2: 'II', collective_fellow_3: 'III', collective_fellow_4: 'IV' };

/** One of the member's own badges: when it was earned (null: not yet) and whether it's pinned to their profile. */
export interface MyBadge { id: BadgeId; earnedAt: string | null; pinned: boolean }
/** A badge someone pinned, as anyone sees it on their profile. */
export interface PinnedBadge { id: BadgeId; earnedAt: string }

export const isBadgeId = (id: unknown): id is BadgeId => typeof id === 'string' && (BADGE_IDS as readonly string[]).includes(id);
