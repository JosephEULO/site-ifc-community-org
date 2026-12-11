/**
 * The Members page extras on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service ports
 * 20261116140000_members_directory.sql and role_group_counts one for one (data-worker/src/modules/people.js) and answers
 * in the same shapes the Supabase table reads and functions did, so these shape rows exactly as ./supabaseDirectory.ts.
 */
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockDirectory';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });
const done = (r: { ok: true } | { ok: false; error: DataError }): WriteResult<void> => (r.ok ? { ok: true, value: undefined } : fail(r.error));

export const getSavedMembers: typeof Mock.getSavedMembers = async (claimed) => {
  if (!claimed.member) return [];
  const r = await call<{ member_id: string }[]>('/directory/saved');
  return (r.ok ? r.value ?? [] : []).map((x) => x.member_id);
};

export const toggleSavedMember: typeof Mock.toggleSavedMember = async (_claimed, memberId) => {
  const r = await call<boolean>('/directory/saved/toggle', { body: { member: memberId } });
  return r.ok ? { ok: true, value: Boolean(r.value) } : fail(r.error);
};

export const getSpotlight: typeof Mock.getSpotlight = async (claimed) => {
  if (!claimed.member) return [];
  const r = await call<{ member_id: string; blurb: string }[]>('/directory/spotlight');
  return (r.ok ? r.value ?? [] : []).map((x) => ({ memberId: x.member_id, blurb: x.blurb }));
};

export const saveSpotlight: typeof Mock.saveSpotlight = async (_claimed, memberId, blurb) =>
  done(await call('/directory/spotlight', { body: { member: memberId, blurb } }));

export const removeSpotlight: typeof Mock.removeSpotlight = async (_claimed, memberId) =>
  done(await call('/directory/spotlight/remove', { body: { member: memberId } }));

export const setVerified: typeof Mock.setVerified = async (_claimed, memberId, verified) =>
  done(await call('/directory/verified', { body: { member: memberId, verified } }));

export const saveMyAvailability: typeof Mock.saveMyAvailability = async (_claimed, availability) =>
  done(await call('/directory/availability', { body: { availability } }));

export const getMyAvailability: typeof Mock.getMyAvailability = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<{ availability: Mock.Availability | null } | null>('/directory/availability');
  return r.ok ? r.value?.availability ?? null : null;
};

export const saveStatsMin: typeof Mock.saveStatsMin = async (_claimed, statsMin) =>
  done(await call('/directory/settings', { body: { stats_min: statsMin } }));

export const getRoleGroupCounts: typeof Mock.getRoleGroupCounts = async (claimed, groups) => {
  if (!claimed.member) return null;
  const r = await call<Record<string, number> | null>('/directory/role-group-counts', { body: { groups } });
  return !r.ok || !r.value ? null : r.value;
};
