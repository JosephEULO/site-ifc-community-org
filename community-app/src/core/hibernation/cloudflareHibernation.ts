/** Account hibernation on the Cloudflare data service (cloudflare/data/src/modules/hibernation.js). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockHibernation';
import type { HibernationRow } from './types';

const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });
type Row = { profile_id: string; name: string; handle: string | null; last_active_at: string | null; warned_at: string | null; hibernated_at: string | null };
const rowOf = (r: Row): HibernationRow => ({ profileId: r.profile_id, name: r.name, handle: r.handle, lastActiveAt: r.last_active_at, warnedAt: r.warned_at, hibernatedAt: r.hibernated_at });

export const getHibernationBoard: typeof Mock.getHibernationBoard = async () => {
  const r = await call<{ on: boolean; inactive_days: number; warn_days: number; counts: { hibernated: number; warned: number; exempt: number }; hibernated: Row[]; warned: Row[]; exempt: Row[] }>('/admin/hibernation');
  if (!r.ok || !r.value) return null;
  const b = r.value;
  return { on: b.on, inactiveDays: b.inactive_days, warnDays: b.warn_days, counts: b.counts, hibernated: b.hibernated.map(rowOf), warned: b.warned.map(rowOf), exempt: b.exempt.map(rowOf) };
};
export const wakeMember: typeof Mock.wakeMember = async (_c, profileId) => {
  const r = await call<{ hibernated: false }>(`/admin/hibernation/${encodeURIComponent(profileId)}/wake`, { body: {} });
  return r.ok ? { ok: true, value: { hibernated: false } } : errs(r.error);
};
export const setExempt: typeof Mock.setExempt = async (_c, profileId, exempt, reason) => {
  const r = await call<{ exempt: boolean }>(`/admin/hibernation/${encodeURIComponent(profileId)}/exempt`, { body: { exempt, reason } });
  return r.ok ? { ok: true, value: { exempt: r.value.exempt } } : errs(r.error);
};
