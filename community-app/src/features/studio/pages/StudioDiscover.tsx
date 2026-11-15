import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { DEFAULT_DISCOVERY, type DiscoverySectionId } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { EmptyState, Icon, Skeleton } from '@/design-system';
import { goldButton, outlineButton, PhotoHeader } from '../kit';
import { ActiveSpaces, CastingCalls, Collaborators, FeaturedFilmmaker, FeaturedProjects, LearningOpportunities, UpcomingEvents } from '../discover/DiscoverSections';
import { DiscoverSectionsEditor, GettingStarted, TopPosts } from '../discover/DiscoverExtras';
import { useDiscoverData } from '../discover/useDiscoverData';

type Chip = 'all' | 'people' | 'projects' | 'spaces' | 'events' | 'casting' | 'learning' | 'opportunities';
const CHIPS: { id: Chip; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'all', label: 'All', icon: 'spaces' },
  { id: 'people', label: 'People', icon: 'members' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'spaces', label: 'Spaces', icon: 'lounge' },
  { id: 'events', label: 'Events', icon: 'events' },
  { id: 'casting', label: 'Casting Calls', icon: 'casting' },
  { id: 'learning', label: 'Learning', icon: 'lab' },
  { id: 'opportunities', label: 'Opportunities', icon: 'jobs' },
];

/**
 * Discover in the Studio layout (Joey's mockup, 2026-11-15): a photo header, filter chips, and cards of real people,
 * projects, Spaces, events, casting calls and learning. A chip shows only its own section; chips and sections whose
 * module is off, or that have nothing in them, don't show. The Super Admin can still rename or hide sections.
 */
export function StudioDiscover() {
  const { viewer } = useViewer();
  const d = useDiscoverData();
  const [chip, setChip] = useState<Chip>('all');
  const [editing, setEditing] = useState(false);

  // The Super Admin's settings: a hidden section stays hidden; a renamed one shows the new name.
  const setting = (id: DiscoverySectionId, mockupTitle: string) => {
    const s = d.settings.find((x) => x.id === id);
    const changed = s && s.title !== DEFAULT_DISCOVERY.find((x) => x.id === id)?.title;
    return { hidden: Boolean(s?.hidden), title: changed ? s!.title : mockupTitle };
  };
  const near = setting('near', 'Collaborators to Connect With');
  const spacesS = setting('spaces', 'Active Spaces');
  const eventsS = setting('events', 'Upcoming Events');
  const callsS = setting('calls', 'Casting Calls');
  const welcome = setting('welcome', 'Getting started');
  const posts = setting('posts', 'Top posts this week');

  const showCollaborators = !near.hidden && d.collaborators.length > 0;
  const has: Record<Exclude<Chip, 'all'>, boolean> = {
    people: Boolean(d.featured) || showCollaborators,
    projects: d.projects.length > 0,
    spaces: !spacesS.hidden && d.spaces.length > 0,
    events: !eventsS.hidden && d.events.length > 0,
    casting: !callsS.hidden && d.calls.length > 0,
    learning: d.learning.length > 0,
    opportunities: d.opportunities.length > 0,
  };
  const chips = CHIPS.filter((c) => c.id === 'all' || has[c.id]);
  const current: Chip = chip === 'all' || has[chip] ? chip : 'all';
  const shows = (c: Exclude<Chip, 'all'>) => has[c] && (current === 'all' || current === c);
  // On "All" the cards sit side by side as in the mockup; one section alone takes the full width.
  const span = (wide: string) => (current === 'all' ? wide : 'lg:col-span-12');

  // Learning & Opportunities share one card, as in the mockup; a chip narrows it to its half.
  const learningItems = current === 'learning' ? d.learning : current === 'opportunities' ? d.opportunities
    : [...d.learning.slice(0, 2), ...d.opportunities.slice(0, 1), ...d.learning.slice(2), ...d.opportunities.slice(1)].slice(0, 3);
  const learningTitle = current === 'learning' ? 'Learning' : current === 'opportunities' ? 'Opportunities' : 'Learning & Opportunities';
  const learningTo = current === 'opportunities' || !d.learning.length ? '/jobs' : '/lab';

  const nothing = !d.loading && !Object.values(has).some(Boolean);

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

      {chips.length > 2 && (
        <div role="group" aria-label="Show on Discover" className="flex flex-wrap gap-2">
          {chips.map((c) => {
            const on = c.id === current;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setChip(c.id)}
                className={clsx('inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm transition',
                  on ? 'border-tungsten bg-tungsten font-semibold text-ink' : 'border-line bg-surface text-text hover:border-tungsten/60')}
              >
                <Icon name={c.icon} className="size-4" />{c.label}
              </button>
            );
          })}
        </div>
      )}

      {d.loading ? <Skeleton className="h-96" /> : nothing ? (
        <EmptyState title="Nothing to discover yet">New members, projects and events will show here as they arrive.</EmptyState>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {shows('people') && d.featured && <FeaturedFilmmaker member={d.featured} className={span(has.projects ? 'lg:col-span-5' : 'lg:col-span-12')} />}
          {shows('projects') && <FeaturedProjects projects={d.projects} className={span(d.featured ? 'lg:col-span-7' : 'lg:col-span-12')} />}
          {shows('people') && showCollaborators && <Collaborators members={d.collaborators} title={near.title} className={span(has.spaces ? 'lg:col-span-6' : 'lg:col-span-12')} />}
          {shows('spaces') && <ActiveSpaces spaces={d.spaces} title={spacesS.title} className={span(showCollaborators ? 'lg:col-span-6' : 'lg:col-span-12')} />}
          {shows('events') && <UpcomingEvents events={d.events} title={eventsS.title} className={span('lg:col-span-6 xl:col-span-4')} />}
          {shows('casting') && <CastingCalls calls={d.calls} allCalls={d.allCalls} projects={d.allProjects} title={callsS.title} className={span('lg:col-span-6 xl:col-span-4')} />}
          {(shows('learning') || shows('opportunities')) && learningItems.length > 0 && (
            <LearningOpportunities items={learningItems} title={learningTitle} to={learningTo} className={span('lg:col-span-12 xl:col-span-4')} />
          )}
        </div>
      )}

      {/* From the classic page: kept below the mockup's sections so nothing is lost. */}
      {!d.loading && current === 'all' && (
        <>
          {!posts.hidden && <TopPosts title={posts.title} />}
          {!welcome.hidden && <GettingStarted title={welcome.title} />}
        </>
      )}

      {editing && <DiscoverSectionsEditor sections={d.settings} onClose={() => setEditing(false)} />}
    </div>
  );
}
