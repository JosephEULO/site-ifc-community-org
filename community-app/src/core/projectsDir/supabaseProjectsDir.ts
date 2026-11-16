/** The Projects page's extras on the live site (20261117010000_projects_directory.sql). The preview's twin is ./mockProjectsDir.ts. */
import { supabase } from '../api/supabaseClient';
import type { MemberCard } from '../collab/types';
import type { WriteResult } from '../profile/schema';
import type { MockStill, Viewer } from '../types';
import type { ProjectDirEntry, ProjectFormInput } from './types';

const fail = <T,>(e: { message: string }): WriteResult<T> => ({ ok: false, errors: [e.message.replace(/^.*?:\s*/, '')] });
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
