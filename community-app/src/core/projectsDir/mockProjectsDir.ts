/** The Projects page's extras in the preview (Joey's mockup 08, 2026-11-16). The live site's twin is ./supabaseProjectsDir.ts. */
import { adminStore } from '../api/adminStore';
import { t } from '@/core/i18n';
import { buildViewer } from '../api/mockApi';
import { projectStore } from '../api/projectStore';
import { store } from '../api/store';
import { effectiveTier } from '../billing/mockBilling';
import type { MemberCard } from '../collab/types';
import { projectTeamIds } from '../collab/mockCollab';
import { DEMO_FEATURED_PROJECTS, DEMO_MEMBERS, DEMO_PROJECT_DETAILS } from '../demo/content';
import { tierRank } from '../membership/tiers';
import { canModerate } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { ProjectPreview, Viewer } from '../types';
import { communityStore } from '../api/communityStore';
import { projectReviewStateOf, projectShownTo, projectsDirState, saveProjectsDirState, type StoredDetails } from './mockStore';
import { reportProblems, reportReasonLabel } from '../moderation/reports';
import {
  cleanProjectDetails, FEATURED_PROJECT_LIMIT, isHttpsUrl, NEEDS, PROJECT_DETAIL_LIMITS, projectDetailProblems, PROJECT_DAILY_LIMIT, projectLimitMessage, projectProblems, stageKeyFrom, stageLabel,
  type NeedKey, type ProjectDetails, type ProjectAllowance, type ProjectDirEntry, type ProjectFormat, type ProjectFormInput, type ProjectReportItem, type ProjectReviewState, type StageKey,
} from './types';

const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), 60));
const fail = <T,>(msg: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [msg] });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);
const cardOf = (id: string): MemberCard | null => {
  const m = store.byId(id) ?? DEMO_MEMBERS.find((x) => x.id === id);
  return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null;
};
const cleanNeeds = (n: string[]): NeedKey[] => NEEDS.map((x) => x.key).filter((k) => n.map((v) => v.toLowerCase()).includes(k));

function detailsOf(p: ProjectPreview): StoredDetails {
  const saved = projectsDirState().details[p.id];
  if (saved) return saved;
  const demo = DEMO_PROJECT_DETAILS[p.id];
  if (demo) return { stageKey: demo.stageKey as StageKey, genre: demo.genre, format: demo.format as ProjectFormat, location: demo.location, needs: cleanNeeds(demo.needs) };
  return { stageKey: stageKeyFrom(p.stage), genre: '', format: '', location: '', needs: [] };
}

/** Demo projects show a few faces and a team the size of the mockup's (they have no team rows of their own). */
function demoTeam(p: ProjectPreview, i: number): { faces: string[]; size: number } {
  const others = DEMO_MEMBERS.filter((m) => m.id !== p.ownerId);
  return { faces: [p.ownerId, others[(i * 2) % others.length]!.id, others[(i * 2 + 1) % others.length]!.id], size: [13, 9, 11, 7, 6, 12, 8, 10, 5][i % 9]! };
}

export function getProjectDirectory(claimed: Viewer): Promise<ProjectDirEntry[]> {
  const me = trusted(claimed).member?.id ?? null;
  const st = projectsDirState();
  const featured = st.featured ?? (adminStore.isModuleOn('demo_content') ? DEMO_FEATURED_PROJECTS : []);
  const v = trusted(claimed);
  const projects = projectStore.all().filter((p) => p.kind === 'Project' && projectShownTo(p, me, canModerate(v)));
  return delay(projects.map((p, i) => {
    const d = detailsOf(p);
    const follows = st.follows[p.id] ?? [];
    const team = p.isDemo ? demoTeam(p, i) : (() => {
      const ids = [...new Set([p.ownerId, ...projectTeamIds(p.id)])];
      return { faces: ids.slice(0, 3), size: ids.length };
    })();
    const rank = featured.indexOf(p.id);
    return {
      id: p.id, ...d, featuredRank: rank >= 0 ? rank + 1 : null, interested: follows.length, iAmInterested: Boolean(me && follows.includes(me)),
      saved: Boolean(me && (st.saved[me] ?? []).includes(p.id)), teamSize: team.size,
      faces: team.faces.map(cardOf).filter((c): c is MemberCard => Boolean(c)), createdAt: new Date(Date.UTC(2026, 10, 1) + i * 3600_000).toISOString(),
    };
  }));
}

