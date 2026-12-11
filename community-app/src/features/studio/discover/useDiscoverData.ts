/**
 * Everything the Studio Discover page shows, read once at the top so the filter chips know which sections have
 * something in them. All real data: members, projects, Spaces, events, casting calls, jobs and resources, each
 * only while its module is switched on, and only what this viewer may see (the API already shapes it).
 */
import { useQuery } from '@tanstack/react-query';
import { getEvents, getMembers, getProjects, getSpaces, isModuleOn, joinState, spaceMemberCount } from '@/core/api';
import { listCastingCalls, listJobs } from '@/core/collab';
import { DEFAULT_DISCOVERY, getDiscoverySettings, listResources, membersNear, type DiscoverySection, type NearbyMember } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent, Member, ProjectPreview, Space } from '@/core/types';
import type { CastingCall, Job } from '@/core/collab';
import type { Resource } from '@/core/community';

/** How complete a profile is, for picking the Featured Filmmaker (the app has no "feature this member" setting). */
export function profileScore(m: Member): number {
  const portfolio = Object.values(m.portfolio ?? {}).reduce((n, list) => n + list.length, 0);
  return (m.avatar.src ? 6 : 0) + (m.bio.trim() ? 4 : 0) + Math.min(m.bio.length, 400) / 100 + m.roles.length + (m.links?.length ?? 0) + Math.min(portfolio, 10) + (m.location ? 1 : 0);
}

/** The most complete real profile that isn't the viewer's own, an AI guide, deleted, or only a card. */
export function pickFeatured(members: Member[], viewerId: string | undefined): Member | undefined {
  return members
    .filter((m) => !m.isAi && !m.deletedAt && !m.cardOnly && m.id !== viewerId && m.bio.trim())
    .sort((a, b) => profileScore(b) - profileScore(a) || a.displayName.localeCompare(b.displayName))[0];
}

export type LearningItem =
  | { kind: 'workshop'; id: string; event: CommunityEvent }
  | { kind: 'resource'; id: string; resource: Resource }
  | { kind: 'job'; id: string; job: Job };

export interface DiscoverData {
  loading: boolean;
  /** The Super Admin's Discover settings (titles and hidden sections). */
  settings: DiscoverySection[];
  featured?: Member;
  collaborators: (Member | NearbyMember)[];
  projects: ProjectPreview[];
  /** Every project, for the casting calls' pictures and role counts. */
  allProjects: ProjectPreview[];
  spaces: Space[];
  events: CommunityEvent[];
  calls: CastingCall[];
  allCalls: CastingCall[];
  learning: LearningItem[];
  opportunities: LearningItem[];
  /** Discover v2 (Joey, 2026-11-16): fuller lists for the tabs and the category panels. */
  moreProjects: ProjectPreview[];
  moreEvents: CommunityEvent[];
  moreSpaces: Space[];
  jobs: Job[];
  /** How many there are in all, for the category panels' counts and "+N more" (Joey, Nov 16). */
  totals: { projects: number; events: number; spaces: number; jobs: number };
}

const upcoming = (events: CommunityEvent[]) => events
  .filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled')
  .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

export function useDiscoverData(): DiscoverData {
  const { viewer, account } = useViewer();
  const me = viewer.member?.id;
  const on = {
    members: isModuleOn('members'), projects: isModuleOn('projects'), events: isModuleOn('events'),
    casting: isModuleOn('casting'), jobs: isModuleOn('jobs'), resources: isModuleOn('resources'),
  };
  const settingsQ = useQuery({ queryKey: ['discovery'], queryFn: getDiscoverySettings });
  const membersQ = useQuery({ queryKey: ['studio-discover', 'members', account.id], queryFn: () => getMembers({}, viewer), enabled: on.members });
  const nearQ = useQuery({ queryKey: ['near', account.id], queryFn: () => membersNear(viewer), enabled: on.members && Boolean(viewer.member) });
  const projectsQ = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: on.projects || on.casting });
  const spacesQ = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const eventsQ = useQuery({ queryKey: ['events'], queryFn: getEvents, enabled: on.events });
  const callsQ = useQuery({ queryKey: ['casting', account.id, 'discover'], queryFn: () => listCastingCalls(viewer), enabled: on.casting });
  const jobsQ = useQuery({ queryKey: ['studio-discover', 'jobs', account.id], queryFn: () => listJobs(viewer), enabled: on.jobs && Boolean(viewer.member) });
  const resourcesQ = useQuery({ queryKey: ['studio-discover', 'resources', account.id], queryFn: () => listResources(viewer), enabled: on.resources && Boolean(viewer.member) });

  const loading = [settingsQ, membersQ, projectsQ, spacesQ, eventsQ, callsQ].some((q) => q.isLoading);
  const settings = settingsQ.data ?? DEFAULT_DISCOVERY;

  // People: the featured filmmaker, then members near you, then other members, four in all.
  const members = on.members ? membersQ.data ?? [] : [];
  const featured = pickFeatured(members, me);
  const seen = new Set([me, featured?.id]);
  const collaborators: (Member | NearbyMember)[] = [];
  for (const m of [...(on.members ? nearQ.data ?? [] : []), ...members.filter((x) => !x.isAi && !x.deletedAt)]) {
    if (collaborators.length >= 4) break;
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    collaborators.push(m);
  }

  const allProjects = projectsQ.data ?? [];
  const openProjects = on.projects
    ? allProjects.filter((p) => p.status !== 'closed').sort((a, b) => Number(b.kind === 'Project') - Number(a.kind === 'Project'))
    : [];
  const projects = openProjects.slice(0, 2);

  // Active Spaces: the busiest ones the viewer could open or join (never a private Space they're not in).
  const openSpaces = (spacesQ.data ?? [])
    .filter((s) => s.visibility !== 'private' || ['joined', 'staff'].includes(joinState(viewer, s)))
    .sort((a, b) => spaceMemberCount(b) - spaceMemberCount(a));
  const spaces = openSpaces.slice(0, 3);

  const next = on.events ? upcoming(eventsQ.data ?? []) : [];
  const events = next.slice(0, 2);
  const shown = new Set(events.map((e) => e.id));
  const allCalls = on.casting ? callsQ.data ?? [] : [];

  const learning: LearningItem[] = [
    ...next.filter((e) => e.kind === 'Workshop' && !shown.has(e.id)).slice(0, 2).map((event): LearningItem => ({ kind: 'workshop', id: `w-${event.id}`, event })),
    ...(on.resources ? resourcesQ.data ?? [] : []).slice(0, 2).map((resource): LearningItem => ({ kind: 'resource', id: `r-${resource.id}`, resource })),
  ];
  const jobs = (on.jobs ? jobsQ.data ?? [] : []).filter((j) => j.status === 'open');
  const opportunities: LearningItem[] = jobs.slice(0, 3).map((job): LearningItem => ({ kind: 'job', id: `j-${job.id}`, job }));
  const openCalls = allCalls.filter((c) => c.status === 'open');

  return {
    loading, settings, featured, collaborators, projects, allProjects, spaces, events, calls: openCalls.slice(0, 2), allCalls, learning, opportunities,
    moreProjects: openProjects.slice(0, 6), moreEvents: next.slice(0, 6), moreSpaces: openSpaces.slice(0, 6), jobs: jobs.slice(0, 6),
    totals: { projects: openProjects.length, events: next.length, spaces: openSpaces.length, jobs: jobs.length },
  };
}
