/**
 * The preview's member actions, as cloudflare/data/src/modules/memberActions.js keeps them, for the Super Admin's menu.
 * Kept for this visit only. Delete removes the member from the preview's member list (their card goes).
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getMemberById } from '../api/mockApi';
import { store } from '../api/store';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { L3_FIRST_DAYS, L3_REPEAT_DAYS, L4_REASONS, confirmsDelete, type MemberActionsBoard, type MemberStatus, type Reason, type SuspendInput, type SuspendResult } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 60;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });
const DAY = 86400e3;

let statuses = new Map<string, MemberStatus>();
let pastL3 = new Map<string, number>();
let log: { actorId: string; action: string; target: string }[] = [];

export function resetDemoMemberActions(): void { statuses = new Map(); pastL3 = new Map(); log = []; }
export const demoMemberActionsLog = () => log;

const on = () => adminStore.isModuleOn('member_actions');
const me = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);
function guard(claimed: Viewer, id: string): string | null {
  const v = me(claimed);
  if (!on()) return 'This feature is switched off right now.';
  if (!isSuperAdmin(v)) return 'Only the Super Admin can do that.';
  const m = getMemberById(id);
  if (!m || m.deletedAt) return 'Choose a member.';
  if (m.id === v.member?.id) return 'You can’t do that to your own account.';
  return null;
}

export function getMemberActionsBoard(claimed: Viewer): Promise<MemberActionsBoard | null> {
  if (!isSuperAdmin(me(claimed))) return delay(null);
  return delay({
    on: on(), statuses: Object.fromEntries(statuses), queued: [], appeals: [],
    emails: [{ template: 'member_deleted', approved: false }, { template: 'member_hibernated', approved: false }, { template: 'member_suspended', approved: false }],
  });
}

export function hibernateMember(claimed: Viewer, id: string): Promise<WriteResult<{ state: 'hibernated' }>> {
  const no = guard(claimed, id);
  if (no) return fail(no);
  if (getMemberById(id)?.platformRole === 'super_admin') return fail('A Super Admin can’t be hibernated. Change their role first.');
  if (statuses.has(id)) return fail('That member is already hibernated or suspended.');
  statuses.set(id, { state: 'hibernated', level: null, reason: null, endsAt: null, byAi: false });
  log.push({ actorId: claimed.member!.id, action: 'member_hibernated', target: id });
  return delay({ ok: true, value: { state: 'hibernated' } });
}

export function wakeHibernatedMember(claimed: Viewer, id: string): Promise<WriteResult<{ state: null }>> {
  const no = guard(claimed, id);
  if (no) return fail(no);
  if (statuses.get(id)?.state !== 'hibernated') return fail('That member isn’t hibernated.');
  statuses.delete(id);
  log.push({ actorId: claimed.member!.id, action: 'member_woken', target: id });
  return delay({ ok: true, value: { state: null } });
}

export function suspendMember(claimed: Viewer, id: string, input: SuspendInput): Promise<WriteResult<SuspendResult>> {
  const no = guard(claimed, id);
  if (no) return fail(no);
  if (input.reason === 'other' && !input.note?.trim()) return fail('Say why.');
  if (input.level === 4 && !L4_REASONS.includes(input.reason)) return fail('An immediate hold is for threats, sexual misconduct, unsafe-work pressure, hate speech, or a review.');
  if (getMemberById(id)?.platformRole === 'super_admin' && input.level >= 2) {
    log.push({ actorId: claimed.member!.id, action: 'member_suspension_pending_confirm', target: id });
    return delay({ ok: true, value: { status: 'pending_confirm', endsAt: null } });
  }
  const action = ['member_reminder', 'member_warning', 'member_suspended', 'member_hold'][input.level - 1]!;
  log.push({ actorId: claimed.member!.id, action, target: id });
  if (input.level === 1) return delay({ ok: true, value: { status: 'reminded', endsAt: null } });
  if (input.level === 2) return delay({ ok: true, value: { status: 'active', endsAt: null } });
  const days = input.level === 3 ? ((pastL3.get(id) ?? 0) > 0 ? L3_REPEAT_DAYS : L3_FIRST_DAYS) : null;
  if (input.level === 3) pastL3.set(id, (pastL3.get(id) ?? 0) + 1);
  const endsAt = days ? new Date(Date.now() + days * DAY).toISOString() : null;
  statuses.set(id, { state: 'suspended', level: input.level, reason: input.reason, endsAt, byAi: false });
  return delay({ ok: true, value: { status: 'active', endsAt } });
}

export function liftSuspension(claimed: Viewer, id: string): Promise<WriteResult<{ state: null }>> {
  const no = guard(claimed, id);
  if (no) return fail(no);
  if (statuses.get(id)?.state !== 'suspended') return fail('That member isn’t suspended.');
  statuses.delete(id);
  log.push({ actorId: claimed.member!.id, action: 'member_suspension_lifted', target: id });
  return delay({ ok: true, value: { state: null } });
}

/** The reason only goes on the data service's removal record; the preview keeps none. */
export function deleteMember(claimed: Viewer, id: string, confirmText: string, _reason?: Reason): Promise<WriteResult<{ deleted: true }>> {
  const no = guard(claimed, id);
  if (no) return fail(no);
  const m = getMemberById(id)!;
  if (m.platformRole === 'super_admin') return fail('A Super Admin can’t be deleted. Change their role first.');
  if (!confirmsDelete(confirmText, m.displayName)) return fail('Type the member’s name, or DELETE, to confirm.');
  store.upsert({ ...m, deletedAt: new Date().toISOString() });
  statuses.delete(id);
  log.push({ actorId: claimed.member!.id, action: 'member_removed', target: id });
  return delay({ ok: true, value: { deleted: true } });
}

const queueNotInPreview = <T,>(): Promise<WriteResult<T>> => fail('Nothing to confirm in the preview.');
export const confirmSanction = (_c: Viewer, _id: string, _confirmText?: string): Promise<WriteResult<SuspendResult>> => queueNotInPreview();
export const rejectSanction = (_c: Viewer, _id: string): Promise<WriteResult<{ status: 'rejected' }>> => queueNotInPreview();

/** The preview has no emailed links: an appeal by link always says the link isn't valid. */
export const appealByLink = (_sanctionId: string, _token: string, _message: string): Promise<WriteResult<{ id: string }>> => fail('This appeal link isn’t valid.');

/** The preview sends no email. */
export const testMemberEmail = (_c: Viewer, _template: 'member_hibernated' | 'member_suspended' | 'member_deleted'): Promise<WriteResult<{ outcome: string }>> => fail('The preview sends no email.');

export const decideAppeal = (_c: Viewer, _id: string, _outcome: 'upheld' | 'overturned'): Promise<WriteResult<{ outcome: string }>> => fail('Nothing to decide in the preview.');
