import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent } from '@/core/types';
import { Avatar, Icon } from '@/design-system';
import { useOnline } from '@/features/community/OnlinePresence';
import { DateChip, goldButton, photoOr, PhotoImg, Pill, SectionTitle, StudioCard, StudioPhotoEdit, useStudioPhoto, whenLabel } from '../kit';
import { poolPhoto } from '../photos';
import { useHomeMembers } from './FeaturedMembers';
import { useHomeModules } from './useHomeModules';

const SHOWN_ONLINE = 4;

/**
 * "Members Online · N": who else is here right now, from the site's presence (members who switched off
 * "Show when I'm online" never appear). Members only, and only while someone else is online.
 */
export function MembersOnline() {
  const { viewer } = useViewer();
  const ids = useOnline((s) => s.ids);
  const { data } = useHomeMembers();
  if (!viewer.member || !data) return null;
  const online = data.filter((m) => ids.has(m.id) && m.id !== viewer.member?.id);
  if (online.length === 0) return null;
  const extra = online.length - SHOWN_ONLINE;
  return (
    <StudioCard aria-labelledby="home-online" className="p-4">
      <h2 id="home-online" className="font-display text-[1.6rem] leading-tight">
        Members Online <span className="font-sans text-base text-tungsten">· {online.length}</span>
      </h2>
      <ul className="mt-3 flex items-center gap-2">
        {online.slice(0, SHOWN_ONLINE).map((m) => (
          <li key={m.id}>
            <Link to={`/members/${m.handle}`} title={m.displayName} className="relative block rounded-[22%]">
              <Avatar member={m} size="row" />
              <span className="absolute -bottom-0.5 -right-0.5 block size-3 rounded-full bg-success ring-2 ring-surface" aria-hidden />
              <span className="sr-only">{m.displayName}</span>
            </Link>
          </li>
        ))}
        {extra > 0 && (
          <li>
            <Link to="/members" className="grid size-14 place-items-center rounded-[22%] border border-line bg-surface-2 text-sm font-medium hover:border-tungsten">
              +{extra}<span className="sr-only"> more online</span>
            </Link>
          </li>
        )}
      </ul>
    </StudioCard>
  );
}

function EventRow({ event }: { event: CommunityEvent }) {
  // The event's own banner (or picture) when it has one, otherwise a steady photo from the event pool.
  const photo = photoOr(event.banner?.src ? event.banner : event.image, useStudioPhoto(poolPhoto('event', event.id)));
  return (
    <li className="flex gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <DateChip iso={event.startsAt} />
      <div className="h-14 w-16 shrink-0 overflow-hidden rounded-md border border-line"><PhotoImg photo={photo} /></div>
      <div className="min-w-0 flex-1">
        <Link to={`/events/${event.id}`} className="line-clamp-2 text-sm font-medium leading-snug hover:text-tungsten">{event.title}</Link>
        <span className="mt-0.5 block truncate text-xs text-text">{event.location}</span>
        <span className="block text-xs text-muted">{whenLabel(event.startsAt)}</span>
        {event.status === 'postponed' && <Pill tone="rose" className="mt-1">Postponed</Pill>}
      </div>
    </li>
  );
}

/** The next three events that haven't started and aren't cancelled. Hidden when the Events module is off. */
export function UpcomingEvents() {
  const modules = useHomeModules();
  const on = modules.has('events');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents, enabled: on });
  if (!on) return null;
  const now = Date.now();
  const next = (data ?? []).filter((e) => Date.parse(e.startsAt) > now && e.status !== 'cancelled')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  return (
    <StudioCard aria-labelledby="home-events" className="p-4">
      <SectionTitle id="home-events" to="/events" linkLabel="View All" className="mb-3">Upcoming Events</SectionTitle>
      {!data ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface-2" />
      ) : next.length === 0 ? (
        <p className="text-sm text-muted">Nothing on the calendar yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">{next.map((e) => <EventRow key={e.id} event={e} />)}</ul>
      )}
    </StudioCard>
  );
}

/** The Indie Film Lab promo card (photo replaceable by the Super Admin). */
export function LabCard() {
  const modules = useHomeModules();
  const photo = useStudioPhoto('lab-card');
  if (!modules.has('lab')) return null;
  return (
    <StudioCard aria-labelledby="home-lab" className="relative isolate flex min-h-[360px] flex-col overflow-hidden border-tungsten/40 p-6">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/90 via-ink/40 to-ink/85" />
      <StudioPhotoEdit id="lab-card" label="the Indie Film Lab card on the Home page" className="absolute right-3 top-3" />
      <h2 id="home-lab" className="font-display text-[2.1rem] leading-tight">Indie Film Lab</h2>
      <p className="mt-1 text-[15px] text-text">Learn. Create. Produce.</p>
      <p className="mt-1 max-w-[15rem] text-[15px] leading-snug text-text">A hands-on lab for filmmakers ready to do.</p>
      <Link to="/lab" className={`${goldButton} mt-auto self-start`}>Enter the Lab <Icon name="arrow" className="size-4" /></Link>
    </StudioCard>
  );
}
