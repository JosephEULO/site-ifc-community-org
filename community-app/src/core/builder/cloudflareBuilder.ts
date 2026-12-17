/** The Beta Builder scorecard on the Cloudflare data service (cloudflare/data/src/modules/builder.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockBuilder';
import type { BuilderBoard, BuilderReward, PointReason, Scorecard, TopBuilder } from './types';

const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });

type CardRow = {
  points: number; level: Scorecard['level']; next_level: Scorecard['nextLevel']; to_next: number;
  counts: { reports_sent: number; confirmed: number; fixed: number; ideas_planned: number; ideas_built: number };
  rewards: { id: string; level: BuilderReward['level']; kind: BuilderReward['kind']; detail: string; status: BuilderReward['status']; created_at: string }[];
  recent: { reason: PointReason; points: number; created_at: string; reversed_at: string | null }[]; hide_from_top: boolean;
};

export const getMyScorecard: typeof Mock.getMyScorecard = async () => {
  const r = await call<CardRow | null>('/builder/me');
  if (!r.ok || !r.value) return null;
  const c = r.value;
  return {
    points: c.points, level: c.level, nextLevel: c.next_level, toNext: c.to_next,
    counts: { reportsSent: c.counts.reports_sent, confirmed: c.counts.confirmed, fixed: c.counts.fixed, ideasPlanned: c.counts.ideas_planned, ideasBuilt: c.counts.ideas_built },
    rewards: c.rewards.map((x) => ({ id: x.id, level: x.level, kind: x.kind, detail: x.detail, status: x.status, createdAt: x.created_at })),
    recent: c.recent.map((x) => ({ reason: x.reason, points: x.points, createdAt: x.created_at, reversed: Boolean(x.reversed_at) })),
    hideFromTop: c.hide_from_top,
  };
};
export const setHideFromTop: typeof Mock.setHideFromTop = async (_c, hide) => {
  const r = await call<{ hide_from_top: boolean }>('/builder/me/prefs', { method: 'PUT', body: { hide_from_top: hide } });
  return r.ok ? { ok: true, value: { hideFromTop: r.value.hide_from_top } } : errs(r.error);
};
export const getTopBuilders: typeof Mock.getTopBuilders = async () => {
  const r = await call<{ profile_id: string; name: string; handle: string | null; points: number; level: TopBuilder['level'] }[]>('/builder/top');
  return r.ok ? (r.value ?? []).map((x) => ({ profileId: x.profile_id, name: x.name, handle: x.handle, points: x.points, level: x.level })) : [];
};
export const getBuilderBoard: typeof Mock.getBuilderBoard = async () => {
  const r = await call<{ on: boolean; board: { profile_id: string; name: string; points: number; level: BuilderBoard['board'][number]['level']; hidden: boolean }[];
    pending: { id: string; profile_id: string; name: string; level: BuilderBoard['pending'][number]['level']; kind: 'free_time'; detail: string; created_at: string }[] }>('/admin/builder');
  if (!r.ok) return null;
  return {
    on: r.value.on,
    board: r.value.board.map((x) => ({ profileId: x.profile_id, name: x.name, points: x.points, level: x.level, hidden: x.hidden })),
    pending: r.value.pending.map((x) => ({ id: x.id, profileId: x.profile_id, name: x.name, level: x.level, kind: x.kind, detail: x.detail, createdAt: x.created_at })),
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
