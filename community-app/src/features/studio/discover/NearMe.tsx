/**
 * Near Me (owner, Dec 23, 2026: "Add a Near Me menu option, and on clicking it it shows People, Projects, Events, Gigs, &
 * Opportunities near that member"): your city first, then the rest of your US state. People come from the place they put on
 * their profile and chose to show; events, gigs (Job Board) and opportunities (casting calls) from the place typed on them;
 * a project from the person leading it, since projects have no place of their own. Never a device's location.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents, getProjects, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { listCastingCalls, listJobs } from '@/core/collab';
import { membersNear } from '@/core/community';
import { fmtList, useT } from '@/core/i18n';
import { EmptyState, Skeleton } from '@/design-system';
import { goldButton } from '../kit';
import { CastingCalls, LearningOpportunities } from './DiscoverSections';
import { ActiveProjects, EventsSoon, PeopleToConnect } from './DiscoverV2';
import { nearOnly } from './nearPlace';

const MOST = 6;

/** `only="people"`: Discover's People Near Me, the people alone (owner: "Leave People Near me as a menu option too"). */
export function NearMe({ only }: { only?: 'people' } = {}) {
  const { viewer, account } = useViewer();
  const { t } = useT('studioDiscover');
  const place = viewer.member?.location.trim() ?? '';
  const ready = Boolean(place);
  const all = only !== 'people';
  const on = { people: isModuleOn('members'), projects: all && isModuleOn('projects'), events: all && isModuleOn('events'), gigs: all && isModuleOn('jobs'), opportunities: all && isModuleOn('casting') };
  const peopleQ = useQuery({ queryKey: ['near', 'wide', account.id, place], queryFn: () => membersNear(viewer, undefined, true), enabled: ready && (on.people || on.projects) });
  const projectsQ = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: ready && (on.projects || on.opportunities) });
  const eventsQ = useQuery({ queryKey: ['events'], queryFn: getEvents, enabled: ready && on.events });
  const jobsQ = useQuery({ queryKey: ['studio-discover', 'jobs', account.id], queryFn: () => listJobs(viewer), enabled: ready && on.gigs });
  const callsQ = useQuery({ queryKey: ['casting', account.id, 'discover'], queryFn: () => listCastingCalls(viewer), enabled: ready && on.opportunities });

  if (!ready) {
    return <EmptyState title={t('Near.noPlace')} action={<Link to="/me/edit" className={goldButton}>{t('Near.addPlace')}</Link>}>{t('Near.noPlaceBody')}</EmptyState>;
  }
  if ([peopleQ, projectsQ, eventsQ, jobsQ, callsQ].some((q) => q.isLoading)) return <Skeleton className="h-96" />;

  const nearby = peopleQ.data ?? [];
  const leads = new Map(nearby.map((m, i) => [m.id, i]));
  const people = on.people ? nearby : [];
  const projects = on.projects ? (projectsQ.data ?? []).filter((p) => p.status !== 'closed' && leads.has(p.ownerId)).sort((a, b) => leads.get(a.ownerId)! - leads.get(b.ownerId)!).slice(0, MOST) : [];
  const soon = (eventsQ.data ?? []).filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const events = on.events ? nearOnly(place, soon, (e) => e.location).slice(0, MOST) : [];
  const gigs = on.gigs ? nearOnly(place, (jobsQ.data ?? []).filter((j) => j.status === 'open'), (j) => j.location).slice(0, MOST) : [];
  const calls = on.opportunities ? nearOnly(place, (callsQ.data ?? []).filter((c) => c.status === 'open'), (c) => c.location).slice(0, MOST) : [];
  const found = { people: people.length, projects: projects.length, events: events.length, gigs: gigs.length, opportunities: calls.length };
  const kinds = (Object.keys(found) as (keyof typeof found)[]).filter((k) => on[k]);
  const missing = kinds.filter((k) => found[k] === 0);

  if (missing.length === kinds.length) {
    return <EmptyState title={t('Near.none')} action={<Link to="/members?tab=location" className={goldButton}>{t('Near.browse')}</Link>}>{t('Near.noneBody', { place })}</EmptyState>;
  }
  return (
    <div className="flex flex-col gap-5">
      {people.length > 0 && <PeopleToConnect members={people} title={all ? t('Near.people') : t('Page.tabs.nearPeople')} showPlace />}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {projects.length > 0 && <ActiveProjects projects={projects} title={t('Near.projects')} />}
        {events.length > 0 && <EventsSoon events={events} title={t('Near.events')} />}
        {gigs.length > 0 && <LearningOpportunities items={gigs.map((job) => ({ kind: 'job' as const, id: `j-${job.id}`, job }))} title={t('Near.gigs')} to="/jobs" />}
        {calls.length > 0 && <CastingCalls calls={calls} allCalls={callsQ.data ?? []} projects={projectsQ.data ?? []} title={t('Near.opportunities')} />}
      </div>
      {missing.length > 0 && <p className="text-sm text-text/80">{t('Near.nothingYet', { list: fmtList(missing.map((k) => t(`Near.${k}`))) })}</p>}
    </div>
  );
}
