/**
 * ifc auditions (Joey, Dec 13, 2026: "Community module"): five features under Casting calls, each with its own switch,
 * all starting off. The data service's twin is cloudflare/data/src/modules/auditions.js (migrations/0080_casting_auditions.sql).
 */
export const AUDITION_SWITCH_IDS = ['casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room'] as const;
export type AuditionSwitchId = (typeof AUDITION_SWITCH_IDS)[number];
export interface AuditionSwitches { selfTapes: boolean; openWindow: boolean; rulesSides: boolean; fairPlay: boolean; reviewRoom: boolean }

/** How a role pays, from the Actor's Bill of Rights (section 3), plus credit. */
export const FAIR_PLAY_COMP = ['day_rate', 'deferred', 'profit', 'equity', 'exchange', 'investment', 'credit'] as const;
export type FairPlayComp = (typeof FAIR_PLAY_COMP)[number];
export interface FairPlay { comp: FairPlayComp[]; rate: string; workCopy: string; credit: string; abor: boolean }
export const blankFairPlay = (): FairPlay => ({ comp: [], rate: '', workCopy: '', credit: 'On screen and IMDb', abor: true });

export const TAPE_SECONDS = [15, 30, 45, 60, 90, 120] as const;
export const AUDITION_LIMITS = { rules: 1500, sides: 3000, line: 120, note: 1000 } as const;
export interface RoleExtras { tapeSeconds?: number; sides?: string }

/** A call's audition details, as the switches allow (a part whose switch is off is left out). */
export interface AuditionDetails {
  switches: AuditionSwitches;
  /** The call asks for a self-tape (Self-tapes on and the call's audition is a self-tape). */
  takesTapes: boolean;
  roles: Record<string, RoleExtras>;
  opensOn?: string | null;
  rules?: string;
  fairPlay?: FairPlay | null;
}
export interface AuditionInput { opensOn?: string | null; rules?: string; fairPlay?: FairPlay | null; roles?: Record<string, RoleExtras> }

/** What an actor confirms when they send a self-tape. */
export interface TapeConfirmations { slated?: boolean; adult?: boolean; agreedRules?: boolean }

/** The poster's private review of one tape. */
export interface AuditionReview { applicationId: string; stars: number; note: string; callbackAt: string | null; slated: boolean; adult: boolean; agreedRules: boolean }
export interface ReviewInput { stars?: number; note?: string; callbackAt?: string | null }
export interface MyCallback { applicationId: string; callbackAt: string }

export const noSwitches = (): AuditionSwitches => ({ selfTapes: false, openWindow: false, rulesSides: false, fairPlay: false, reviewRoom: false });
