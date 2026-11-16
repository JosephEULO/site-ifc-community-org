import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { DEFAULT_DISCOVERY, type DiscoverySectionId } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { groupPath, MEMBER_GROUPS, type MemberGroupId } from '@/core/taxonomy/groups';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { goldButton, outlineButton, PhotoHeader } from '../kit';
import type { StudioPhotoId } from '../photos';
import { ActiveSpaces, CastingCalls, FeaturedFilmmaker, FeaturedProjects, LearningOpportunities, UpcomingEvents } from '../discover/DiscoverSections';
import { DiscoverSectionsEditor, GettingStarted, TopPosts } from '../discover/DiscoverExtras';
import { ActiveProjects, BrowseByCategory, EventsSoon, FeaturedNow, PeopleToConnect, type CategoryTile, type FeaturedItem } from '../discover/DiscoverV2';
import { useDiscoverData, type DiscoverData, type LearningItem } from '../discover/useDiscoverData';

type Tab = 'all' | 'people' | 'projects' | 'spaces' | 'events' | 'opportunities' | 'resources';
type IconName = Parameters<typeof Icon>[0]['name'];
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'all', label: 'All', icon: 'spaces' },
  { id: 'people', label: 'People', icon: 'members' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'spaces', label: 'Spaces', icon: 'lounge' },
  { id: 'events', label: 'Events', icon: 'events' },
  { id: 'opportunities', label: 'Opportunities', icon: 'casting' },
  { id: 'resources', label: 'Resources', icon: 'resources' },
];

