/**
 * Near Me (owner, Dec 23, 2026: "Add a Near Me menu option, and on clicking it it shows People, Projects, Events, Gigs, &
 * Opportunities near that member", then the local chapter, crews, screenings, new members, people open to work and an
 * online section): your city first, then the rest of your US state. People come from the place they put on their profile and
 * chose to show; events, screenings, gigs (Job Board) and opportunities (casting calls) from the place typed on them; crews
 * from their home base; a project from the person leading it, since projects have no place of their own. Never a device's
 * location. Every section follows its own module's switch and hides when it has nothing.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents, getProjects, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { listChapters } from '@/core/chapters';
import { listCastingCalls, listJobs } from '@/core/collab';
import { membersNear } from '@/core/community';
import { listCrews } from '@/core/crews';
import { fmtList, useT } from '@/core/i18n';
import { listEvents as listScreeningNights } from '@/core/roughCutEvents';
import { EmptyState, Skeleton } from '@/design-system';
import { useChaptersKey } from '../../chapters/useChaptersKey';
import { useCrewsKey } from '../../crews/CrewParts';
import { goldButton } from '../kit';
import { CastingCalls, LearningOpportunities } from './DiscoverSections';
import { ActiveProjects, EventsSoon, PeopleToConnect } from './DiscoverV2';
import { NearChapters, NearCrews, NearList, OnlineSection, type NearRow } from './NearMore';
import { isOnline, nearOnly } from './nearPlace';

const MOST = 6;
const byStart = (a: { startsAt: string }, b: { startsAt: string }) => a.startsAt.localeCompare(b.startsAt);

/** `only="people"`: Discover's People Near Me, the people alone (owner: "Leave People Near me as a menu option too"). */
export function NearMe({ only }: { only?: 'people' } = {}) {
  const { viewer, account } = useViewer();
  const { t } = useT('studioDiscover');
  const chaptersKey = useChaptersKey();
  const crewsKey = useCrewsKey();
  const place = viewer.member?.location.trim() ?? '';
  const ready = Boolean(place);
  const all = only !== 'people';
  const on = {
    people: isModuleOn('members'), projects: all && isModuleOn('projects'), events: all && isModuleOn('events'), gigs: all && isModuleOn('jobs'),
    opportunities: all && isModuleOn('casting'), chapter: all && isModuleOn('chapters'), crews: all && isModuleOn('independent_crews'),
    nights: all && isModuleOn('rough_cuts') && isModuleOn('rough_cut_events'),
  };
  const peopleQ = useQuery({ queryKey: ['near', 'wide', account.id, place], queryFn: () => membersNear(viewer, undefined, true), enabled: ready && (on.people || on.projects) });
  const projectsQ = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: on.projects || on.opportunities });
  const eventsQ = useQuery({ queryKey: ['events'], queryFn: getEvents, enabled: on.events });
  const jobsQ = useQuery({ queryKey: ['studio-discover', 'jobs', account.id], queryFn: () => listJobs(viewer), enabled: on.gigs });
  const callsQ = useQuery({ queryKey: ['casting', account.id, 'discover'], queryFn: () => listCastingCalls(viewer), enabled: on.opportunities });
  const chaptersQ = useQuery({ queryKey: ['chapters', 'list', ...chaptersKey], queryFn: () => listChapters(viewer), enabled: on.chapter });
  const crewsQ = useQuery({ queryKey: ['crews', 'near', ...crewsKey], queryFn: () => listCrews(viewer, 'near'), enabled: ready && on.crews });
  const nightsQ = useQuery({ queryKey: ['rough-cut-events', viewer.member?.id, false, chaptersKey[1]], queryFn: () => listScreeningNights(viewer), enabled: on.nights });

  if ([peopleQ, projectsQ, eventsQ, jobsQ, callsQ, chaptersQ, crewsQ, nightsQ].some((q) => q.isLoading)) return <Skeleton className="h-96" />;

  const now = Date.now();
  const nearby = peopleQ.data ?? [];
  const leads = new Map(nearby.map((m, i) => [m.id, i]));
  const people = on.people ? nearby : [];
  const openToWork = all ? people.filter((m) => m.availability === 'available') : [];
  const newMembers = all ? people.filter((m) => m.isNew) : [];
  const projects = on.projects ? (projectsQ.data ?? []).filter((p) => p.status !== 'closed' && leads.has(p.ownerId)).sort((a, b) => leads.get(a.ownerId)! - leads.get(b.ownerId)!).slice(0, MOST) : [];
  const soon = (on.events ? eventsQ.data ?? [] : []).filter((e) => Date.parse(e.startsAt) > now && e.status !== 'cancelled').sort(byStart);
  const nights = (on.nights ? nightsQ.data ?? [] : []).filter((e) => Date.parse(e.startsAt) > now && (e.status === 'open' || e.status === 'closed')).sort(byStart);
  const inPerson = soon.filter((e) => !e.online && !isOnline(e.location));
  const isScreening = (e: (typeof soon)[number]) => e.kind === 'Screening' || e.kind === 'Rough Cuts';
  const events = nearOnly(place, inPerson.filter((e) => !isScreening(e)), (e) => e.location).slice(0, MOST);
  const eventRow = (e: (typeof soon)[number]): NearRow => ({ id: e.id, to: `/events/${e.id}`, title: e.title, line: e.location, iso: e.startsAt });
  const nightRow = (e: (typeof nights)[number]): NearRow => ({ id: e.id, to: `/rough-cuts/events/${e.id}`, title: e.title, line: e.place, iso: e.startsAt });
  const screenings = nearOnly(place, [...inPerson.filter(isScreening).map(eventRow), ...nights.map(nightRow)], (r) => r.line).slice(0, MOST);
  const jobs = (on.gigs ? jobsQ.data ?? [] : []).filter((j) => j.status === 'open');
  const gigs = nearOnly(place, jobs, (j) => j.location).slice(0, MOST);
  const openCalls = (on.opportunities ? callsQ.data ?? [] : []).filter((c) => c.status === 'open');
  const calls = nearOnly(place, openCalls, (c) => c.location).slice(0, MOST);
  const chapters = (on.chapter ? chaptersQ.data ?? [] : []).filter((c) => c.isOpen && (c.takesPart || c.joined));
  const crews = on.crews ? (crewsQ.data ?? []).slice(0, MOST) : [];

  const dated = [...soon.filter((e) => e.online || isOnline(e.location)).map(eventRow), ...nights.filter((e) => isOnline(e.place)).map(nightRow)]
    .sort((a, b) => a.iso!.localeCompare(b.iso!)).slice(0, MOST);
  const remote: NearRow[] = [
    ...jobs.filter((j) => j.remote && !gigs.includes(j)).slice(0, 3).map((j): NearRow => ({ id: j.id, to: `/jobs/${j.id}`, title: j.title, line: [t('Near.remoteGig'), j.rate].filter(Boolean).join(' • '), icon: 'jobs' })),
    ...openCalls.filter((c) => c.remote && !calls.includes(c)).slice(0, 3).map((c): NearRow => ({ id: c.id, to: `/casting/${c.id}`, title: c.title, line: [t('Near.remoteCall'), c.pay].filter(Boolean).join(' • '), icon: 'casting' })),
  ];
  const online = all && (
    <OnlineSection rows={[...dated, ...remote]} places={[
      { to: '/spaces/lounge', label: t('studio:Nav.lounge'), icon: 'lounge' },
      { to: '/spaces', label: t('studio:Nav.spaces'), icon: 'roomsDoor' },
      ...(isModuleOn('screening') ? [{ to: '/screening', label: t('studio:Nav.screening'), icon: 'screening' as const }] : []),
      { to: '/lab', label: t('studio:Nav.lab'), icon: 'lab' },
    ]} />
  );
  if (!ready) {
    return (
      <div className="flex flex-col gap-5">
        <EmptyState title={t('Near.noPlace')} action={<Link to="/me/edit" className={goldButton}>{t('Near.addPlace')}</Link>}>{t('Near.noPlaceBody')}</EmptyState>
        {online}
      </div>
    );
  }

  const found = {
    chapter: chapters.length, people: people.length, projects: projects.length, events: events.length, gigs: gigs.length, opportunities: calls.length,
    crews: crews.length, screenings: screenings.length,
  };
  const kinds = (Object.keys(found) as (keyof typeof found)[]).filter((k) => (k === 'screenings' ? on.events || on.nights : on[k]));
  const missing = kinds.filter((k) => found[k] === 0);

  if (missing.length === kinds.length) {
    return (
      <div className="flex flex-col gap-5">
        <EmptyState title={t('Near.none')} action={<Link to="/members?tab=location" className={goldButton}>{t('Near.browse')}</Link>}>{t('Near.noneBody', { place })}</EmptyState>
        {online}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {chapters.length > 0 && <NearChapters chapters={chapters} />}
      {people.length > 0 && <PeopleToConnect members={people} title={all ? t('Near.people') : t('Page.tabs.nearPeople')} showPlace />}
      {/* Two columns, each as tall as its own cards, so a short list never leaves a hole beside a long one. */}
      <div className="gap-5 lg:columns-2 [&>*]:mb-5 [&>*]:break-inside-avoid">
        {openToWork.length > 0 && <PeopleToConnect id="near-open-to-work" members={openToWork} title={t('Near.openToWork')} showPlace />}
        {newMembers.length > 0 && <PeopleToConnect id="near-new" members={newMembers} title={t('Near.newMembers')} showPlace />}
        {projects.length > 0 && <ActiveProjects projects={projects} title={t('Near.projects')} />}
        {events.length > 0 && <EventsSoon events={events} title={t('Near.events')} />}
        {screenings.length > 0 && <NearList id="near-screenings" title={t('Near.screenings')} to={on.nights ? '/rough-cuts' : '/events'} rows={screenings} />}
        {gigs.length > 0 && <LearningOpportunities items={gigs.map((job) => ({ kind: 'job' as const, id: `j-${job.id}`, job }))} title={t('Near.gigs')} to="/jobs" />}
        {calls.length > 0 && <CastingCalls calls={calls} allCalls={callsQ.data ?? []} projects={projectsQ.data ?? []} title={t('Near.opportunities')} />}
      </div>
      {crews.length > 0 && <NearCrews crews={crews} />}
      {online}
      {missing.length > 0 && <p className="text-sm text-text/80">{t('Near.nothingYet', { list: fmtList(missing.map((k) => t(`Near.${k}`))) })}</p>}
    </div>
  );
}