function mayCreate(v: Viewer): boolean {
  return Boolean(v.member && (canModerate(v) || tierRank(effectiveTier(v.member.id)) >= tierRank('filmmaker') || adminStore.isModuleOn('member_projects')));
}

export function canCreateProjects(claimed: Viewer): Promise<boolean> {
  return delay(mayCreate(trusted(claimed)));
}

const DAY = 86_400_000;
/** The member's starts in the last day, newest first. */
function recentStarts(memberId: string, now = Date.now()): string[] {
  return (projectsDirState().started[memberId] ?? []).filter((t) => now - new Date(t).getTime() < DAY).sort().reverse();
}

function allowanceOf(v: Viewer): ProjectAllowance {
  if (!mayCreate(v)) return { canCreate: false, limit: PROJECT_DAILY_LIMIT, left: 0, nextAt: null };
  if (canModerate(v)) return { canCreate: true, limit: null, left: null, nextAt: null };
  const recent = recentStarts(v.member!.id).slice(0, PROJECT_DAILY_LIMIT);
  const full = recent.length >= PROJECT_DAILY_LIMIT;
  return { canCreate: !full, limit: PROJECT_DAILY_LIMIT, left: Math.max(PROJECT_DAILY_LIMIT - recent.length, 0),
    nextAt: full ? new Date(new Date(recent[recent.length - 1]!).getTime() + DAY).toISOString() : null };
}

/** May I create, how many are left today, and when the next one frees up (file 61's my_project_allowance). */
export function getProjectAllowance(claimed: Viewer): Promise<ProjectAllowance> {
  return delay(allowanceOf(trusted(claimed)));
}

/** The details a create or save asks for (project_details, Joey 2026-11-28): undefined keeps what is there, as the data
 *  service does; with the switch off nothing filled in may be saved. */
function detailsFrom(input: ProjectFormInput, before: ProjectDetails | undefined): { errors: string[]; details?: ProjectDetails } {
  if (!input.details) return { errors: [], details: before };
  const d = cleanProjectDetails(input.details);
  if (!adminStore.isModuleOn('project_details')) {
    const filled = Object.values(d).some((v) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== ''));
    return filled ? { errors: [t('studioProjects:Details.errors.off')] } : { errors: [], details: before };
  }
  const errors = projectDetailProblems(d);
  return errors.length ? { errors } : { errors: [], details: d };
}

const PROJECT_TONES: [string, string][] = [['#3a2a1a', '#0b0b0d'], ['#1b3b4a', '#05080a'], ['#4a2a3a', '#0d0710'], ['#2c4a2a', '#070d06']];

export async function createProjectFull(claimed: Viewer, input: ProjectFormInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!v.member) return fail(t('studioProjects:Errors.signInCreate'));
  if (!mayCreate(v)) return fail(t('studioProjects:Errors.tier'));
  const allowance = allowanceOf(v);
  if (!allowance.canCreate && allowance.limit !== null) return fail(projectLimitMessage(allowance.limit, allowance.nextAt));
  const problems = projectProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  const extra = detailsFrom(input, undefined);
  if (extra.errors.length) return delay({ ok: false, errors: extra.errors });
  const id = `pr-new-${Date.now().toString(36)}`;
  const [from, to] = PROJECT_TONES[projectStore.all().length % PROJECT_TONES.length]!;
  projectStore.upsert({ id, title: input.title.trim(), kind: 'Project', stage: stageLabel(input.stageKey), summary: input.summary.trim(),
    lookingFor: input.lookingFor.map((x) => x.trim()).filter(Boolean).slice(0, 8), still: { from, to, alt: input.title.trim() }, ownerId: v.member.id,
    ...(extra.details ? { details: extra.details } : {}) });
  saveDetails(id, input);
  const st = projectsDirState();
  saveProjectsDirState({ started: { ...st.started, [v.member.id]: [...(st.started[v.member.id] ?? []), new Date().toISOString()] } });
  adminStore.log({ actorId: v.member.id, area: 'project', summary: `Created the project ${input.title.trim()}` });
  return ok(id);
}

