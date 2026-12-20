/**
 * Member actions (switch member_actions, off to start; MEM-001, owner decisions 2026-12-19): the levels, reasons and
 * shapes, as cloudflare/data/src/modules/memberActions.js keeps them (memberActionsRules.test.ts checks they match).
 */
export const LEVELS = [1, 2, 3, 4] as const;
export type Level = (typeof LEVELS)[number];
export const REASONS = ['kindness_code', 'under_review', 'threats', 'sexual_misconduct', 'unsafe_work_pressure', 'hate_speech', 'other'] as const;
export type Reason = (typeof REASONS)[number];
/** An immediate hold (L4) is only for these. */
export const L4_REASONS: readonly Reason[] = ['threats', 'sexual_misconduct', 'unsafe_work_pressure', 'hate_speech', 'under_review'];
export const APPEAL_DAYS = 14;
export const AI_HOLD_DAYS = 7;
export const L3_FIRST_DAYS = 7;
export const L3_REPEAT_DAYS = 30;

export type MemberState = 'hibernated' | 'suspended';
export interface MemberStatus { state: MemberState; level: number | null; reason: Reason | null; endsAt: string | null; byAi: boolean }
export interface QueuedSanction { id: string; profileId: string; name: string; level: number; reason: Reason; status: 'proposed' | 'pending_confirm'; byAi: boolean; createdAt: string }
export interface OpenAppeal { id: string; sanctionId: string; profileId: string; name: string; level: number; byAi: boolean; createdAt: string }
export interface MemberActionsBoard {
  on: boolean;
  statuses: Record<string, MemberStatus>;
  queued: QueuedSanction[];
  appeals: OpenAppeal[];
  emails: { template: 'member_hibernated' | 'member_suspended' | 'member_deleted'; approved: boolean }[];
}
export interface SuspendInput { level: Level; reason: Reason; note?: string }
export interface SuspendResult { status: 'active' | 'reminded' | 'pending_confirm' | 'proposed'; endsAt: string | null }

/** Whether the typed text confirms a Delete: the member's name (any case) or DELETE. */
export const confirmsDelete = (typed: string, name: string) => {
  const t = typed.trim();
  return t === 'DELETE' || (t !== '' && t.toLowerCase() === name.trim().toLowerCase());
};
