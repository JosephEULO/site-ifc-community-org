/** Member actions on the Cloudflare data service (cloudflare/data/src/modules/memberActions.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockMemberActions';
import type { MemberStatus, Reason } from './types';

const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });
const id_ = (id: string) => encodeURIComponent(id);
type StatusRow = { profile_id: string; state: 'hibernated' | 'suspended'; level: number | null; reason_key: Reason | null; ends_at: string | null; acted_by_ai: number };
type Queued = { id: string; profile_id: string; name: string; level: number; reason_key: Reason; status: 'proposed' | 'pending_confirm'; applied_by_ai: number; created_at: string };
type Appeal = { id: string; sanction_id: string; profile_id: string; name: string; level: number; applied_by_ai: number; created_at: string };
type Applied = { status: 'active' | 'reminded' | 'pending_confirm' | 'proposed'; ends_at?: string | null };

export const getMemberActionsBoard: typeof Mock.getMemberActionsBoard = async (claimed) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<{ on: boolean; statuses: StatusRow[]; queued: Queued[]; appeals: Appeal[]; emails: { template: 'member_hibernated' | 'member_suspended' | 'member_deleted'; approved: number }[] }>('/admin/member-actions');
  if (!r.ok || !r.value) return null;
  const b = r.value;
  const statuses: Record<string, MemberStatus> = {};
  for (const s of b.statuses) statuses[s.profile_id] = { state: s.state, level: s.level, reason: s.reason_key, endsAt: s.ends_at, byAi: s.acted_by_ai === 1 };
  return {
    on: b.on, statuses,
    queued: b.queued.map((q) => ({ id: q.id, profileId: q.profile_id, name: q.name, level: q.level, reason: q.reason_key, status: q.status, byAi: q.applied_by_ai === 1, createdAt: q.created_at })),
    appeals: b.appeals.map((a) => ({ id: a.id, sanctionId: a.sanction_id, profileId: a.profile_id, name: a.name, level: a.level, byAi: a.applied_by_ai === 1, createdAt: a.created_at })),
    emails: b.emails.map((e) => ({ template: e.template, approved: e.approved === 1 })),
  };
};
export const hibernateMember: typeof Mock.hibernateMember = async (_c, id) => {
  const r = await call(`/admin/members/${id_(id)}/hibernate`, { body: {} });
  return r.ok ? { ok: true, value: { state: 'hibernated' } } : errs(r.error);
};
export const wakeHibernatedMember: typeof Mock.wakeHibernatedMember = async (_c, id) => {
  const r = await call(`/admin/members/${id_(id)}/wake`, { body: {} });
  return r.ok ? { ok: true, value: { state: null } } : errs(r.error);
};
export const suspendMember: typeof Mock.suspendMember = async (_c, id, input) => {
  const r = await call<Applied>(`/admin/members/${id_(id)}/suspend`, { body: { level: input.level, reason: input.reason, note: input.note ?? '' } });
  return r.ok ? { ok: true, value: { status: r.value.status, endsAt: r.value.ends_at ?? null } } : errs(r.error);
};
export const liftSuspension: typeof Mock.liftSuspension = async (_c, id) => {
  const r = await call(`/admin/members/${id_(id)}/lift`, { body: {} });
  return r.ok ? { ok: true, value: { state: null } } : errs(r.error);
};
export const deleteMember: typeof Mock.deleteMember = async (_c, id, confirmText, reason) => {
  const r = await call(`/admin/members/${id_(id)}/delete`, { body: { confirm_text: confirmText, ...(reason ? { reason } : {}) } });
  return r.ok ? { ok: true, value: { deleted: true } } : errs(r.error);
};
export const confirmSanction: typeof Mock.confirmSanction = async (_c, id, confirmText) => {
  const r = await call<Applied>(`/admin/sanctions/${id_(id)}/confirm`, { body: { confirm_text: confirmText ?? '' } });
  return r.ok ? { ok: true, value: { status: r.value.status ?? 'active', endsAt: r.value.ends_at ?? null } } : errs(r.error);
};
export const rejectSanction: typeof Mock.rejectSanction = async (_c, id) => {
  const r = await call(`/admin/sanctions/${id_(id)}/reject`, { body: {} });
  return r.ok ? { ok: true, value: { status: 'rejected' } } : errs(r.error);
};
export const appealByLink: typeof Mock.appealByLink = async (sanctionId, token, message) => {
  const r = await call<{ id: string }>(`/sanctions/${id_(sanctionId)}/appeal-by-link`, { body: { token, message } });
  return r.ok ? { ok: true, value: { id: r.value.id } } : errs(r.error);
};
export const testMemberEmail: typeof Mock.testMemberEmail = async (_c, template) => {
  const r = await call<{ outcome: string }>(`/admin/member-action-emails/${template}/test`, { body: {} });
  return r.ok ? { ok: true, value: { outcome: r.value.outcome } } : errs(r.error);
};
export const decideAppeal: typeof Mock.decideAppeal = async (_c, id, outcome) => {
  const r = await call<{ outcome: string }>(`/admin/appeals/${id_(id)}/decide`, { body: { outcome } });
  return r.ok ? { ok: true, value: { outcome: r.value.outcome } } : errs(r.error);
};
