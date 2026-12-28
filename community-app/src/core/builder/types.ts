/**
 * Beta Builder scorecard (switch beta_builder_scorecard, owner, Dec 2026): the rules, as
 * cloudflare/data/src/modules/builder.js keeps them (builderRules.test.ts checks they match), and the shapes.
 */
export const POINTS = { bug_confirmed: 10, serious: 15, first_reporter: 5, helpful: 3, idea_planned: 10, idea_done: 20, upvote: 1 } as const;
export const UPVOTE_CAP = 10;
export const DAILY_CAP = 50;
/** Points for taking part, and the most of each that count for one day of activity. */
export const PARTICIPATION = {
  post: { points: 2, perDay: 3 },
  helping: { points: 1, perDay: 5 },
  best_answer: { points: 5, perDay: 2 },
  event_going: { points: 1, perDay: 2 },
  event_attended: { points: 5, perDay: 2 },
} as const;
export const PARTICIPATION_LOOKBACK_DAYS = 30;
/** Paid membership is earned, never given at the start: N months per level on the member's chosen path, at most this many in all. */
export const MAX_FREE_MONTHS = 12;
export const LEVELS = [
  { id: 'beta_tester', points: 25, perks: ['early_access'], months: 1 },
  { id: 'beta_builder', points: 100, perks: ['early_access', 'builder_circle'], months: 3 },
  { id: 'founding_builder', points: 250, perks: ['early_access', 'builder_circle', 'roadmap_call'], months: 8 },
] as const;
/** The reward paths a member chooses from for their free months (owner, Dec 2026). Studio is not one. */
export const REWARD_PATHS = ['emerging', 'talent', 'creator', 'talent_creator'] as const;
export type BuilderLevel = (typeof LEVELS)[number]['id'];
export type ParticipationReason = keyof typeof PARTICIPATION;
export type RewardPath = (typeof REWARD_PATHS)[number];
export type PointReason = keyof typeof POINTS | ParticipationReason | 'adjust';
export const levelFor = (points: number): BuilderLevel | null => [...LEVELS].reverse().find((l) => points >= l.points)?.id ?? null;

export interface BuilderReward {
  id: string; level: BuilderLevel; kind: 'badge' | 'perks' | 'free_time'; detail: string; path: RewardPath | null; months: number | null;
  status: 'granted' | 'pending' | 'approved' | 'declined'; createdAt: string;
}
export interface Scorecard {
  points: number; level: BuilderLevel | null; nextLevel: BuilderLevel | null; toNext: number;
  counts: { reportsSent: number; confirmed: number; fixed: number; ideasPlanned: number; ideasBuilt: number };
  /** Live participation entries per reason, and their points. */
  participation: Record<ParticipationReason, number>; participationPoints: number;
  /** Months of free membership earned so far (pending or approved), and the most there can be. */
  freeMonths: number; maxFreeMonths: number;
  /** The reward path the member chose (null until they choose). */
  rewardPath: RewardPath | null;
  rewards: BuilderReward[]; recent: { reason: PointReason; points: number; createdAt: string; reversed: boolean }[]; hideFromTop: boolean;
}
export interface TopBuilder { profileId: string; name: string; handle: string | null; points: number; level: BuilderLevel | null }
export interface BuilderBoard {
  on: boolean;
  board: { profileId: string; name: string; points: number; level: BuilderLevel | null; hidden: boolean }[];
  pending: { id: string; profileId: string; name: string; level: BuilderLevel; kind: 'free_time'; path: RewardPath | null; months: number | null; createdAt: string }[];
}
