/** collab_matching's calls to the data service (its worker/routes.js), through the app's public door. */
import { call, type DataError } from '@/core/public';

export interface RoleOption { id: string; label: string }
export interface WelcomeProject {
  id: string;
  title: string;
  summary: string;
  stageKey: string;
  location: string;
  genre: string;
  format: string;
  note: string;
  markedAt: string;
  learnRoles: RoleOption[];
  owner: { id: string; handle: string; displayName: string; avatar: unknown };
  mine: boolean;
  onTeam: boolean;
  asked: boolean;
  /** Only in "Projects that welcome you": why it was suggested. */
  why?: { roles: string[]; anyRole: boolean; near: boolean; newThisWeek: boolean };
}
export interface ProjectList { access: 'full' | 'view'; projects: WelcomeProject[] }
export interface ForMe { usedRoles: boolean; usedPlace: boolean; projects: WelcomeProject[] }
export interface Welcome { welcome: boolean; learnRoles: RoleOption[]; note: string; canEdit: boolean }
export interface MyProject { id: string; title: string; location: string; welcome: boolean; waiting: number }
export interface Helper {
  requestId: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | string;
  role: string;
  message: string;
  sentAt: string;
  member: { id: string; handle: string; displayName: string; avatar: unknown };
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: DataError };
const BASE = '/m/collab-matching';

export function listProjects(filter: { role?: string; near?: string } = {}): Promise<Result<ProjectList>> {
  const q = new URLSearchParams();
  if (filter.role) q.set('role', filter.role);
  if (filter.near) q.set('near', filter.near);
  const qs = q.toString();
  return call<ProjectList>(`${BASE}/projects${qs ? `?${qs}` : ''}`);
}
export const forMe = () => call<ForMe>(`${BASE}/for-me`);
export const roles = () => call<RoleOption[]>(`${BASE}/roles`);
export const myProjects = () => call<MyProject[]>(`${BASE}/mine`);
export const getWelcome = (id: string) => call<Welcome>(`${BASE}/projects/${encodeURIComponent(id)}/welcome`);
export const setWelcome = (id: string, body: { on: boolean; learnRoles: string[]; note: string }) =>
  call<{ welcome: boolean }>(`${BASE}/projects/${encodeURIComponent(id)}/welcome`, { body });
/**
 * "I'd like to help": this module checks the offer, the site's own join path sends it (its Projects rules, the request
 * and the owner's notice and push), and this module records that it came from Beginners welcome.
 */
export async function offerHelp(id: string, body: { roleId?: string; role: string; message: string }): Promise<Result<{ requestId: string }>> {
  const p = encodeURIComponent(id);
  const check = await call<{ role: string }>(`${BASE}/projects/${p}/help`, { body: { roleId: body.roleId, role: body.role } });
  if (!check.ok) return check;
  const sent = await call<string>(`/projects/${p}/join-requests`, { body: { role: check.value.role, message: body.message } });
  if (!sent.ok) return sent;
  // The request is already with the owner; if recording it here fails, it is still an ordinary join request.
  await call(`${BASE}/projects/${p}/help/sent`, { body: { requestId: sent.value, roleId: body.roleId } });
  return { ok: true, value: { requestId: sent.value } };
}
export const helpers = (id: string) => call<Helper[]>(`${BASE}/projects/${encodeURIComponent(id)}/helpers`);
/** The site's own join-request answer (Projects), so an offer is accepted where every request is. */
export const answerRequest = (requestId: string, accept: boolean) =>
  call<boolean>(`/join-requests/${encodeURIComponent(requestId)}/answer`, { body: { accept } });