function saveDetails(id: string, input: ProjectFormInput) {
  const st = projectsDirState();
  saveProjectsDirState({ details: { ...st.details, [id]: { stageKey: input.stageKey, genre: input.genre.trim(), format: input.format, location: input.location.trim(), needs: cleanNeeds(input.needs) } } });
}

export function saveProjectDetails(claimed: Viewer, projectId: string, input: ProjectFormInput): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  const p = projectStore.byId(projectId);
  if (!p) return fail(t('studioProjects:Errors.notHere'));
  if (!v.member || !(canModerate(v) || p.ownerId === v.member.id)) return fail(t('studioProjects:Errors.ownerOnly'));
  const problems = projectProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  const extra = detailsFrom(input, p.details);
  if (extra.errors.length) return delay({ ok: false, errors: extra.errors });
  const { details: _old, ...rest } = p;
  projectStore.upsert({ ...rest, title: input.title.trim(), summary: input.summary.trim(), stage: p.kind === 'Project' ? stageLabel(input.stageKey) : p.stage,
    lookingFor: input.lookingFor.map((x) => x.trim()).filter(Boolean).slice(0, 8), ...(extra.details ? { details: extra.details } : {}) });
  saveDetails(projectId, input);
  return ok(undefined);
}

export function toggleProjectInterest(claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail(t('studioProjects:Errors.signInFollow'));
  const st = projectsDirState();
  const now = st.follows[projectId] ?? [];
  const on = !now.includes(me);
  saveProjectsDirState({ follows: { ...st.follows, [projectId]: on ? [...now, me] : now.filter((x) => x !== me) } });
  return ok(on);
}

export function toggleProjectBookmark(claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail(t('studioProjects:Errors.signInSave'));
  const st = projectsDirState();
  const mine = st.saved[me] ?? [];
  const on = !mine.includes(projectId);
  saveProjectsDirState({ saved: { ...st.saved, [me]: on ? [...mine, projectId] : mine.filter((x) => x !== projectId) } });
  return ok(on);
}

export function saveFeaturedProjects(claimed: Viewer, projectIds: string[]): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail(t('studioProjects:Errors.teamFeatures'));
  const picked = [...new Set(projectIds)];
  if (picked.length > FEATURED_PROJECT_LIMIT) return fail(t('studioProjects:Errors.featureMax', { n: FEATURED_PROJECT_LIMIT }));
  saveProjectsDirState({ featured: picked });
  adminStore.log({ actorId: v.member!.id, area: 'project', summary: 'Changed featured projects', detail: `${picked.length} featured` });
  return ok(undefined);
}

// Project reports (file 61) -------------------------------------------------------------------------------------------

const ownerName = (ownerId: string) => cardOf(ownerId)?.displayName ?? 'a member';
function notifyLink(memberId: string, kind: 'report_outcome', link: string, detail: string) {
  if (store.byId(memberId)?.deletedAt) return;
  communityStore.addNotification({ memberId, kind, link, ...(detail === 'hidden' || detail === 'dismissed' ? { outcome: detail } : { detail }) });
}

