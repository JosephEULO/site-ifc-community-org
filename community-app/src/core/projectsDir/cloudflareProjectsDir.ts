/**
 * The Projects page's extras on the Cloudflare data service (piece 6 of App-Switch-Map.md): stages, Interested follows,
 * saved projects, Featured picks, Create a Project, member projects and project reports. The data service follows the
 * rules in 20261117010000_projects_directory.sql and 20261117700000_member_projects.sql; these only shape rows, as
 * supabaseProjectsDir.ts does, and show the database's words in the viewer's language through projectErrorText.
 */
import { call, read, type DataError } from '../api/cloudflareClient';
import type { MemberCard } from '../collab/types';
import type { WriteResult } from '../profile/schema';
import type { MockStill } from '../types';
import { reportProblems } from '../moderation/reports';
import { projectLookbookLink, uploadProjectLookbook } from '../api/cloudflareMedia';
import type * as Mock from './mockProjectsDir';
import { cleanProjectDetails, projectErrorText, type ProjectAllowance, type ProjectDirEntry, type ProjectFormInput, type ProjectReportItem } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors.map((m) => projectErrorText(m.replace(/^.*?:\s*/, ''))) });
type Face = { id: string; handle: string; display_name: string; avatar: MockStill | null };
type Row = Omit<ProjectDirEntry, 'faces'> & { faces: Face[] };
const toCard = (f: Face): MemberCard => ({ id: f.id, handle: f.handle, displayName: f.display_name, avatar: f.avatar ?? { from: '#2a2118', to: '#0b0b0d', alt: f.display_name } });
const payload = (i: ProjectFormInput) => ({ ...i, title: i.title.trim(), summary: i.summary.trim(), lookingFor: i.lookingFor.map((x) => x.trim()).filter(Boolean),
  ...(i.details ? { details: cleanProjectDetails(i.details) } : {}) });
const id = (s: string) => encodeURIComponent(s);
type Answer<T> = { ok: true; value: T } | { ok: false; error: DataError };
const value = <T,>(r: Answer<T>): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
const nothing = (r: Answer<unknown>): WriteResult<void> => (r.ok ? { ok: true, value: undefined } : fail(r.error));

export const getProjectDirectory: typeof Mock.getProjectDirectory = async () =>
  (await read<Row[]>('/project-directory')).map((r) => ({ ...r, faces: r.faces.map(toCard) }));

export const canCreateProjects: typeof Mock.canCreateProjects = async (claimed) => {
  if (!claimed.member) return false;
  const r = await call<boolean>('/project-can-create');
  return r.ok && r.value === true;
};

export const createProjectFull: typeof Mock.createProjectFull = async (_claimed, input) =>
  value(await call<string>('/project-create', { body: { d: payload(input) } }));

export const saveProjectDetails: typeof Mock.saveProjectDetails = async (_claimed, projectId, input) =>
  nothing(await call(`/projects/${id(projectId)}/details`, { body: { d: payload(input) } }));

export const toggleProjectInterest: typeof Mock.toggleProjectInterest = async (_claimed, projectId) =>
  value(await call<boolean>(`/projects/${id(projectId)}/interest`, { body: {} }));

export const toggleProjectBookmark: typeof Mock.toggleProjectBookmark = async (_claimed, projectId) =>
  value(await call<boolean>(`/projects/${id(projectId)}/bookmark`, { body: {} }));

export const saveFeaturedProjects: typeof Mock.saveFeaturedProjects = async (_claimed, projectIds) =>
  nothing(await call('/project-featured', { body: { projects: projectIds } }));

// Member projects and project reports ---------------------------------------------------------------------------------

export const getProjectAllowance: typeof Mock.getProjectAllowance = async (claimed) => {
  const none: ProjectAllowance = { canCreate: false, limit: null, left: 0, nextAt: null };
  if (!claimed.member) return none;
  const r = await call<ProjectAllowance | null>('/project-allowance');
  return r.ok && r.value ? r.value : none;
};

export const reportProject: typeof Mock.reportProject = async (_claimed, projectId, reason, note = '') => {
  const problems = reportProblems(reason, note.trim());
  if (problems.length) return { ok: false, errors: problems };
  const r = await call(`/projects/${id(projectId)}/report`, { body: { reason, note: note.trim() } });
  return r.ok ? { ok: true, value: true } : fail(r.error);
};

type QueueRow = Omit<ProjectReportItem, 'owner'> & { owner: Face };
export const getProjectReportQueue: typeof Mock.getProjectReportQueue = async () => {
  const data = await read<QueueRow[] | null>('/project-reports');
  return data === null ? null : data.map((r) => ({ ...r, owner: toCard(r.owner) }));
};

export const resolveProjectReport: typeof Mock.resolveProjectReport = async (_claimed, projectId, action, note = '') => {
  const r = await call<number | null>(`/projects/${id(projectId)}/resolve-report`, { body: { action, note } });
  return r.ok ? { ok: true, value: r.value ?? 0 } : fail(r.error);
};

export const setProjectHidden: typeof Mock.setProjectHidden = async (_claimed, projectId, hidden) =>
  nothing(await call(`/projects/${id(projectId)}/hidden`, { body: { hidden } }));

export const getProjectReviewState: typeof Mock.getProjectReviewState = async (claimed, projectId) => {
  if (!claimed.member) return null;
  const r = await call<string | null>(`/projects/${id(projectId)}/review-state`);
  return !r.ok || (r.value !== 'in_review' && r.value !== 'hidden') ? null : r.value;
};

// Project details (Joey, 2026-11-28) ---------------------------------------------------------------------------------

export const uploadLookbook: typeof Mock.uploadLookbook = (_claimed, file) => uploadProjectLookbook(file);
export const lookbookLink: typeof Mock.lookbookLink = (path, name) => projectLookbookLink(path, name);

export const getProjectSettings: typeof Mock.getProjectSettings = async () => {
  const r = await call<{ sweatEquityUrl: string }>('/project-settings');
  return r.ok ? r.value : { sweatEquityUrl: '' };
};

export const saveProjectSettings: typeof Mock.saveProjectSettings = async (_claimed, settings) =>
  value(await call<{ sweatEquityUrl: string }>('/project-settings', { body: { sweatEquityUrl: settings.sweatEquityUrl.trim() } }));
