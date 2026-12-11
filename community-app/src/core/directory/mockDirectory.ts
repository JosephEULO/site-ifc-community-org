/**
 * The preview's Members page extras, following the database's rules (supabase/migrations/20261116140000_members_directory.sql
 * and supabase/tests/membersDirectory.test.ts): availability, staff-only verified checks, private saved members, the
 * staff-picked Member Spotlight and the Super Admin's stats threshold. Saved in this browser only.
 */
import { store } from '../api/store';
import { buildViewer } from '../api/mockApi';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { MemberAvailability, Viewer } from '../types';
import { directoryState, saveDirectoryState } from './mockDirectoryStore';
import type { SpotlightPick } from './types';
import { adminStore } from '../api/adminStore';
import { DEMO_SPOTLIGHT } from '../demo/content';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
const fail = <T,>(...errors: string[]): Promise<WriteResult<T>> => delay({ ok: false, errors });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const isMember = (id: string) => { const m = store.byId(id); return Boolean(m && !m.deletedAt && !m.isAi); };

export function getSavedMembers(claimed: Viewer): Promise<string[]> {
  const me = trusted(claimed).member?.id;
  return delay(me ? [...(directoryState().bookmarks[me] ?? [])] : []);
}

export function toggleSavedMember(claimed: Viewer, memberId: string): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in to save members.');
  if (memberId === me) return fail('You can’t save yourself.');
  if (!store.byId(memberId)) return fail('That member isn’t here.');
  const s = directoryState();
  const mine = s.bookmarks[me] ?? [];
  const saved = !mine.includes(memberId);
  if (saved && mine.length >= 500) return fail('You can save up to 500 members.');
  saveDirectoryState({ ...s, bookmarks: { ...s.bookmarks, [me]: saved ? [memberId, ...mine] : mine.filter((x) => x !== memberId) } });
  return ok(saved);
}

export function getSpotlight(claimed: Viewer): Promise<SpotlightPick[]> {
  if (!trusted(claimed).member) return delay([]);
  const picks = directoryState().spotlight.filter((p) => isMember(p.memberId));
  return delay(picks.length || !adminStore.isModuleOn('demo_content') ? picks : DEMO_SPOTLIGHT);
}

export function saveSpotlight(claimed: Viewer, memberId: string, blurb: string): Promise<WriteResult<void>> {
  if (!canModerate(trusted(claimed))) return fail('Only the team can choose the spotlight.');
  if (!isMember(memberId)) return fail('That member isn’t here.');
  const line = blurb.trim();
  if (line.length > 200) return fail('Keep the line under 200 characters.');
  const s = directoryState();
  const rest = s.spotlight.filter((p) => p.memberId !== memberId);
  const existing = s.spotlight.find((p) => p.memberId === memberId);
  saveDirectoryState({ ...s, spotlight: existing ? s.spotlight.map((p) => (p.memberId === memberId ? { memberId, blurb: line } : p)) : [...rest, { memberId, blurb: line }] });
  return ok(undefined);
}

export function removeSpotlight(claimed: Viewer, memberId: string): Promise<WriteResult<void>> {
  if (!canModerate(trusted(claimed))) return fail('Only the team can choose the spotlight.');
  const s = directoryState();
  saveDirectoryState({ ...s, spotlight: s.spotlight.filter((p) => p.memberId !== memberId) });
  return ok(undefined);
}

export function setVerified(claimed: Viewer, memberId: string, verified: boolean): Promise<WriteResult<void>> {
  if (!canModerate(trusted(claimed))) return fail('Only the team can verify members.');
  if (!isMember(memberId)) return fail('That member isn’t here.');
  const s = directoryState();
  const rest = s.verified.filter((x) => x !== memberId);
  saveDirectoryState({ ...s, verified: verified ? [...rest, memberId] : rest });
  return ok(undefined);
}

export function saveMyAvailability(claimed: Viewer, availability: MemberAvailability | null): Promise<WriteResult<void>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in to set your availability.');
  const s = directoryState();
  const next = { ...s.availability };
  if (availability) next[me] = availability; else delete next[me];
  saveDirectoryState({ ...s, availability: next });
  return ok(undefined);
}

export type Availability = MemberAvailability;

export function getMyAvailability(claimed: Viewer): Promise<MemberAvailability | null> {
  const me = trusted(claimed).member?.id;
  return delay(me ? directoryState().availability[me] ?? null : null);
}

export function saveStatsMin(claimed: Viewer, statsMin: number): Promise<WriteResult<void>> {
  if (!isSuperAdmin(trusted(claimed))) return fail('Only the Super Admin can change this.');
  if (!Number.isInteger(statsMin) || statsMin < 0 || statsMin > 1_000_000) return fail('Choose a number from 0 up.');
  saveDirectoryState({ ...directoryState(), statsMin });
  return ok(undefined);
}

/**
 * People per group part on Discover's category panels (file 64's role_group_counts): each person once per part, people
 * only (no AI guides, nobody deleted or in the trash; demo people count, as in the preview's community stats).
 */
export function getRoleGroupCounts(claimed: Viewer, groups: Record<string, string[]>): Promise<Record<string, number> | null> {
  if (!trusted(claimed).member) return delay(null);
  const people = store.all().filter((m) => !m.deletedAt && (!m.isAi || m.isDemo)); // store.all() already leaves out the trash
  return delay(Object.fromEntries(Object.entries(groups).map(([k, ids]) => {
    const want = new Set(ids);
    return [k, people.filter((m) => m.roles.some((r) => want.has(r.roleId))).length];
  })));
}
