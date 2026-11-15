/**
 * The Studio Events page (Joey's Events mockup, 2026-11-15): photo header, kind tabs, the featured carousel, the
 * upcoming list, a month calendar, "Find Events" and "Host an Event". Everything the classic page does stays: create
 * and edit (EventFormDialog), RSVP and sign-up, and the staff admin tools (from each row's "…" menu, on the event page).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getEvents } from '@/core/api';
import { COMMUNITY_IS_DEMO } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { canManageCommunityContent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import { Icon, MockBadge, Skeleton } from '@/design-system';
import { EventFormDialog } from '@/features/events/EventFormDialog';
import { goldButton, outlineButton, PhotoHeader, PhotoImg, StudioCard, StudioPhotoEdit, StudioTabs, useStudioPhoto } from '../kit';
import { EventRow } from './EventRow';
import { dayKey, isPast, matchesFind, matchesTab, nextEvents, NO_FILTERS, tabsFor, type EventTab, type FindFilters } from './eventFilters';
import { FeaturedEvents } from './FeaturedEvents';
import { FindEvents } from './FindEvents';
import { MonthCalendar } from './MonthCalendar';

const CALENDAR_ID = 'events-calendar';

function HostCard({ onCreate }: { onCreate: () => void }) {
  const photo = useStudioPhoto('host-card');
  return (
    <StudioCard aria-labelledby="host-event-title" className="relative isolate overflow-hidden">
      <div className="absolute inset-y-0 right-0 -z-10 w-2/3"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-surface via-surface/90 to-surface/20" />
      <div className="flex flex-col gap-3 p-5">
        <h2 id="host-event-title" className="font-display text-[1.6rem] leading-tight">Host an Event</h2>
        <p className="max-w-[16rem] text-sm text-text/85">Share your knowledge, screen your work, or bring the community together.</p>
        <button type="button" onClick={onCreate} className={`${outlineButton} w-fit`}>Create an Event <Icon name="arrow" className="size-4" /></button>
      </div>
      <StudioPhotoEdit id="host-card" label="Host an Event card" className="absolute right-3 top-3" />
    </StudioCard>
  );
}

function filterLabel(day: string | null, f: FindFilters): string {
  const parts: string[] = [];
  if (day) parts.push(`on ${new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`);
  if (f.kind) parts.push(`type ${f.kind}`);
  if (f.location) parts.push(`in ${f.location}`);
  if (f.month) parts.push(`in ${new Date(`${f.month}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`);
  return parts.join(', ');
}

export function StudioEventsPage() {
  const { viewer } = useViewer();
  const { data: events = [], isLoading } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const [tab, setTab] = useState<EventTab>('all');
  const [day, setDay] = useState<string | null>(null);
  const [find, setFind] = useState<FindFilters>(NO_FILTERS);
  const [findKey, setFindKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);
  const canCreate = canManageCommunityContent(viewer);

  const tabs = tabsFor(events);
  const current = tabs.some((t) => t.id === tab) ? tab : 'all';
  const inTab = events.filter((e) => matchesTab(e, current));
  const found = inTab.filter((e) => matchesFind(e, find));
  const shown = day ? found.filter((e) => dayKey(e.startsAt) === day) : found.filter((e) => !isPast(e));
  const past = day ? [] : found.filter((e) => isPast(e)).reverse();
  const featured = nextEvents(events).slice(0, 3);
  const filtered = Boolean(day || find.kind || find.location || find.month);
  const clear = () => { setDay(null); setFind(NO_FILTERS); setFindKey((k) => k + 1); };

  return (
    <div className="studio-events flex flex-col gap-6">
      <PhotoHeader
        photoId="events-header" photoLabel="Events page header" eyebrow="EVENTS" title="Events"
        actions={COMMUNITY_IS_DEMO ? <MockBadge>Preview: RSVPs stay in this browser</MockBadge> : undefined}
      >
        Workshops, screenings, meetups and special events for independent filmmakers, actors, and creative professionals.
      </PhotoHeader>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <StudioTabs tabs={tabs} current={current} onChange={(t) => setTab(t)} label="Event types" className="min-w-0 flex-1" />
        {canCreate && (
          <button type="button" onClick={() => setCreating(true)} className={goldButton}><Icon name="plus" className="size-4" />Create Event</button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {isLoading ? <Skeleton className="h-72" /> : <FeaturedEvents events={featured} />}

          <StudioCard aria-labelledby="upcoming-events-title" className="p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="upcoming-events-title" className="font-display text-[1.6rem] leading-tight">{day ? 'Events that day' : 'Upcoming Events'}</h2>
              <a href={`#${CALENDAR_ID}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-tungsten hover:underline">View Calendar <Icon name="arrow" className="size-3.5" /></a>
            </div>
            {filtered && (
              <p role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-text/85">
                Showing events {filterLabel(day, find)}.
                <button type="button" onClick={clear} className="font-medium text-tungsten hover:underline">Clear filters</button>
              </p>
            )}
            {isLoading && <Skeleton className="mt-4 h-40" />}
            {!isLoading && shown.length === 0 && (
              <p className="mt-4 text-sm text-text/85">
                {events.length === 0 ? 'No events are scheduled yet. New workshops, screenings and meetups will show up here.' : 'No events match. Try another day, type or place.'}
              </p>
            )}
            {shown.length > 0 && (
              <ul aria-label={day ? 'Events that day' : 'Upcoming events'} className="mt-2">
                {shown.map((e) => <EventRow key={e.id} event={e} onEdit={() => setEditing(e)} />)}
              </ul>
            )}
            {past.length > 0 && (
              <details className="mt-4 border-t border-line pt-3">
                <summary className="cursor-pointer text-sm font-medium text-tungsten">Past events ({past.length})</summary>
                <ul aria-label="Past events" className="mt-2">
                  {past.map((e) => <EventRow key={e.id} event={e} onEdit={() => setEditing(e)} past />)}
                </ul>
              </details>
            )}
          </StudioCard>
        </div>

        <aside aria-label="Calendar and filters" className="flex flex-col gap-6">
          <MonthCalendar id={CALENDAR_ID} events={inTab} selected={day} onSelect={setDay} />
          <FindEvents key={findKey} events={events} applied={find} onApply={setFind} />
          {canCreate && <HostCard onCreate={() => setCreating(true)} />}
        </aside>
      </div>

      {creating && <EventFormDialog onClose={() => setCreating(false)} />}
      {editing && <EventFormDialog event={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
