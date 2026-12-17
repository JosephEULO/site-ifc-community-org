/**
 * Beta Builder scorecard (switch beta_builder_scorecard, owner, Dec 2026): the rules, as
 * cloudflare/data/src/modules/builder.js keeps them (builderRules.test.ts checks they match), and the shapes.
 */
export const POINTS = { bug_confirmed: 10, serious: 15, first_reporter: 5, helpful: 3, idea_planned: 10, idea_done: 20, upvote: 1 } as const;
export const UPVOTE_CAP = 10;
export const DAILY_CAP = 50;
export const LEVELS = [
  { id: 'beta_tester', points: 25, perks: ['early_access'], freeDays: 0 },
  { id: 'beta_builder', points: 100, perks: ['early_access', 'builder_circle'], freeDays: 30 },
  { id: 'founding_builder', points: 250, perks: ['early_access', 'builder_circle', 'roadmap_call'], freeDays: 90 },
] as const;
export type BuilderLevel = (typeof LEVELS)[number]['id'];
export type PointReason = keyof typeof POINTS | 'adjust';
export const levelFor = (points: number): BuilderLevel | null => [...LEVELS].reverse().find((l) => points >= l.points)?.id ?? null;

export interface BuilderReward { id: string; level: BuilderLevel; kind: 'badge' | 'perks' | 'free_time'; detail: string; status: 'granted' | 'pending' | 'approved' | 'declined'; createdAt: string }
export interface Scorecard {
  points: number; level: BuilderLevel | null; nextLevel: BuilderLevel | null; toNext: number;
  counts: { reportsSent: number; confirmed: number; fixed: number; ideasPlanned: number; ideasBuilt: number };
  rewards: BuilderReward[]; recent: { reason: PointReason; points: number; createdAt: string; reversed: boolean }[]; hideFromTop: boolean;
}
export interface TopBuilder { profileId: string; name: string; handle: string | null; points: number; level: BuilderLevel | null }
export interface BuilderBoard {
  on: boolean;
  board: { profileId: string; name: string; points: number; level: BuilderLevel | null; hidden: boolean }[];
  pending: { id: string; profileId: string; name: string; level: BuilderLevel; kind: 'free_time'; detail: string; createdAt: string }[];
}
