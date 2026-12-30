/**
 * The Pilot desk's calls to the data service, through the app's public door: its own routes (worker/routes.js) for the
 * Tester of the Phase, and routes that already exist for bug reports, bug bashes and the months waiting for approval.
 * Each call answers { ok, error } so the page can show the data service's own words when something is refused.
 */
import { call } from '@/core/public';

export type PhaseId = 'desktop' | 'mobile' | 'tablet' | 'release_candidate';
export type Level = 'minor' | 'major' | 'critical';
export type Triage = 'confirmed' | 'duplicate' | 'not_a_bug' | 'spam';
export type MonthStatus = 'pending' | 'approved' | 'declined' | 'reversed' | 'granted' | null;

export interface Candidate { profile_id: string; name: string; handle: string; points: number }
export interface Tester { profile_id: string; name: string; handle: string; note: string; named_at: string; month: MonthStatus }
export interface DeskPhase { id: PhaseId; device: string | null; starts_on: string; ends_on: string; tester: Tester | null; candidates: Candidate[] }
export interface Pending { id: string; profile_id: string; name: string; level: string; path: string | null; months: number; track: 'founding' | 'pilot' | null; created_at: string }
export interface Desk { rewards_on: boolean; phases: DeskPhase[]; pending: Pending[] }
export interface Bug {
  id: string; reporter_name: string | null; what_happened: string; where_seen: string; device: string; steps: string;
  severity: string | null; triage: Triage | null; confirmed_level: Level | null; created_at: string;
}
export interface BugBash { id: string; label: string; starts_at: string; ends_at: string; cancelled_at: string | null }
export interface Done { ok: boolean; error?: string }

const done = (r: { ok: boolean; error?: { errors?: string[] } }): Done => (r.ok ? { ok: true } : { ok: false, error: r.error?.errors?.[0] });

export const deskApi = {
  async desk(): Promise<Desk | null> {
    const r = await call<Desk>('/m/beta-admin/desk');
    return r.ok ? r.value : null;
  },
  async name(phase: PhaseId, profileId: string, note: string): Promise<Done> {
    return done(await call('/m/beta-admin/testers', { body: { phase_id: phase, profile_id: profileId, note } }));
  },
  async clear(phase: PhaseId): Promise<Done> {
    return done(await call(`/m/beta-admin/testers/${phase}/clear`, { body: {} }));
  },
  async giveMonth(phase: PhaseId): Promise<Done> {
    return done(await call(`/m/beta-admin/testers/${phase}/month`, { body: {} }));
  },
  /** Reports the team hasn't looked at yet (no triage), newest first. */
  async reports(): Promise<Bug[] | null> {
    const r = await call<Bug[]>('/feedback/bugs');
    return r.ok ? r.value.filter((b) => !b.triage) : null;
  },
  async triage(id: string, triage: Triage, level: Level | null, helpful: boolean): Promise<Done> {
    return done(await call(`/feedback/bugs/${encodeURIComponent(id)}/triage`, { body: { triage, ...(triage === 'confirmed' && level ? { level } : {}), helpful } }));
  },
  async bugBashes(): Promise<BugBash[] | null> {
    const r = await call<{ bug_bashes: BugBash[] }>('/admin/beta');
    return r.ok ? r.value.bug_bashes : null;
  },
  async addBugBash(startsAt: string, endsAt: string, label: string): Promise<Done> {
    return done(await call('/admin/beta/bug-bashes', { body: { starts_at: startsAt, ends_at: endsAt, label } }));
  },
  async cancelBugBash(id: string): Promise<Done> {
    return done(await call(`/admin/beta/bug-bashes/${encodeURIComponent(id)}/cancel`, { body: {} }));
  },
  async decide(id: string, decision: 'approve' | 'decline'): Promise<Done> {
    return done(await call(`/admin/builder/rewards/${encodeURIComponent(id)}`, { body: { decision } }));
  },
};
export type DeskApi = typeof deskApi;
