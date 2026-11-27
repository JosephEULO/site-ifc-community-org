/**
 * Piece 11 on the Cloudflare data service (App-Switch-Map.md): importing credits from IMDb through TMDB, Community at a
 * Glance, and the Super Admin's full member list. The data service follows the rules supabaseApi.ts relied on (the
 * tmdb-credits Edge Function, public.community_stats() and the profiles row rules) and answers in the same shapes, so
 * these shape them the way supabaseApi.ts does and the screens get identical objects. cloudflareApi.ts re-exports them.
 */
import type { FoundCredit } from '../profile/links';
import type * as Mock from './mockApi';
import { call } from './cloudflareClient';
import { toMember, type ProfileRow } from './supabaseApi';

const UNREACHABLE = 'TMDB couldn’t be reached. Try again in a minute.';

/** The tmdb-credits function on the data service: the member's credits from TMDB, found by their IMDb page. Nothing is saved. */
export const findCredits: typeof Mock.findCredits = async (_claimed, imdbUrl) => {
  const r = await call<{ person?: { name?: string }; credits?: FoundCredit[] }>('/tmdb/credits', { body: { imdbUrl } });
  // The data service's own words (sign in, the IMDb address, not switched on, TMDB's answers); anything else, as Supabase's twin said.
  if (!r.ok) return { ok: false, errors: r.error.error === 'refused' && r.error.errors.length ? r.error.errors : [UNREACHABLE] };
  if (!Array.isArray(r.value?.credits)) return { ok: false, errors: [UNREACHABLE] };
  return { ok: true, value: { name: String(r.value.person?.name ?? ''), credits: r.value.credits } };
};

/** Community at a Glance: live counts from the data service's community_stats. Null when they can't be read. */
export const getCommunityStats: typeof Mock.getCommunityStats = async () => {
  const r = await call<Partial<Mock.CommunityStats> | null>('/community/stats');
  if (!r.ok || !r.value) return null;
  const d = r.value;
  return {
    members: Number(d.members ?? 0), projects: Number(d.projects ?? 0), upcomingEvents: Number(d.upcomingEvents ?? 0),
    ...(d.events != null ? { events: Number(d.events), states: Number(d.states ?? 0), countries: Number(d.countries ?? 0), statsMin: Number(d.statsMin ?? 50) } : {}),
  };
};

/**
 * Admin > Members: everyone the Super Admin may read, A to Z, deleted accounts included and trashed members left out, as
 * the profiles rules gave them on Supabase. Null for anyone else, as supabaseApi.ts answered.
 */
/** Admin > Overview's four counts, from the data service (Super Admin only; anyone else gets null, as in the preview). */
export const getAdminSummary: typeof Mock.getAdminSummary = async (claimed) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<{ members?: number; spaces?: number; pendingApplications?: number; labMembers?: number } | null>('/admin/summary');
  if (!r.ok || !r.value) return null;
  const d = r.value;
  return { members: Number(d.members ?? 0), spaces: Number(d.spaces ?? 0), pendingApplications: Number(d.pendingApplications ?? 0), labMembers: Number(d.labMembers ?? 0) };
};

export const listAllMembers: typeof Mock.listAllMembers = async (claimed) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const r = await call<ProfileRow[]>('/admin/members');
  if (!r.ok) throw new Error(r.error.errors[0]);
  return (r.value ?? []).map(toMember).sort((a, b) => a.displayName.localeCompare(b.displayName));
};