/** Report a project you can see (not your own): it's hidden from everyone but its owner and moderators until a moderator looks. */
export function reportProject(claimed: Viewer, projectId: string, reason: string, note = ''): Promise<WriteResult<true>> {
  const v = trusted(claimed);
  const me = v.member?.id;
  if (!me) return fail(t('studioProjects:Errors.joinToReport'));
  const p = projectStore.byId(projectId);
  if (!p || p.kind !== 'Project' || !projectShownTo(p, me, canModerate(v))) return fail(t('studioProjects:Errors.notHere'));
  if (p.ownerId === me) return fail(t('studioProjects:Errors.ownProject'));
  const clean = note.trim();
  const problems = reportProblems(reason, clean);
  if (problems.length) return delay({ ok: false, errors: problems });
  const st = projectsDirState();
  if (st.reports.some((r) => r.projectId === p.id && r.reporterId === me && r.status === 'open')) return fail(t('studioProjects:Errors.alreadyReported'));
  if (st.reports.filter((r) => r.reporterId === me && Date.now() - new Date(r.createdAt).getTime() < DAY).length >= 10) return fail(t('studioProjects:Errors.reportLimit', { n: 10 }));
  saveProjectsDirState({ reports: [...st.reports, { id: `prr-${Date.now().toString(36)}-${st.reports.length}`, projectId: p.id, reporterId: me, reason, note: clean, status: 'open', createdAt: new Date().toISOString() }] });
  adminStore.log({ actorId: me, area: 'project', summary: `Reported ${ownerName(p.ownerId)}'s project ${p.title.slice(0, 60)}`, detail: `${reportReasonLabel(reason)}. Hidden until a moderator looks at it.` });
  return ok(true);
}

/** Reported projects waiting for a moderator, oldest first; null for anyone else. */
export function getProjectReportQueue(claimed: Viewer): Promise<ProjectReportItem[] | null> {
  const v = trusted(claimed);
  if (!v.member || !canModerate(v)) return delay(null);
  const st = projectsDirState();
  const items = new Map<string, ProjectReportItem>();
  for (const r of [...st.reports].filter((x) => x.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const p = projectStore.byId(r.projectId);
    const owner = p ? cardOf(p.ownerId) : null;
    if (!p || !owner) continue;
    const entry = { id: r.id, reason: r.reason, note: r.note, createdAt: r.createdAt };
    const had = items.get(p.id);
    if (had) { had.reports.push(entry); continue; }
    items.set(p.id, { projectId: p.id, title: p.title, summary: p.summary, owner, hidden: Boolean(st.hidden[p.id]), createdAt: r.createdAt, firstReportedAt: r.createdAt, reports: [entry] });
  }
  return delay([...items.values()]);
}

/** A moderator's answer to every open report on a project: dismiss (it shows again) or hide (it stays hidden). */
export function resolveProjectReport(claimed: Viewer, projectId: string, action: 'dismiss' | 'hide', note = ''): Promise<WriteResult<number>> {
  const v = trusted(claimed);
  if (!v.member || !canModerate(v)) return fail(t('studioProjects:Errors.modsHandleReports'));
  const clean = note.trim();
  if (clean.length > 500) return fail(t('studioProjects:Errors.noteTooLong', { n: 500 }));
  const p = projectStore.byId(projectId);
  if (!p) return fail(t('studioProjects:Errors.notHere'));
  const st = projectsDirState();
  const open = st.reports.filter((r) => r.projectId === p.id && r.status === 'open');
  if (!open.length) return fail(t('studioProjects:Errors.alreadyHandled'));
  const now = new Date().toISOString();
  saveProjectsDirState({
    reports: st.reports.map((r) => (r.projectId === p.id && r.status === 'open' ? { ...r, status: action === 'hide' ? 'actioned' : 'dismissed', resolvedAt: now, resolvedBy: v.member!.id } : r)),
    hidden: action === 'hide' ? { ...st.hidden, [p.id]: st.hidden[p.id] ?? now } : st.hidden,
  });
  const link = `/projects/${p.id}`;
  if (action === 'hide') notifyLink(p.ownerId, 'report_outcome', link, 'project_hidden');
  for (const r of open) notifyLink(r.reporterId, 'report_outcome', link, action === 'hide' ? 'hidden' : 'dismissed');
  adminStore.log({ actorId: v.member.id, area: 'project',
    summary: `${action === 'hide' ? 'Hid' : 'Left up'} ${ownerName(p.ownerId)}'s project ${p.title.slice(0, 60)} after a report`,
    detail: `${open.length} ${open.length === 1 ? 'report' : 'reports'}${clean ? `. Note: "${clean}"` : ''}` });
  return ok(open.length);
}

/** A moderator shows a hidden project again, or hides one. */
export function setProjectHidden(claimed: Viewer, projectId: string, hidden: boolean): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  if (!v.member || !canModerate(v)) return fail(t('studioProjects:Errors.modsHide'));
  const p = projectStore.byId(projectId);
  if (!p) return fail(t('studioProjects:Errors.notHere'));
  const st = projectsDirState();
  if (hidden === Boolean(st.hidden[p.id])) return ok(undefined);
  const { [p.id]: _gone, ...rest } = st.hidden;
  saveProjectsDirState({ hidden: hidden ? { ...st.hidden, [p.id]: new Date().toISOString() } : rest });
  adminStore.log({ actorId: v.member.id, area: 'project', summary: `${hidden ? 'Hid' : 'Showed again'} ${ownerName(p.ownerId)}'s project ${p.title.slice(0, 60)}` });
  return ok(undefined);
}

