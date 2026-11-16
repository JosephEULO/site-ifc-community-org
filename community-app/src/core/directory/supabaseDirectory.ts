/**
 * The Members page extras on the real backend. Row-level security and the functions in
 * supabase/migrations/20261116140000_members_directory.sql decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockDirectory';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const done = (error: PostgrestError | null): WriteResult<void> => (error ? fail(error) : { ok: true, value: undefined });

export const getSavedMembers: typeof Mock.getSavedMembers = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('member_bookmarks').select('member_id').order('created_at', { ascending: false });
  return (data ?? []).map((r: { member_id: string }) => r.member_id);
};

export const toggleSavedMember: typeof Mock.toggleSavedMember = async (_claimed, memberId) => {
  const { data, error } = await db().rpc('toggle_member_bookmark', { member: memberId });
  return error ? fail(error) : { ok: true, value: Boolean(data) };
};

export const getSpotlight: typeof Mock.getSpotlight = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('member_spotlights').select('member_id, blurb').order('created_at');
  return (data ?? []).map((r: { member_id: string; blurb: string }) => ({ memberId: r.member_id, blurb: r.blurb }));
};

export const saveSpotlight: typeof Mock.saveSpotlight = async (_claimed, memberId, blurb) =>
  done((await db().rpc('save_member_spotlight', { member: memberId, blurb })).error);

export const removeSpotlight: typeof Mock.removeSpotlight = async (_claimed, memberId) =>
  done((await db().rpc('remove_member_spotlight', { member: memberId })).error);

export const setVerified: typeof Mock.setVerified = async (_claimed, memberId, verified) =>
  done((await db().rpc('set_member_verified', { member: memberId, verified })).error);

export const saveMyAvailability: typeof Mock.saveMyAvailability = async (_claimed, availability) =>
  done((await db().rpc('save_my_availability', { availability })).error);

export const getMyAvailability: typeof Mock.getMyAvailability = async (claimed) => {
  if (!claimed.member) return null;
  const { data } = await db().from('profiles').select('availability').eq('id', claimed.member.id).maybeSingle<{ availability: Mock.Availability | null }>();
  return data?.availability ?? null;
};

export const saveStatsMin: typeof Mock.saveStatsMin = async (_claimed, statsMin) =>
  done((await db().rpc('save_directory_settings', { stats_min: statsMin })).error);

export const getRoleGroupCounts: typeof Mock.getRoleGroupCounts = async (claimed, groups) => {
  if (!claimed.member) return null;
  const { data, error } = await db().rpc('role_group_counts', { groups });
  return error || !data ? null : (data as Record<string, number>);
};
