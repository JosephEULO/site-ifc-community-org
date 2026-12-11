/** The Projects page's extras on the live site (20261117010000_projects_directory.sql). The preview's twin is ./mockProjectsDir.ts. */
import { supabase } from '../api/supabaseClient';
import type { MemberCard } from '../collab/types';
import type { WriteResult } from '../profile/schema';
import type { MockStill, Viewer } from '../types';
import { reportProblems } from '../moderation/reports';
import { projectErrorText, type ProjectAllowance, type ProjectDirEntry, type ProjectFormInput, type ProjectReportItem, type ProjectReviewState } from './types';

const fail = <T,>(e: { message: string }): WriteResult<T> => ({ ok: false, errors: [projectErrorText(e.message.replace(/^.*?:\s*/, ''))] });
type Face = { id: string; handle: string; display_name: string; avatar: MockStill | null };
type Row = Omit<ProjectDirEntry, 'faces'> & { faces: Face[] };
const toCard = (f: Face): MemberCard => ({ id: f.id, handle: f.handle, displayName: f.display_name, avatar: f.avatar ?? { from: '#2a2118', to: '#0b0b0d', alt: f.display_name } });
const payload = (i: ProjectFormInput) => ({ ...i, title: i.title.trim(), summary: i.summary.trim(), lookingFor: i.lookingFor.map((x) => x.trim()).filter(Boolean) });

export async function getProjectDirectory(_claimed: Viewer): Promise<ProjectDirEntry[]> {
  const { data, error } = await supabase().rpc('project_directory');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((r) => ({ ...r, faces: r.faces.map(toCard) }));
}

export async function canCreateProjects(claimed: Viewer): Promise<boolean> {
  if (!claimed.member) return false;
  const { data, error } = await supabase().rpc('can_i_create_projects');
  return !error && data === true;
}

export async function createProjectFull(_claimed: Viewer, input: ProjectFormInput): Promise<WriteResult<string>> {
  const { data, error } = await supabase().rpc('create_project', { d: payload(input) });
  return error ? fail(error) : { ok: true, value: data as string };
}

export async function saveProjectDetails(_claimed: Viewer, projectId: string, input: ProjectFormInput): Promise<WriteResult<void>> {
  const { error } = await supabase().rpc('save_project', { project: projectId, d: payload(input) });
  return error ? fail(error) : { ok: true, value: undefined };
}

export async function toggleProjectInterest(_claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const { data, error } = await supabase().rpc('toggle_project_interest', { project: projectId });
  return error ? fail(error) : { ok: true, value: data as boolean };
}

export async function toggleProjectBookmark(_claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const { data, error } = await supabase().rpc('toggle_project_bookmark', { project: projectId });
  return error ? fail(error) : { ok: true, value: data as boolean };
}

export async function saveFeaturedProjects(_claimed: Viewer, projectIds: string[]): Promise<WriteResult<void>> {
  const { error } = await supabase().rpc('save_featured_projects', { projects: projectIds });
  return error ? fail(error) : { ok: true, value: undefined };
}

// Member projects and project reports (20261117700000_member_projects.sql) --------------------------------------------

export async function getProjectAllowance(claimed: Viewer): Promise<ProjectAllowance> {
  const none: ProjectAllowance = { canCreate: false, limit: null, left: 0, nextAt: null };
  if (!claimed.member) return none;
  const { data, error } = await supabase().rpc('my_project_allowance');
  return error || !data ? none : (data as ProjectAllowance);
}

export async function reportProject(_claimed: Viewer, projectId: string, reason: string, note = ''): Promise<WriteResult<true>> {
  const problems = reportProblems(reason, note.trim());
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('report_project', { project: projectId, reason, note: note.trim() });
  return error ? fail(error) : { ok: true, value: true };
}

type QueueRow = Omit<ProjectReportItem, 'owner'> & { owner: Face };
export async function getProjectReportQueue(_claimed: Viewer): Promise<ProjectReportItem[] | null> {
  const { data, error } = await supabase().rpc('project_report_queue');
  if (error) throw new Error(error.message);
  return data === null ? null : (data as QueueRow[]).map((r) => ({ ...r, owner: toCard(r.owner) }));
}

export async function resolveProjectReport(_claimed: Viewer, projectId: string, action: 'dismiss' | 'hide', note = ''): Promise<WriteResult<number>> {
  const { data, error } = await supabase().rpc('resolve_project_report', { project: projectId, action, note });
  return error ? fail(error) : { ok: true, value: (data as number) ?? 0 };
}

export async function setProjectHidden(_claimed: Viewer, projectId: string, hidden: boolean): Promise<WriteResult<void>> {
  const { error } = await supabase().rpc('set_project_hidden', { project: projectId, hidden });
  return error ? fail(error) : { ok: true, value: undefined };
}

export async function getProjectReviewState(claimed: Viewer, projectId: string): Promise<ProjectReviewState> {
  if (!claimed.member) return null;
  const { data, error } = await supabase().rpc('project_review_state', { project: projectId });
  return error || (data !== 'in_review' && data !== 'hidden') ? null : data;
}

// Project details live on the Cloudflare data service only (Joey, 2026-11-28).
const notHere = { ok: false as const, errors: ['Project details are on the new data service only.'] };
export const uploadLookbook = async (_claimed: Viewer, _file: File) => notHere;
export const lookbookLink = async (_path: string, _name?: string): Promise<string | null> => null;
export const getProjectSettings = async () => ({ sweatEquityUrl: '' });
export const saveProjectSettings = async (_claimed: Viewer, _settings: { sweatEquityUrl: string }) => notHere;
