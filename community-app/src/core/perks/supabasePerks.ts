/**
 * Member perks on the real backend. Row-level security and the functions in supabase/migrations/20261116234000_member_perks.sql
 * decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockPerks';
import { perkProblems, type Perk, type PerkKind } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });

interface PerkRow { id: string; title: string; partner: string; kind: PerkKind; description: string; code: string; link: string; location: string; expires_on: string | null; published: boolean; created_at: string }
const toPerk = (r: PerkRow): Perk => ({ id: r.id, title: r.title, partner: r.partner, kind: r.kind, description: r.description, code: r.code, link: r.link, location: r.location, expiresOn: r.expires_on, published: r.published, createdAt: r.created_at });

export const perksAccess: typeof Mock.perksAccess = async (claimed) => {
  const { data } = await db().from('community_modules').select('enabled').eq('id', 'member_perks').maybeSingle<{ enabled: boolean }>();
  const on = Boolean(data?.enabled);
  const role = claimed.member?.platformRole;
  const superAdmin = role === 'super_admin';
  return { on, visible: superAdmin || (on && Boolean(claimed.member)), staff: superAdmin || (on && role === 'moderator'), superAdmin };
};

export const listPerks: typeof Mock.listPerks = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('member_perks').select('id, title, partner, kind, description, code, link, location, expires_on, published, created_at').order('created_at', { ascending: false });
  return ((data ?? []) as PerkRow[]).map(toPerk);
};

export const savePerk: typeof Mock.savePerk = async (_claimed, id, d) => {
  const problems = perkProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('save_member_perk', {
    perk: id, title: d.title, partner: d.partner, kind: d.kind, description: d.description, code: d.code, link: d.link, location: d.location,
    expires_on: d.expiresOn, published: d.published,
  });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const deletePerk: typeof Mock.deletePerk = async (_claimed, id) => {
  const { error } = await db().rpc('delete_member_perk', { perk: id });
  return error ? fail(error) : { ok: true, value: true };
};