/** For the project's page: why it's out of sight, told only to its owner and moderators. */
export function getProjectReviewState(claimed: Viewer, projectId: string): Promise<ProjectReviewState> {
  const v = trusted(claimed);
  const p = projectStore.byId(projectId);
  if (!p || !v.member || !(p.ownerId === v.member.id || canModerate(v))) return delay(null);
  return delay(projectReviewStateOf(p.id));
}

// Project details (Joey, 2026-11-28) ---------------------------------------------------------------------------------

/** The preview keeps a lookbook in this browser only (its local address stands in for the stored path). */
export async function uploadLookbook(claimed: Viewer, file: File): Promise<WriteResult<{ path: string; name: string }>> {
  if (!trusted(claimed).member) return fail(t('studioProjects:Details.lookbookSignIn'));
  if (!adminStore.isModuleOn('project_details')) return fail(t('studioProjects:Details.errors.off'));
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return fail(t('studioProjects:Details.lookbookPdf'));
  if (file.size > PROJECT_DETAIL_LIMITS.maxPdfBytes) return fail(t('studioProjects:Details.lookbookBig', { mb: 10 }));
  const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `local/${file.name}`;
  return ok({ path: url, name: file.name.slice(0, 120) });
}

export async function lookbookLink(path: string, _name?: string): Promise<string | null> {
  return delay(path || null);
}

const SETTINGS_KEY = 'ifc-demo-project-settings-v1';
export async function getProjectSettings(): Promise<{ sweatEquityUrl: string }> {
  try { return delay({ sweatEquityUrl: String(JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? '{}').sweatEquityUrl ?? '') }); } catch { return delay({ sweatEquityUrl: '' }); }
}

export async function saveProjectSettings(claimed: Viewer, settings: { sweatEquityUrl: string }): Promise<WriteResult<{ sweatEquityUrl: string }>> {
  if (trusted(claimed).member?.platformRole !== 'super_admin') return fail(t('studioProjects:Details.settingsOnlyAdmin'));
  const url = settings.sweatEquityUrl.trim();
  if (url && !isHttpsUrl(url)) return fail(t('studioProjects:Details.errors.sweatLink'));
  try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sweatEquityUrl: url })); } catch { /* ignore */ }
  return ok({ sweatEquityUrl: url });
}
