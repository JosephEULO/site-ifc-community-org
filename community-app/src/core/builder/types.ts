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

/**
 * The rewards engine (switch beta_rewards, a feature of the scorecard that needs Beta points on; owner, Dec 2026), as
 * cloudflare/data/src/modules/betaRewards.js keeps it: Beta points reach steps, each one free month of the member's
 * Collective+ option. Founding Members have 12 steps, Beta Testers 6, then up to 4 bonus steps every 100 points and one
 * more month for testing in every phase. Never more than these months in all (earlier free months count too).
 */
export const REWARD_CAPS = { founding: 18, pilot: 12 } as const;
export const REWARD_BASE_STEPS = { founding: 12, pilot: 6 } as const;
export const REWARD_STEP_POINTS = {
  founding: [25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700, 800, 900, 1000, 1100],
  pilot: [25, 60, 100, 150, 200, 260, 360, 460, 560, 660],
} as const;
export type RewardTrack = keyof typeof REWARD_CAPS;
/** A reward's level: one of the earlier levels, a step (step_N), a bonus step (bonus_K, from 1) or the every-phase month. */
export type RewardLevel = BuilderLevel | `step_${number}` | `bonus_${number}` | 'every_phase' | 'tester_of_phase';
export type RewardStatus = 'granted' | 'pending' | 'approved' | 'declined' | 'reversed';
export interface RewardStep { step: number; kind: 'step' | 'bonus'; points: number; months: number; reached: boolean }
/** The member's place on their track (null while beta_rewards is off). */
export interface RewardSteps {
  track: RewardTrack; cap: number; baseSteps: number; months: number;
  step: number; stepKind: 'step' | 'bonus' | null; nextStep: number | null; nextKind: 'step' | 'bonus' | null; nextPoints: number | null; toNext: number;
  steps: RewardStep[]; everyPhase: boolean;
}
/** What an approved month started: a Collective+ extra, the member's Emerging grant extended, or nothing (already covered). */
export interface RewardGrant { kind: 'extra' | 'tier_grant' | 'covered'; tier: 'storyteller' | 'talent' | 'filmmaker'; startsAt: string | null; endsAt: string | null }
export interface ApprovedReward {
  id: string; profileId: string; name: string; level: RewardLevel; path: RewardPath | null; months: number | null; track: RewardTrack | null; decidedAt: string | null;
  grants: RewardGrant[];
}

export interface BuilderReward {
  id: string; level: RewardLevel; kind: 'badge' | 'perks' | 'free_time'; detail: string; path: RewardPath | null; months: number | null;
  status: RewardStatus; createdAt: string;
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
  /** The rewards engine's steps (null while beta_rewards is off). */
  steps: RewardSteps | null;
}
export interface TopBuilder { profileId: string; name: string; handle: string | null; points: number; level: BuilderLevel | null }
export interface BuilderBoard {
  on: boolean;
  board: { profileId: string; name: string; points: number; level: BuilderLevel | null; hidden: boolean }[];
  pending: { id: string; profileId: string; name: string; level: RewardLevel; kind: 'free_time'; path: RewardPath | null; months: number | null; createdAt: string }[];
  /** With beta_rewards on: approved months start right away, and approved ones can be reversed with a reason. */
  rewardsOn: boolean;
  approved: ApprovedReward[];
}
