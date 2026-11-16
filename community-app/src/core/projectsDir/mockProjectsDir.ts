/** The Projects page's extras in the preview (Joey's mockup 08, 2026-11-16). The live site's twin is ./supabaseProjectsDir.ts. */
import { adminStore } from '../api/adminStore';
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
import { projectsDirState, saveProjectsDirState, type StoredDetails } from './mockStore';
import { FEATURED_PROJECT_LIMIT, NEEDS, projectProblems, stageKeyFrom, stageLabel, type NeedKey, type ProjectDirEntry, type ProjectFormat, type ProjectFormInput, type StageKey } from './types';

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
  const projects = projectStore.all().filter((p) => p.kind === 'Project');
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

export function canCreateProjects(claimed: Viewer): Promise<boolean> {
  const v = trusted(claimed);
  return delay(Boolean(v.member && (canModerate(v) || tierRank(effectiveTier(v.member.id)) >= tierRank('filmmaker'))));
}

const PROJECT_TONES: [string, string][] = [['#3a2a1a', '#0b0b0d'], ['#1b3b4a', '#05080a'], ['#4a2a3a', '#0d0710'], ['#2c4a2a', '#070d06']];

export async function createProjectFull(claimed: Viewer, input: ProjectFormInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!v.member) return fail('Sign in to create a project.');
  if (!(await canCreateProjects(v))) return fail('Creating projects comes with the Filmmaker membership and up.');
  const problems = projectProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  const id = `pr-new-${Date.now().toString(36)}`;
  const [from, to] = PROJECT_TONES[projectStore.all().length % PROJECT_TONES.length]!;
  projectStore.upsert({ id, title: input.title.trim(), kind: 'Project', stage: stageLabel(input.stageKey), summary: input.summary.trim(),
    lookingFor: input.lookingFor.map((x) => x.trim()).filter(Boolean).slice(0, 8), still: { from, to, alt: input.title.trim() }, ownerId: v.member.id });
  saveDetails(id, input);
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
  if (!p) return fail('That project isn’t here.');
  if (!v.member || !(canModerate(v) || p.ownerId === v.member.id)) return fail('Only the project’s owner or the team can edit it.');
  const problems = projectProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  projectStore.upsert({ ...p, title: input.title.trim(), summary: input.summary.trim(), stage: p.kind === 'Project' ? stageLabel(input.stageKey) : p.stage,
    lookingFor: input.lookingFor.map((x) => x.trim()).filter(Boolean).slice(0, 8) });
  saveDetails(projectId, input);
  return ok(undefined);
}

export function toggleProjectInterest(claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in to follow a project.');
  const st = projectsDirState();
  const now = st.follows[projectId] ?? [];
  const on = !now.includes(me);
  saveProjectsDirState({ follows: { ...st.follows, [projectId]: on ? [...now, me] : now.filter((x) => x !== me) } });
  return ok(on);
}

export function toggleProjectBookmark(claimed: Viewer, projectId: string): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return fail('Sign in to save a project.');
  const st = projectsDirState();
  const mine = st.saved[me] ?? [];
  const on = !mine.includes(projectId);
  saveProjectsDirState({ saved: { ...st.saved, [me]: on ? [...mine, projectId] : mine.filter((x) => x !== projectId) } });
  return ok(on);
}

export function saveFeaturedProjects(claimed: Viewer, projectIds: string[]): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only the team can pick featured projects.');
  const picked = [...new Set(projectIds)];
  if (picked.length > FEATURED_PROJECT_LIMIT) return fail('Feature up to 8 projects.');
  saveProjectsDirState({ featured: picked });
  adminStore.log({ actorId: v.member!.id, area: 'project', summary: 'Changed featured projects', detail: `${picked.length} featured` });
  return ok(undefined);
}
