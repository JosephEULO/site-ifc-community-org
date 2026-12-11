import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn, spaceMemberCount } from '@/core/api';
import { getRoleGroupCounts } from '@/core/directory';
import { DEFAULT_DISCOVERY, type DiscoverySectionId } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { groupPath, MEMBER_GROUPS, type MemberGroupId } from '@/core/taxonomy/groups';
import { EmptyState, Icon, Skeleton, type FilmArt } from '@/design-system';
import { goldButton, outlineButton, PhotoHeader, photoOr } from '../kit';
import { poolPhoto, STUDIO_PHOTOS, type StudioPhotoId } from '../photos';
import { ActiveSpaces, CastingCalls, FeaturedFilmmaker, FeaturedProjects, LearningOpportunities, UpcomingEvents } from '../discover/DiscoverSections';
import { DiscoverSectionsEditor, GettingStarted, TopPosts } from '../discover/DiscoverExtras';
import { ActiveProjects, BrowseByCategory, EventsSoon, FeaturedNow, PeopleToConnect, type CategoryTile, type FeaturedItem } from '../discover/DiscoverV2';
import { jobRoleIcon } from '../discover/jobRoleIcon';
import { useDiscoverData, type DiscoverData, type LearningItem } from '../discover/useDiscoverData';
import { kindText, stageText } from '../terms';
import { fmtDate, t as tr, useT } from '@/core/i18n';
import { CrewDiscoverRows } from '@/features/crews/CrewDiscoverRows';

type Tab = 'all' | 'people' | 'projects' | 'spaces' | 'events' | 'opportunities' | 'resources';
type IconName = Parameters<typeof Icon>[0]['name'];
/** Tab labels are studioDiscover.json Page.tabs.<id>. */
const TABS: { id: Tab; icon: IconName }[] = [
  { id: 'all', icon: 'spaces' },
  { id: 'people', icon: 'members' },
  { id: 'projects', icon: 'projects' },
  { id: 'spaces', icon: 'lounge' },
  { id: 'events', icon: 'events' },
  { id: 'opportunities', icon: 'casting' },
  { id: 'resources', icon: 'resources' },
];

const GROUP_ICONS: Record<MemberGroupId, IconName> = { actors: 'masks', 'above-the-line': 'chair', 'below-the-line': 'clapper' };
/** Film-style pictures on the Browse by Category tiles (Joey, 2026-11-26). */
const GROUP_ART: Record<MemberGroupId, FilmArt> = { actors: 'masks', 'above-the-line': 'chair', 'below-the-line': 'camera' };
/**
 * An icon for each part of a people group, each one the role itself (Joey, Nov 16): a camera for Camera, a leaping
 * figure for Stunts, a dancer for Dance & Movement, a walkie-talkie for Production, a brush for Hair & Makeup and a
 * hanger for Wardrobe.
 */
const PART_ICONS: Record<string, IconName> = {
  actors: 'masks', voice: 'mic', stunts: 'stunt', background: 'users', movement: 'dance', hosts: 'podium',
  directors: 'chair', producers: 'clipboard', writers: 'pen', creators: 'creator', 'executive-producers': 'dollar', development: 'script',
  camera: 'camera', 'lighting-grip': 'bulb', sound: 'mic', art: 'palette', 'hair-makeup': 'brush', wardrobe: 'hanger', post: 'scissors', production: 'walkie',
};

const shortDate = (iso: string) => fmtDate(iso, { month: 'short', day: 'numeric' });
/** "Brooklyn, NY and online" as "Brooklyn"; "Online" stays. */
const placeShort = (where: string) => where.split(/,| and /)[0]?.trim() ?? '';
/** Every part of every people group, and each group as a whole, as role lists for role_group_counts (file 64). */
const GROUP_ROLE_SETS: Record<string, string[]> = Object.fromEntries(MEMBER_GROUPS.flatMap((g) => [
  [`group:${g.id}`, [...new Set(g.parts.flatMap((p) => p.roleIds))]],
  ...g.parts.map((p) => [`${g.id}:${p.id}`, p.roleIds] as const),
]));