const GROUP_ICONS: Record<MemberGroupId, IconName> = { actors: 'masks', 'above-the-line': 'chair', 'below-the-line': 'gear' };
/** An icon for each part of a people group, as in the mockup's Includes row. */
const PART_ICONS: Record<string, IconName> = {
  actors: 'masks', voice: 'mic', stunts: 'spark', background: 'users', movement: 'applause', hosts: 'mic',
  directors: 'film', producers: 'casting', writers: 'quote', creators: 'insight', 'executive-producers': 'spaces', development: 'members',
  camera: 'monitor', 'lighting-grip': 'sun', sound: 'mic', art: 'image', hmw: 'heart', post: 'roughcuts', production: 'list',
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Featured Right Now: one of each kind in turn (project, event, Space, casting call), two rounds. */
function featuredItems(d: DiscoverData, show: { events: boolean; spaces: boolean; calls: boolean }): FeaturedItem[] {
  const rounds: FeaturedItem[][] = [
    d.projects.map((p, order) => ({
      kind: 'project' as const, id: p.id, title: p.title, order, still: p.still,
      line: [p.stage, p.lookingFor.length ? `Seeking ${p.lookingFor[0]}` : ''].filter(Boolean).join(' • '),
      to: `/${p.kind === 'Challenge' ? 'challenges' : 'projects'}/${p.id}`,
    })),
    (show.events ? d.events : []).map((e, order) => ({
      kind: 'event' as const, id: e.id, title: e.title, order, line: [shortDate(e.startsAt), e.location].filter(Boolean).join(' • '), to: `/events/${e.id}`,
    })),
    (show.spaces ? d.spaces.slice(0, 2) : []).map((s, order) => ({
      kind: 'space' as const, id: s.id, title: s.name, order, still: s.cover, line: s.tagline, to: `/spaces/${s.slug}`,
    })),
    (show.calls ? d.calls : []).map((c, order) => ({
      kind: 'casting' as const, id: c.id, title: c.title, order, to: `/casting/${c.id}`,
      line: [c.paid ? c.pay || 'Paid' : 'Unpaid', c.roleName, c.remote ? 'Remote' : c.location].filter(Boolean).join(' • '),
    })),
  ];
  const out: FeaturedItem[] = [];
  for (let i = 0; i < 2; i++) for (const r of rounds) if (r[i]) out.push(r[i]!);
  return out;
}

interface OtherTile extends CategoryTile { on: boolean }

/**
 * Discover in the Studio layout (Joey's mockup v2, 2026-11-16): a photo header, tabs that filter the page, Featured
 * Right Now, Browse by Category, and People to Connect With, Active Projects and Upcoming Events. Real data only;
 * tabs, tiles and sections whose module is off, or that have nothing in them, don't show. The Super Admin can still
 * rename or hide sections ("Change sections"), and a hidden section's items leave Featured Right Now too.
 */
export function StudioDiscover() {
  const { viewer } = useViewer();
  const d = useDiscoverData();
  const [tab, setTab] = useState<Tab>('all');
  const [editing, setEditing] = useState(false);

  // The Super Admin's settings: a hidden section stays hidden; a renamed one shows the new name.
  const setting = (id: DiscoverySectionId, mockupTitle: string) => {
    const s = d.settings.find((x) => x.id === id);
    const changed = s && s.title !== DEFAULT_DISCOVERY.find((x) => x.id === id)?.title;
    return { hidden: Boolean(s?.hidden), title: changed ? s!.title : mockupTitle };
  };
  const near = setting('near', 'People to Connect With');
  const spacesS = setting('spaces', 'Active Spaces');
  const eventsS = setting('events', 'Upcoming Events');
  const callsS = setting('calls', 'Casting Calls');
  const welcome = setting('welcome', 'Getting started');
  const posts = setting('posts', 'Top posts this week');

  const show = {
    people: !near.hidden && d.collaborators.length > 0,
    spaces: !spacesS.hidden && d.spaces.length > 0,
    events: !eventsS.hidden && d.events.length > 0,
    calls: !callsS.hidden && d.calls.length > 0,
  };
  const signedIn = Boolean(viewer.member);

  // Browse by Category: the three people groups open the member directory; the rest list a few real items.
  const groupTiles: CategoryTile[] = isModuleOn('members') ? MEMBER_GROUPS.map((g) => ({
    id: g.id, label: g.label, tagline: g.tagline, icon: GROUP_ICONS[g.id], description: g.description, photoId: `category-${g.id}` as StudioPhotoId,
    to: groupPath(g.id), browseLabel: `Browse ${g.label}`,
    includes: g.parts.map((p) => ({ label: p.label, note: p.note, to: groupPath(g.id, p.id), icon: PART_ICONS[p.id] })),
  })) : [];
  const openCalls = callsS.hidden ? [] : d.allCalls.filter((c) => c.status === 'open');
  const otherTiles: OtherTile[] = [
    {
      id: 'spaces', label: 'Spaces', tagline: 'Join a Community', icon: 'spaces', photoId: 'category-spaces', to: '/spaces', browseLabel: 'Browse Spaces', on: true,
      description: 'Communities inside the Collective for a craft, a place or a project. Join one to post, chat and meet people.',
      includes: d.moreSpaces.map((s) => ({ label: s.name, to: `/spaces/${s.slug}` })),
    },
    {
      id: 'projects', label: 'Projects', tagline: 'Discover & Collaborate', icon: 'projects', photoId: 'category-projects', to: '/projects', browseLabel: 'Browse Projects',
      on: isModuleOn('projects'), description: 'Films and series members are making, and the people they’re looking for.',
      includes: d.moreProjects.map((p) => ({ label: p.title, to: `/${p.kind === 'Challenge' ? 'challenges' : 'projects'}/${p.id}` })),
    },
    {
      id: 'events', label: 'Events', tagline: 'Meet, Learn & Network', icon: 'events', photoId: 'category-events', to: '/events', browseLabel: 'Browse Events',
      on: isModuleOn('events'), description: 'Screenings, workshops and meetups, online and around the region.',
      includes: d.moreEvents.map((e) => ({ label: e.title, note: shortDate(e.startsAt), to: `/events/${e.id}` })),
    },
    {
      id: 'casting', label: 'Casting Calls', tagline: 'Auditions & Roles', icon: 'casting', photoId: 'category-casting', to: '/casting', browseLabel: 'Browse Casting Calls',
      on: isModuleOn('casting') && signedIn, description: 'Auditions and roles posted by members, paid and unpaid.',
      includes: openCalls.slice(0, 6).map((c) => ({ label: c.roleName, note: c.title, to: `/casting/${c.id}` })),
    },
    {
      id: 'jobs', label: 'Job Board', tagline: 'Work & Paid Gigs', icon: 'jobs', photoId: 'category-jobs', to: '/jobs', browseLabel: 'Browse the Job Board',
      on: isModuleOn('jobs') && signedIn, description: 'Paid gigs and crew calls from members’ productions.',
      includes: d.jobs.map((j) => ({ label: j.title, to: `/jobs/${j.id}` })),
    },
  ];
  const tiles: CategoryTile[] = [...groupTiles, ...otherTiles.filter((t) => t.on)];

  const featured = featuredItems(d, show);
  const jobItems: LearningItem[] = d.jobs.map((job) => ({ kind: 'job', id: `j-${job.id}`, job }));

  const has: Record<Exclude<Tab, 'all'>, boolean> = {
    people: Boolean(d.featured) || show.people || groupTiles.length > 0,
    projects: d.moreProjects.length > 0,
    spaces: !spacesS.hidden && d.moreSpaces.length > 0,
    events: !eventsS.hidden && d.moreEvents.length > 0,
    opportunities: openCalls.length > 0 || jobItems.length > 0,
    resources: d.learning.length > 0,
  };
  const tabs = TABS.filter((t) => t.id === 'all' || has[t.id]);
  const current: Tab = tab === 'all' || has[tab] ? tab : 'all';
  const nothing = !d.loading && !Object.values(has).some(Boolean) && featured.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader
        photoId="discover-header"
        photoLabel="Discover header"
        eyebrow="Discover"
        title="Discover"
        actions={isSuperAdmin(viewer)
          ? <button type="button" className={outlineButton} onClick={() => setEditing(true)}>Change sections</button>
          : !viewer.member ? <Link to="/join" className={goldButton}>Join free</Link> : undefined}
      >
        Find people, projects, opportunities, and what’s happening across the Collective.
      </PhotoHeader>

      {tabs.length > 2 && (
        <div role="group" aria-label="Show on Discover" className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 sm:flex-wrap sm:overflow-visible">
          {tabs.map((t) => {
            const on = t.id === current;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => setTab(t.id)}
                className={clsx('inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-[15px] transition',
                  on ? 'bg-gradient-to-b from-[#e8b94f] to-[#c9952f] font-semibold text-ink' : 'text-text hover:bg-surface-2')}
              >
                <Icon name={t.icon} className="size-5 [stroke-width:1.45]" />{t.label}
              </button>
            );
          })}
        </div>
      )}

      {d.loading ? <Skeleton className="h-96" /> : nothing ? (
        <EmptyState title="Nothing to discover yet">New members, projects and events will show here as they arrive.</EmptyState>
      ) : (
        <>
          {current === 'all' && (
            <>
              {featured.length > 0 && <FeaturedNow items={featured} />}
              {tiles.length > 0 && <BrowseByCategory tiles={tiles} />}
              {(show.people || d.moreProjects.length > 0 || show.events) && (
                <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
                  {show.people && <PeopleToConnect members={d.collaborators} title={near.title} />}
                  {d.moreProjects.length > 0 && <ActiveProjects projects={d.moreProjects.slice(0, 3)} />}
                  {show.events && <EventsSoon events={d.moreEvents.slice(0, 3)} title={eventsS.title} />}
                </div>
              )}
              {!posts.hidden && <TopPosts title={posts.title} />}
              {!welcome.hidden && <GettingStarted title={welcome.title} />}
            </>
          )}
          {current === 'people' && (
            <>
              {groupTiles.length > 0 && <BrowseByCategory tiles={groupTiles} />}
              <div className="grid gap-5 lg:grid-cols-12">
                {d.featured && <FeaturedFilmmaker member={d.featured} className={show.people ? 'lg:col-span-5' : 'lg:col-span-12'} />}
                {show.people && <PeopleToConnect members={d.collaborators} title={near.title} className={d.featured ? 'lg:col-span-7' : 'lg:col-span-12'} />}
              </div>
            </>
          )}
          {current === 'projects' && (
            <div className="grid gap-5 lg:grid-cols-12">
              {d.projects.length > 0 && <FeaturedProjects projects={d.projects} className="lg:col-span-7" />}
              <ActiveProjects projects={d.moreProjects} className={d.projects.length ? 'lg:col-span-5' : 'lg:col-span-12'} />
            </div>
          )}
          {current === 'spaces' && <ActiveSpaces spaces={d.moreSpaces} title={spacesS.title} />}
          {current === 'events' && <UpcomingEvents events={d.moreEvents} title={eventsS.title} />}
          {current === 'opportunities' && (
            <div className="grid gap-5 lg:grid-cols-2">
              {openCalls.length > 0 && <CastingCalls calls={openCalls.slice(0, 6)} allCalls={d.allCalls} projects={d.allProjects} title={callsS.title} />}
              {jobItems.length > 0 && <LearningOpportunities items={jobItems} title="Job Board" to="/jobs" />}
            </div>
          )}
          {current === 'resources' && (
            <LearningOpportunities items={d.learning} title="Learning & Resources" to={d.learning.some((i) => i.kind === 'resource') ? '/resources' : '/lab'} />
          )}
        </>
      )}

      {editing && <DiscoverSectionsEditor sections={d.settings} onClose={() => setEditing(false)} />}
    </div>
  );
}
