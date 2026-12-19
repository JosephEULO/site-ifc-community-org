/** The Beta Builder scorecard on the Cloudflare data service (cloudflare/data/src/modules/builder.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockBuilder';
import { MAX_FREE_MONTHS, PARTICIPATION, type ApprovedReward, type BuilderBoard, type BuilderReward, type RewardGrant, type RewardPath, type RewardSteps, type RewardTrack, type ParticipationReason, type PointReason, type Scorecard, type TopBuilder } from './types';

const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });

type CardRow = {
  points: number; level: Scorecard['level']; next_level: Scorecard['nextLevel']; to_next: number;
  counts: { reports_sent: number; confirmed: number; fixed: number; ideas_planned: number; ideas_built: number };
  reward_path?: RewardPath | null; participation?: Partial<Scorecard['participation']>; participation_points?: number; free_months?: number; max_free_months?: number;
  rewards: { id: string; level: BuilderReward['level']; kind: BuilderReward['kind']; detail: string; path?: RewardPath | null; months?: number | null; status: BuilderReward['status']; created_at: string }[];
  recent: { reason: PointReason; points: number; created_at: string; reversed_at: string | null }[]; hide_from_top: boolean;
  steps?: StepsRow | null;
};
type StepsRow = {
  track: RewardTrack; cap: number; base_steps: number; months: number; step: number; step_kind: 'step' | 'bonus' | null;
  next_step: number | null; next_kind: 'step' | 'bonus' | null; next_points: number | null; to_next: number;
  steps: { step: number; kind: 'step' | 'bonus'; points: number; months: number; reached: boolean }[]; every_phase: boolean;
};
const stepsOf = (s: StepsRow | null | undefined): RewardSteps | null => (s ? {
  track: s.track, cap: s.cap, baseSteps: s.base_steps, months: s.months, step: s.step, stepKind: s.step_kind, nextStep: s.next_step, nextKind: s.next_kind,
  nextPoints: s.next_points, toNext: s.to_next, steps: s.steps.map((x) => ({ ...x })), everyPhase: s.every_phase,
} : null);
type GrantRow = { kind: RewardGrant['kind']; tier: RewardGrant['tier']; starts_at: string | null; ends_at: string | null };
type ApprovedRow = { id: string; profile_id: string; name: string; level: ApprovedReward['level']; path: RewardPath | null; months: number | null; track: RewardTrack | null; decided_at: string | null; grants: GrantRow[] };

export const getMyScorecard: typeof Mock.getMyScorecard = async () => {
  const r = await call<CardRow | null>('/builder/me');
  if (!r.ok || !r.value) return null;
  const c = r.value;
  return {
    points: c.points, level: c.level, nextLevel: c.next_level, toNext: c.to_next,
    counts: { reportsSent: c.counts.reports_sent, confirmed: c.counts.confirmed, fixed: c.counts.fixed, ideasPlanned: c.counts.ideas_planned, ideasBuilt: c.counts.ideas_built },
    participation: Object.fromEntries((Object.keys(PARTICIPATION) as ParticipationReason[]).map((k) => [k, c.participation?.[k] ?? 0])) as Scorecard['participation'],
    rewardPath: c.reward_path ?? null, participationPoints: c.participation_points ?? 0, freeMonths: c.free_months ?? 0, maxFreeMonths: c.max_free_months ?? MAX_FREE_MONTHS,
    rewards: c.rewards.map((x) => ({ id: x.id, level: x.level, kind: x.kind, detail: x.detail, path: x.path ?? null, months: x.months ?? null, status: x.status, createdAt: x.created_at })),
    recent: c.recent.map((x) => ({ reason: x.reason, points: x.points, createdAt: x.created_at, reversed: Boolean(x.reversed_at) })),
    hideFromTop: c.hide_from_top, steps: stepsOf(c.steps),
  };
};
export const setHideFromTop: typeof Mock.setHideFromTop = async (_c, hide) => {
  const r = await call<{ hide_from_top: boolean }>('/builder/me/prefs', { method: 'PUT', body: { hide_from_top: hide } });
  return r.ok ? { ok: true, value: { hideFromTop: r.value.hide_from_top } } : errs(r.error);
};
export const setRewardPath: typeof Mock.setRewardPath = async (_c, path) => {
  const r = await call<{ reward_path: RewardPath }>('/builder/me/prefs', { method: 'PUT', body: { reward_path: path } });
  return r.ok ? { ok: true, value: { rewardPath: r.value.reward_path } } : errs(r.error);
};
export const getTopBuilders: typeof Mock.getTopBuilders = async () => {
  const r = await call<{ profile_id: string; name: string; handle: string | null; points: number; level: TopBuilder['level'] }[]>('/builder/top');
  return r.ok ? (r.value ?? []).map((x) => ({ profileId: x.profile_id, name: x.name, handle: x.handle, points: x.points, level: x.level })) : [];
};
export const getBuilderBoard: typeof Mock.getBuilderBoard = async () => {
  const r = await call<{ on: boolean; board: { profile_id: string; name: string; points: number; level: BuilderBoard['board'][number]['level']; hidden: boolean }[];
    pending: { id: string; profile_id: string; name: string; level: BuilderBoard['pending'][number]['level']; kind: 'free_time'; path: RewardPath | null; months: number | null; created_at: string }[];
    rewards_on?: boolean; approved?: ApprovedRow[] }>('/admin/builder');
  if (!r.ok) return null;
  return {
    on: r.value.on,
    board: r.value.board.map((x) => ({ profileId: x.profile_id, name: x.name, points: x.points, level: x.level, hidden: x.hidden })),
    pending: r.value.pending.map((x) => ({ id: x.id, profileId: x.profile_id, name: x.name, level: x.level, kind: x.kind, path: x.path ?? null, months: x.months ?? null, createdAt: x.created_at })),
    rewardsOn: r.value.rewards_on === true,
    approved: (r.value.approved ?? []).map((x) => ({
      id: x.id, profileId: x.profile_id, name: x.name, level: x.level, path: x.path ?? null, months: x.months ?? null, track: x.track ?? null, decidedAt: x.decided_at ?? null,
      grants: x.grants.map((g) => ({ kind: g.kind, tier: g.tier, startsAt: g.starts_at ?? null, endsAt: g.ends_at ?? null })),
    })),
  };
};
export const adjustPoints: typeof Mock.adjustPoints = async (_c, profileId, points, reason) => {
  const r = await call<{ points: number }>('/admin/builder/adjust', { body: { profile_id: profileId, points, reason } });
  return r.ok ? { ok: true, value: { points: r.value.points } } : errs(r.error);
};
export const decideReward: typeof Mock.decideReward = async (_c, id, decision, note) => {
  const r = await call<{ status: 'approved' | 'declined' }>(`/admin/builder/rewards/${encodeURIComponent(id)}`, { body: { decision, note: note ?? null } });
  return r.ok ? { ok: true, value: { status: r.value.status } } : errs(r.error);
};
export const reverseReward: typeof Mock.reverseReward = async (_c, id, reason) => {
  const r = await call<{ status: 'reversed' }>(`/admin/builder/rewards/${encodeURIComponent(id)}/reverse`, { body: { reason } });
  return r.ok ? { ok: true, value: { status: r.value.status } } : errs(r.error);
};
