/**
 * Casting Calls and Job Board modules (2026-11-16): the rules and sums both pages share, with no data access, so the
 * preview, the database screens and the tests all use the same ones. The database checks the same limits again
 * (supabase/migrations/20261116200000_casting_calls_module.sql and 20261116210000_job_board_module.sql).
 */
import { t } from '@/core/i18n';
import {
  CASTING_ROLE_LIMITS, PRODUCTION_LABELS, ROLE_KIND_LABELS, UNION_LABELS, AUDITION_LABELS, EXPERIENCE_LABELS, PAY_TYPE_LABELS,
  type AuditionType, type CastingCall, type CastingRole, type CastingRoleKind, type Experience, type Job, type PayType, type ProductionType, type UnionStatus,
} from './types';

const has = <T extends string>(labels: Record<T, string>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(labels, v);
export const isUnion = (v: unknown): v is UnionStatus => has(UNION_LABELS, v);
export const isRoleKind = (v: unknown): v is CastingRoleKind => has(ROLE_KIND_LABELS, v);
export const isProduction = (v: unknown): v is ProductionType => has(PRODUCTION_LABELS, v);
export const isAudition = (v: unknown): v is AuditionType => has(AUDITION_LABELS, v);
export const isExperience = (v: unknown): v is Experience => has(EXPERIENCE_LABELS, v);
export const isPayType = (v: unknown): v is PayType => has(PAY_TYPE_LABELS, v);

/** The roles of a casting call; an older call with only a role name has that one role. */
export function callRoles(c: Pick<CastingCall, 'roles' | 'roleName'>): CastingRole[] {
  if (c.roles?.length) return c.roles;
  return c.roleName ? [{ id: 'r1', name: c.roleName, kind: null, ageRange: '', gender: '', description: '' }] : [];
}

let seq = 0;
/** A short id for a new role, unique inside its call. */
export function newRoleId(taken: string[]): string {
  let id = '';
  do id = `r${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}`; while (taken.includes(id));
  return id;
}

export const blankRole = (taken: string[] = []): CastingRole => ({ id: newRoleId(taken), name: '', kind: null, ageRange: '', gender: '', description: '' });

/** What's wrong with a call's list of roles, in plain words. */
export function castingRoleProblems(roles: CastingRole[] | undefined): string[] {
  if (roles === undefined) return [];
  const e: string[] = [];
  if (!roles.length) e.push(t('core:Collab.roles.none'));
  if (roles.length > CASTING_ROLE_LIMITS.roles) e.push(t('core:Collab.roles.tooMany', { max: CASTING_ROLE_LIMITS.roles }));
  const ids = new Set<string>();
  roles.forEach((r, i) => {
    const n = i + 1;
    if (!/^[a-z0-9-]{1,40}$/.test(r.id) || ids.has(r.id)) e.push(t('core:Collab.roles.fresh', { n }));
    ids.add(r.id);
    const name = r.name.trim();
    if (name.length < 2 || name.length > CASTING_ROLE_LIMITS.name) e.push(t('core:Collab.roles.name', { n, max: CASTING_ROLE_LIMITS.name }));
    if (r.kind !== null && !isRoleKind(r.kind)) e.push(t('core:Collab.roles.kind', { n }));
    if (r.ageRange.length > CASTING_ROLE_LIMITS.ageRange) e.push(t('core:Collab.roles.age', { n }));
    if (r.gender.length > CASTING_ROLE_LIMITS.gender) e.push(t('core:Collab.roles.gender', { n }));
    if (r.description.length > CASTING_ROLE_LIMITS.description) e.push(t('core:Collab.roles.notes', { n, max: CASTING_ROLE_LIMITS.description }));
  });
  return e;
}

/** Roles as the database stores them: trimmed, with the optional parts empty rather than missing. */
export function cleanRoles(roles: CastingRole[]): CastingRole[] {
  return roles.map((r) => ({ id: r.id, name: r.name.trim(), kind: isRoleKind(r.kind) ? r.kind : null, ageRange: r.ageRange.trim(), gender: r.gender.trim(), description: r.description.trim() }));
}

const today = () => new Date().toISOString().slice(0, 10);

/** Closed to applications: switched off by the poster, filled, or past its apply-by date. */
export function isClosed(l: { status: string; applyBy: string | null }): boolean {
  return l.status !== 'open' || Boolean(l.applyBy && l.applyBy < today());
}

/** Days left to apply (0 on the last day), or null when there's no date. */
export function daysLeft(applyBy: string | null): number | null {
  if (!applyBy) return null;
  const ms = new Date(`${applyBy}T12:00:00`).getTime() - new Date(`${today()}T12:00:00`).getTime();
  return Math.round(ms / 86_400_000);
}

/** "Closes today", "3 days left", or nothing. */
export function deadlineLabel(applyBy: string | null): string | null {
  const d = daysLeft(applyBy);
  if (d === null || d < 0) return null;
  return d === 0 ? 'Closes today' : d === 1 ? '1 day left' : d <= 14 ? `${d} days left` : null;
}

/**
 * Projects' "Cast Needed" (Joey's Projects mockup): the number of roles in open casting calls linked to each project,
 * by project id. A call with no project counts nowhere.
 */
export function castNeeded(calls: CastingCall[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of calls) {
    if (!c.projectId || isClosed(c)) continue;
    out[c.projectId] = (out[c.projectId] ?? 0) + Math.max(1, callRoles(c).length);
  }
  return out;
}

/** The number of open roles across every open call, for counts. */
export const openRoleCount = (calls: CastingCall[]) => calls.filter((c) => !isClosed(c)).reduce((n, c) => n + Math.max(1, callRoles(c).length), 0);

// Searching and filtering ---------------------------------------------------------------------------------------------

export type CastingTab = 'all' | 'lead' | 'supporting' | 'background' | 'voice' | 'saved' | 'mine';
export interface CastingFilters { query: string; union: '' | UnionStatus; production: '' | ProductionType; pay: '' | 'paid' | 'unpaid'; remote: boolean }
export const EMPTY_CASTING_FILTERS: CastingFilters = { query: '', union: '', production: '', pay: '', remote: false };

const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const matchesAll = (haystack: string, q: string) => { const h = haystack.toLowerCase(); return words(q).every((w) => h.includes(w)); };

/** The "Union or non-union" calls take either kind of actor, so they match both union filters. */
const unionMatches = (have: UnionStatus | null | undefined, want: UnionStatus) => {
  if (want === 'either') return true;
  if (!have || have === 'either') return true;
  if (want === 'union') return have === 'union' || have === 'sag_aftra';
  return have === want;
};

export function filterCalls(calls: CastingCall[], tab: CastingTab, f: CastingFilters, saved: Set<string> = new Set(), myId?: string): CastingCall[] {
  return calls.filter((c) => {
    const roles = callRoles(c);
    if (tab === 'saved' && !saved.has(`casting:${c.id}`)) return false;
    if (tab === 'mine' && c.postedBy?.id !== myId) return false;
    if (tab === 'lead' && !roles.some((r) => r.kind === 'lead')) return false;
    if (tab === 'supporting' && !roles.some((r) => r.kind === 'supporting' || r.kind === 'featured')) return false;
    if (tab === 'background' && !roles.some((r) => r.kind === 'background')) return false;
    if (tab === 'voice' && !roles.some((r) => r.kind === 'voice')) return false;
    if (f.union && !unionMatches(c.unionStatus, f.union)) return false;
    if (f.production && c.productionType !== f.production) return false;
    if (f.pay === 'paid' && !c.paid) return false;
    if (f.pay === 'unpaid' && c.paid) return false;
    if (f.remote && !c.remote) return false;
    if (f.query.trim()) {
      const text = [c.title, c.description, c.location, c.shootDates, ...roles.flatMap((r) => [r.name, r.description, r.kind ? ROLE_KIND_LABELS[r.kind] : ''])].join(' ');
      if (!matchesAll(text, f.query)) return false;
    }
    return true;
  });
}

export type JobTab = 'all' | 'gig' | 'crew_call' | 'remote' | 'saved' | 'mine';
export interface JobFilters { query: string; department: string; experience: '' | Experience; union: '' | UnionStatus; location: string }
export const EMPTY_JOB_FILTERS: JobFilters = { query: '', department: '', experience: '', union: '', location: '' };

export function filterJobs(jobs: Job[], tab: JobTab, f: JobFilters, saved: Set<string> = new Set(), myId?: string): Job[] {
  return jobs.filter((j) => {
    if (tab === 'saved' && !saved.has(`job:${j.id}`)) return false;
    if (tab === 'mine' && j.postedBy?.id !== myId) return false;
    if ((tab === 'gig' || tab === 'crew_call') && j.kind !== tab) return false;
    if (tab === 'remote' && !j.remote) return false;
    if (f.department && !inDepartment(j.department, f.department)) return false;
    if (f.experience && j.experience && j.experience !== 'any' && j.experience !== f.experience) return false;
    if (f.union && !unionMatches(j.unionStatus, f.union)) return false;
    if (f.location.trim() && !(j.remote || j.location.toLowerCase().includes(f.location.trim().toLowerCase()))) return false;
    if (f.query.trim() && !matchesAll([j.title, j.description, j.department, j.location, j.rate].join(' '), f.query)) return false;
    return true;
  });
}

export type ListingSort = 'newest' | 'closing';
/** Newest first, or the ones closing soonest first (calls with no date last). */
export function sortListings<T extends { createdAt: string; applyBy: string | null }>(list: T[], sort: ListingSort): T[] {
  const by = sort === 'newest'
    ? (a: T, b: T) => b.createdAt.localeCompare(a.createdAt)
    : (a: T, b: T) => (a.applyBy ?? '9999').localeCompare(b.applyBy ?? '9999') || b.createdAt.localeCompare(a.createdAt);
  return [...list].sort(by);
}

/**
 * The Job board's departments, in the order of Joey's Below-the-Line list (Discover redesign, 2026-11-16), with the
 * above-the-line ones first. Jobs saved under an older name keep it.
 */
export const JOB_DEPARTMENTS = [
  'Directing', 'Producing', 'Writing', 'Production', 'Camera', 'Lighting & Grip', 'Sound', 'Art Department', 'Hair & Makeup', 'Wardrobe',
  'Post-production', 'VFX & Animation', 'Acting', 'Other',
] as const;

/** Departments that were later split (Joey, Nov 16): a job saved under the old name shows under each new one too. */
const SPLIT_DEPARTMENTS: Record<string, readonly string[]> = { 'Hair, Makeup & Wardrobe': ['Hair & Makeup', 'Wardrobe'] };
export const inDepartment = (jobDepartment: string, department: string) =>
  jobDepartment === department || Boolean(SPLIT_DEPARTMENTS[jobDepartment]?.includes(department));