/** Featured Right Now: one of each kind in turn (project, event, Space, casting call), two rounds. */
function featuredItems(d: DiscoverData, show: { events: boolean; spaces: boolean; calls: boolean }): FeaturedItem[] {
  const rounds: FeaturedItem[][] = [
    d.projects.map((p, order) => ({
      kind: 'project' as const, id: p.id, title: p.title, order, still: p.still,
      line: [stageText(p.stage), p.lookingFor.length ? tr('studioDiscover:Page.seekingOne', { role: p.lookingFor[0] }) : ''].filter(Boolean).join(' • '),
      to: `/${p.kind === 'Challenge' ? 'challenges' : 'projects'}/${p.id}`,
    })),
    (show.events ? d.events : []).map((e, order) => ({
      kind: 'event' as const, id: e.id, title: e.title, order, line: [shortDate(e.startsAt), e.location].filter(Boolean).join(' • '), to: `/events/${e.id}`,
      // Event cards (Joey, 2026-11-28): the event's own picture and its date box, when the event_cards switch is on.
      ...(isModuleOn('event_cards') ? { still: e.banner?.src ? e.banner : e.image, iso: e.startsAt } : {}),
    })),
    (show.spaces ? d.spaces.slice(0, 2) : []).map((s, order) => ({
      kind: 'space' as const, id: s.id, title: s.name, order, still: s.cover, line: s.tagline, to: `/spaces/${s.slug}`,
    })),
    (show.calls ? d.calls : []).map((c, order) => ({
      kind: 'casting' as const, id: c.id, title: c.title, order, to: `/casting/${c.id}`,
      line: [c.paid ? c.pay || tr('studioDiscover:Sections.paid') : tr('studioDiscover:Sections.unpaid'), c.roleName, c.remote ? tr('studioDiscover:Sections.remote') : c.location].filter(Boolean).join(' • '),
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
  const { viewer, account } = useViewer();
  const d = useDiscoverData();
  const [tab, setTab] = useState<Tab>('all');
  const [editing, setEditing] = useState(false);
  const { t } = useT('studioDiscover');

  // The Super Admin's settings: a hidden section stays hidden; a renamed one shows the new name.
  const setting = (id: DiscoverySectionId, mockupTitle: string = t(`Page.titles.${id}`)) => {
    const s = d.settings.find((x) => x.id === id);
    const changed = s && s.title !== DEFAULT_DISCOVERY.find((x) => x.id === id)?.title;
    return { hidden: Boolean(s?.hidden), title: changed ? s!.title : mockupTitle };
  };
  const near = setting('near');
  const spacesS = setting('spaces');
  const eventsS = setting('events');
  const callsS = setting('calls');
  const welcome = setting('welcome');
  const posts = setting('posts');

  const show = {
    people: !near.hidden && d.collaborators.length > 0,
    spaces: !spacesS.hidden && d.spaces.length > 0,
    events: !eventsS.hidden && d.events.length > 0,
    calls: !callsS.hidden && d.calls.length > 0,
  };
  const signedIn = Boolean(viewer.member);

  // Browse by Category (Joey, Nov 16, the redesigned panels): the three people groups list their parts with how many
  // people are in each; the rest list real items with their count. Everything here is real data.
  const { data: groupCounts } = useQuery({
    queryKey: ['role-group-counts', account.id], queryFn: () => getRoleGroupCounts(viewer, GROUP_ROLE_SETS),
    enabled: signedIn && isModuleOn('members'), staleTime: 60_000,
  });
  const members = (n: number | undefined) => (n == null ? undefined : t('Page.panel.members', { count: n }));
  const film = isModuleOn('film_icons');
  const groupTiles: CategoryTile[] = isModuleOn('members') ? MEMBER_GROUPS.map((g) => ({
    id: g.id, label: t(`studio:Nav.${g.id}`, { defaultValue: g.label }), tagline: t(`Page.groups.${g.id}.tagline`, { defaultValue: g.tagline }), icon: GROUP_ICONS[g.id], art: film ? GROUP_ART[g.id] : undefined,
    description: t(`Page.groups.${g.id}.description`, { defaultValue: g.description }), photoId: `category-${g.id}` as StudioPhotoId,
    to: groupPath(g.id), browseLabel: t('Page.browseGroup', { group: t(`studio:Nav.${g.id}`, { defaultValue: g.label }) }),
    heading: t(`Page.panel.heading.${g.id}`),
    count: g.id === 'actors' ? members(groupCounts?.[`group:${g.id}`])
      : t(g.id === 'above-the-line' ? 'Page.panel.roles' : 'Page.panel.departments', { count: g.parts.length }),
    total: g.parts.length,
    items: g.parts.map((p) => ({
      key: p.id, label: t(`studioMembers:parts.${g.id}.${p.id}`, { defaultValue: p.label }), to: groupPath(g.id, p.id),
      lead: { kind: 'icon' as const, icon: PART_ICONS[p.id] ?? GROUP_ICONS[g.id] },
      sub: [p.note && t(`Page.notes.${p.id}`, { defaultValue: p.note }), members(groupCounts?.[`${g.id}:${p.id}`])].filter(Boolean).join(' · ') || undefined,
    })),
  })) : [];
  const openCalls = callsS.hidden ? [] : d.allCalls.filter((c) => c.status === 'open');
  const projectOf = (id: string | null) => (id ? d.allProjects.find((p) => p.id === id) : undefined);
  const pay = (paid: boolean, text?: string) => ({ text: text || t(paid ? 'Page.panel.paid' : 'Page.panel.unpaid'), paid });
  const otherTiles: OtherTile[] = [
    {
      id: 'spaces', label: t('Page.tiles.spaces.label'), tagline: t('Page.tiles.spaces.tagline'), icon: 'spaces', art: film ? 'stageDoor' : undefined, photoId: 'category-spaces', to: '/spaces', browseLabel: t('Page.tiles.spaces.browse'), on: true,
      description: t('Page.tiles.spaces.description'),
      heading: t('Page.panel.heading.spaces'), count: t('Page.panel.spaces', { count: d.totals.spaces }), total: d.totals.spaces,
      items: d.moreSpaces.map((sp) => ({
        key: sp.id, label: sp.name, to: `/spaces/${sp.slug}`, sub: members(spaceMemberCount(sp)),
        lead: { kind: 'cover' as const, photo: photoOr(sp.cover, STUDIO_PHOTOS[poolPhoto('space', sp.id)]) },
      })),
    },
    {
      id: 'projects', label: t('Page.tiles.projects.label'), tagline: t('Page.tiles.projects.tagline'), icon: 'projects', art: film ? 'filmstrip' : undefined, photoId: 'category-projects', to: '/projects', browseLabel: t('Page.tiles.projects.browse'),
      on: isModuleOn('projects'), description: t('Page.tiles.projects.description'),
      heading: t('Page.panel.heading.projects'), count: t('Page.panel.projects', { count: d.totals.projects }), total: d.totals.projects,
      items: d.moreProjects.map((p) => ({
        key: p.id, label: p.title, to: `/${p.kind === 'Challenge' ? 'challenges' : 'projects'}/${p.id}`,
        sub: [p.kind === 'Challenge' ? t('V2.challenge') : '', stageText(p.stage), p.lookingFor[0] ? t('Page.seekingOne', { role: p.lookingFor[0] }) : ''].filter(Boolean).join(' · ') || undefined,
        lead: { kind: 'poster' as const, photo: photoOr(p.still, STUDIO_PHOTOS[poolPhoto('project', p.id)]) },
      })),
    },
    {
      id: 'events', label: t('Page.tiles.events.label'), tagline: t('Page.tiles.events.tagline'), icon: 'events', art: film ? 'ticket' : undefined, photoId: 'category-events', to: '/events', browseLabel: t('Page.tiles.events.browse'),
      on: isModuleOn('events'), description: t('Page.tiles.events.description'),
      heading: t('Page.panel.heading.events'), count: t('Page.panel.events', { count: d.totals.events }), total: d.totals.events,
      items: d.moreEvents.map((e) => ({
        key: e.id, label: e.title, to: `/events/${e.id}`, sub: [kindText(e.kind), placeShort(e.location)].filter(Boolean).join(' · ') || undefined,
        lead: { kind: 'date' as const, iso: e.startsAt, eventId: e.id },
      })),
    },
    {
      id: 'casting', label: t('Page.tiles.casting.label'), tagline: t('Page.tiles.casting.tagline'), icon: 'casting', art: film ? 'megaphone' : undefined, photoId: 'category-casting', to: '/casting', browseLabel: t('Page.tiles.casting.browse'),
      on: isModuleOn('casting') && signedIn, description: t('Page.tiles.casting.description'),
      heading: t('Page.panel.heading.casting'), count: t('Page.panel.open', { count: openCalls.length }), total: openCalls.length,
      items: openCalls.slice(0, 6).map((c) => ({
        key: c.id, label: c.roleName, to: `/casting/${c.id}`, sub: projectOf(c.projectId)?.title ?? c.title,
        badge: pay(c.paid), lead: { kind: 'icon' as const, icon: 'masks' as const },
      })),
    },
    {
      id: 'jobs', label: t('Page.tiles.jobs.label'), tagline: t('Page.tiles.jobs.tagline'), icon: 'jobs', art: film ? 'callSheet' : undefined, photoId: 'category-jobs', to: '/jobs', browseLabel: t('Page.tiles.jobs.browse'),
      on: isModuleOn('jobs') && signedIn, description: t('Page.tiles.jobs.description'),
      heading: t('Page.panel.heading.jobs'), count: t('Page.panel.open', { count: d.totals.jobs }), total: d.totals.jobs,
      items: d.jobs.map((j) => ({
        key: j.id, label: j.title, to: `/jobs/${j.id}`, sub: j.dates || undefined,
        badge: pay(Boolean(j.rate), j.rate), lead: { kind: 'icon' as const, icon: jobRoleIcon(j) },
      })),
    },
  ];
  const tiles: CategoryTile[] = [...groupTiles, ...otherTiles.filter((x) => x.on)];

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
  const tabs = TABS.filter((x) => x.id === 'all' || has[x.id]);
  const current: Tab = tab === 'all' || has[tab] ? tab : 'all';
  const nothing = !d.loading && !Object.values(has).some(Boolean) && featured.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader
        photoId="discover-header"
        photoLabel={t('Page.photoLabel')}
        eyebrow={t('Page.title')}
        title={t('Page.title')}
        actions={isSuperAdmin(viewer)
          ? <button type="button" className={outlineButton} onClick={() => setEditing(true)}>{t('Page.change')}</button>
          : !viewer.member ? <Link to="/join" className={goldButton}>{t('Page.joinFree')}</Link> : undefined}
      >
        {t('Page.intro')}
      </PhotoHeader>

      {tabs.length > 2 && (
        <div role="group" aria-label={t('Page.show')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
          {tabs.map((x) => {
            const on = x.id === current;
            return (
              <button
                key={x.id}
                type="button"
                aria-pressed={on}
                onClick={() => setTab(x.id)}
                className={clsx('inline-flex min-w-0 items-center gap-2 text-start rounded-lg px-4 py-2.5 text-[15px] transition',
                  on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}
              >
                <Icon name={x.id === 'spaces' && film ? 'roomsDoor' : x.icon} className="size-5 shrink-0 [stroke-width:1.45]" /><span className="min-w-0 break-words">{t(`Page.tabs.${x.id}`)}</span>
              </button>
            );
          })}
        </div>
      )}

      {d.loading ? <Skeleton className="h-96" /> : nothing ? (
        <EmptyState title={t('Page.nothing')}>{t('Page.nothingBody')}</EmptyState>
      ) : (
        <>
          {current === 'all' && (
            <>
              {featured.length > 0 && <FeaturedNow items={featured} />}
              {tiles.length > 0 && <BrowseByCategory tiles={tiles} />}
              {/* Getting started sits right under the category banner (Joey, 2026-11-29). */}
              {!welcome.hidden && <GettingStarted title={welcome.title} />}
              {(show.people || d.moreProjects.length > 0 || show.events) && (
                <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
                  {show.people && <PeopleToConnect members={d.collaborators} title={near.title} />}
                  {d.moreProjects.length > 0 && <ActiveProjects projects={d.moreProjects.slice(0, 3)} />}
                  {show.events && <EventsSoon events={d.moreEvents.slice(0, 3)} title={eventsS.title} />}
                </div>
              )}
              {!posts.hidden && <TopPosts title={posts.title} />}
              {/* Independent Crews (Dec 2, 2026): "Crews near you" and "Crews looking for you", each hidden when empty. */}
              <CrewDiscoverRows />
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
              {jobItems.length > 0 && <LearningOpportunities items={jobItems} title={t('Page.jobBoard')} to="/jobs" />}
            </div>
          )}
          {current === 'resources' && (
            <LearningOpportunities items={d.learning} title={t('Page.learning')} to={d.learning.some((i) => i.kind === 'resource') ? '/resources' : '/lab'} />
          )}
        </>
      )}

      {editing && <DiscoverSectionsEditor sections={d.settings} onClose={() => setEditing(false)} />}
    </div>
  );
}
