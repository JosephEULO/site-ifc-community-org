/**
 * The preview's account hibernation, as cloudflare/data/src/modules/hibernation.js keeps it, for the Super Admin's panel.
 * The preview has no sign-in history, so nobody is hibernated unless a test says so (demoHibernate). Kept for this visit
 * only: nothing about members is written to the browser's storage.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getMemberById } from '../api/mockApi';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { INACTIVE_DAYS, WARN_DAYS_BEFORE, type HibernationBoard, type HibernationRow } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 60;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(message: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [message] });

interface State { lastActiveAt: string | null; warnedAt: string | null; hibernatedAt: string | null; exempt: boolean }
let rows = new Map<string, State>();
let audit: { actorId: string; action: string; target: string; before: unknown; after: unknown }[] = [];

export function resetDemoHibernation(): void { rows = new Map(); audit = []; }
export const demoHibernationAudit = () => audit;
/** For tests: mark a member warned or hibernated. */
export function demoHibernate(profileId: string, state: 'warned' | 'hibernated' = 'hibernated'): void {
  const now = new Date().toISOString();
  rows.set(profileId, { lastActiveAt: null, exempt: false, warnedAt: now, hibernatedAt: state === 'hibernated' ? now : null });
}

const on = () => adminStore.isModuleOn('account_hibernation');
const me = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);
const rowOf = (id: string, s: State): HibernationRow => ({
  profileId: id, name: getMemberById(id)?.displayName ?? '', handle: getMemberById(id)?.handle ?? null,
  lastActiveAt: s.lastActiveAt, warnedAt: s.warnedAt, hibernatedAt: s.hibernatedAt,
});

export function getHibernationBoard(claimed: Viewer): Promise<HibernationBoard | null> {
  if (!isSuperAdmin(me(claimed))) return delay(null);
  const all = [...rows.entries()];
  const hibernated = all.filter(([, s]) => s.hibernatedAt).map(([id, s]) => rowOf(id, s));
  const warned = all.filter(([, s]) => s.warnedAt && !s.hibernatedAt).map(([id, s]) => rowOf(id, s));
  const exempt = all.filter(([, s]) => s.exempt).map(([id, s]) => rowOf(id, s));
  return delay({ on: on(), inactiveDays: INACTIVE_DAYS, warnDays: WARN_DAYS_BEFORE, counts: { hibernated: hibernated.length, warned: warned.length, exempt: exempt.length }, hibernated, warned, exempt });
}

export function wakeMember(claimed: Viewer, profileId: string): Promise<WriteResult<{ hibernated: false }>> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can do that.');
  const s = rows.get(profileId);
  if (!s || (!s.hibernatedAt && !s.warnedAt)) return fail('That member isn’t hibernated.');
  rows.set(profileId, { ...s, hibernatedAt: null, warnedAt: null, lastActiveAt: new Date().toISOString() });
  audit.push({ actorId: v.member!.id, action: 'hibernation_wake', target: profileId, before: { hibernated_at: s.hibernatedAt, warned_at: s.warnedAt }, after: { hibernated_at: null, warned_at: null } });
  return delay({ ok: true, value: { hibernated: false } });
}

export function setExempt(claimed: Viewer, profileId: string, exempt: boolean, reason: string): Promise<WriteResult<{ exempt: boolean }>> {
  const v = me(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin can do that.');
  if (!reason.trim()) return fail('Say why.');
  if (!getMemberById(profileId)) return fail('Choose a member.');
  const s = rows.get(profileId) ?? { lastActiveAt: null, warnedAt: null, hibernatedAt: null, exempt: false };
  rows.set(profileId, exempt ? { ...s, exempt: true, warnedAt: null, hibernatedAt: null } : { ...s, exempt: false });
  audit.push({ actorId: v.member!.id, action: exempt ? 'hibernation_exempt' : 'hibernation_unexempt', target: profileId, before: { exempt: s.exempt, hibernated: Boolean(s.hibernatedAt) }, after: { exempt, reason: reason.trim() } });
  return delay({ ok: true, value: { exempt } });
}
