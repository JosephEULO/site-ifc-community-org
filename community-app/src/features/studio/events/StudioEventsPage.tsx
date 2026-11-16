/**
 * The Studio Events page (Joey's mockup 09, 2026-11-16): photo header; tabs All Events, Meetups, Workshops, Screenings,
 * Panels & Talks, Challenges and The Lab; search, location (Online is a place) and dates, grid or list; the Featured
 * Event banner (the team's pick); Upcoming Events; and on the right Create an Event, the calendar, My Events and Event
 * Categories. Staff see submitted events waiting for approval. Each event's page keeps RSVPs, sign-ups and admin.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useMemo, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { COMMUNITY_IS_DEMO } from '@/core/community';
import { EVENT_TAB_LIST, getEventDirectory, inTab, myEventHostMode, type EventDirEntry, type EventTabId } from '@/core/eventsDir';
import type { CommunityEvent } from '@/core/types';
import { Icon, MockBadge, Skeleton } from '@/design-system';
import { EventFormDialog } from '@/features/events/EventFormDialog';
import { PhotoHeader, StudioCard } from '../kit';
import { EventRow } from './EventRow';
import { dayKey, monthKey } from './eventFilters';
import { EventCard, EventCategories, FeaturedEventBanner, HostButton, MyEvents, PendingEvents, tabIcon } from './EventsParts';
import { MonthCalendar } from './MonthCalendar';

const PAGE = 6;
const CALENDAR_ID = 'events-calendar';
type DateFilter = '' | 'week' | 'month' | 'next-month';
const DATE_LABEL: Record<Exclude<DateFilter, ''>, string> = { week: 'Next 7 days', month: 'This month', 'next-month': 'Next month' };

/** Over once it ended (or started, for one-day events) more than 12 hours ago, as the RSVP buttons count it. */
const isOver = (e: CommunityEvent, now: number) => Date.parse(e.endsAt ?? e.startsAt) < now - 43_200_000;
const cityOf = (location: string) => location.split(',')[0]!.replace(/\(.*\)/, '').trim();
/** Online, or partly online ("Brooklyn, NY and online"), counts for the Online choice. */
const isOnline = (e: CommunityEvent) => Boolean(e.online) || /\bonline\b/i.test(e.location);

function matchesDates(e: CommunityEvent, f: DateFilter, now: Date): boolean {
  if (!f) return true;
  if (f === 'week') return Date.parse(e.startsAt) <= now.getTime() + 7 * 864e5;
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return monthKey(e.startsAt) === monthKey(f === 'month' ? now : next);
}

export function StudioEventsPage() {
  const { viewer, account } = useViewer();
  const ids = { search: useId(), location: useId(), dates: useId() };
  const { data: entries = [], isLoading } = useQuery({ queryKey: ['event-directory', account.id], queryFn: () => getEventDirectory(viewer) });
  const { data: mode = 'none' } = useQuery({ queryKey: ['event-host-mode', account.id], queryFn: () => myEventHostMode(viewer) });
  const [tab, setTab] = useState<EventTabId>('all');
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [dates, setDates] = useState<DateFilter>('');
  const [day, setDay] = useState<string | null>(null);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [shown, setShown] = useState(PAGE);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);

  const now = new Date();
  const choose = (t: EventTabId) => { setTab(t); setDay(null); setShown(PAGE); };
  const clear = () => { setQuery(''); setLocation(''); setDates(''); setDay(null); setShown(PAGE); };
  const cities = useMemo(() => [...new Set(entries.filter((x) => !x.event.online).map((x) => cityOf(x.event.location)).filter((c) => c && !/^online$/i.test(c)))].sort((a, b) => a.localeCompare(b)), [entries]);
  const featuredIds = entries.filter((x) => x.featuredRank != null).sort((a, b) => a.featuredRank! - b.featuredRank!).map((x) => x.event.id);

  const tabbed = entries.filter((x) => inTab(x, tab));
  const q = query.trim().toLowerCase();
  const found = tabbed.filter((x) => {
    const e = x.event;
    if (q && !`${e.title} ${e.summary} ${e.location}`.toLowerCase().includes(q)) return false;
    if (location === 'online' && !isOnline(e)) return false;
    if (location && location !== 'online' && cityOf(e.location) !== location) return false;
    return matchesDates(e, dates, now);
  });
  const filtered = Boolean(q || location || dates || day);
  const past = found.filter((x) => isOver(x.event, now.getTime())).reverse();

  // The Featured banner: the team's first pick still to come, otherwise the next event that's going ahead.
  const live = (x: EventDirEntry) => !isOver(x.event, now.getTime()) && x.event.status !== 'cancelled' && (x.event.approval ?? 'approved') === 'approved';
  const featured = tab === 'all' && !filtered
    ? (featuredIds.map((id) => entries.find((x) => x.event.id === id)).find((x): x is EventDirEntry => Boolean(x && live(x))) ?? entries.find(live))
    : undefined;
  const list = (day ? found.filter((x) => dayKey(x.event.startsAt) === day) : found.filter((x) => !isOver(x.event, now.getTime()))).filter((x) => x !== featured);
  const tabLabel = EVENT_TAB_LIST.find((t) => t.id === tab)!.label;
  const heading = day
    ? `Events on ${new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`
    : tab === 'all' ? 'Upcoming Events' : tabLabel;

  return (
    <div className="studio-events flex flex-col gap-5">
      <PhotoHeader
        photoId="events-header-v2" photoLabel="Events page header" eyebrow="EVENTS" title="Events"
        actions={COMMUNITY_IS_DEMO ? <MockBadge>Preview: RSVPs stay in this browser</MockBadge> : undefined}
      >
        Screenings, meetups, workshops, challenges, and community events for independent filmmakers.
      </PhotoHeader>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div role="group" aria-label="Event types" className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 sm:flex-wrap sm:overflow-visible">
            {EVENT_TAB_LIST.map((t) => {
              const on = t.id === tab;
              return (
                <button key={t.id} type="button" aria-pressed={on} onClick={() => choose(t.id)}
                  className={clsx('inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-[15px] transition',
                    on ? 'bg-gradient-to-b from-[#e8b94f] to-[#c9952f] font-semibold text-ink' : 'text-text hover:bg-surface-2')}>
                  <Icon name={tabIcon(t.id)} className="size-5 [stroke-width:1.45]" />{t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor={ids.search} className="relative flex-1">
              <span className="sr-only">Search events</span>
              <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
              <input id={ids.search} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder="Search events by title, location, or keyword…"
                className="w-full rounded-full border border-line bg-surface py-2.5 pl-11 pr-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={ids.location} className="sr-only">Location</label>
              <select id={ids.location} value={location} onChange={(e) => { setLocation(e.target.value); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                <option value="">All Locations</option>
                <option value="online">Online</option>
                {cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <label htmlFor={ids.dates} className="sr-only">Dates</label>
              <select id={ids.dates} value={dates} onChange={(e) => { setDates(e.target.value as DateFilter); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                <option value="">All Dates</option>
                {(Object.keys(DATE_LABEL) as Exclude<DateFilter, ''>[]).map((d) => <option key={d} value={d}>{DATE_LABEL[d]}</option>)}
              </select>
              <div role="group" aria-label="Layout" className="flex rounded-lg border border-line bg-surface p-0.5">
                {(['grid', 'list'] as const).map((l) => (
                  <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? 'Grid view' : 'List view'} onClick={() => setLayout(l)}
                    className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                    <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isLoading ? <Skeleton className="h-48" /> : featured && <FeaturedEventBanner entry={featured} />}

          <section aria-labelledby="upcoming-events-title" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="upcoming-events-title" className="font-display text-[1.6rem] leading-tight">{heading}</h2>
              {list.length > shown && (
                <button type="button" onClick={() => setShown(list.length)} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-tungsten hover:underline">View All Events <Icon name="arrow" className="size-4" /></button>
              )}
            </div>
            {filtered && (
              <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-text/85">
                {list.length === 1 ? '1 event matches.' : `${list.length} events match.`}
                <button type="button" onClick={clear} className="font-medium text-tungsten hover:underline">Clear filters</button>
              </p>
            )}
            {isLoading && <Skeleton className="h-64" />}
            {!isLoading && list.length === 0 && (
              <StudioCard className="p-5 text-sm text-text/85">
                {entries.length === 0 ? 'No events are scheduled yet. New meetups, workshops and screenings will show up here.' : 'No events match. Try another tab, place or date.'}
              </StudioCard>
            )}
            {list.length > 0 && (layout === 'grid' ? (
              <ul aria-label={heading} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.slice(0, shown).map((x) => <EventCard key={x.event.id} entry={x} featuredIds={featuredIds} onEdit={() => setEditing(x.event)} />)}
              </ul>
            ) : (
              <StudioCard className="px-4">
                <ul aria-label={heading}>{list.slice(0, shown).map((x) => <EventRow key={x.event.id} event={x.event} onEdit={() => setEditing(x.event)} />)}</ul>
              </StudioCard>
            ))}
            {list.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="self-center rounded-lg border border-line px-5 py-2 text-sm hover:border-tungsten/60">Show more</button>
            )}
            {!day && past.length > 0 && (
              <details className="rounded-xl border border-line bg-surface px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium text-tungsten">Past events ({past.length})</summary>
                <ul aria-label="Past events" className="mt-2">{past.map((x) => <EventRow key={x.event.id} event={x.event} onEdit={() => setEditing(x.event)} past />)}</ul>
              </details>
            )}
          </section>
        </div>

        <aside aria-label="Create, calendar and your events" className="flex flex-col gap-5">
          <HostButton mode={mode} onCreate={() => setCreating(true)} />
          <PendingEvents entries={entries} />
          <MonthCalendar id={CALENDAR_ID} events={tabbed.map((x) => x.event)} selected={day} onSelect={(d) => { setDay(d); setShown(PAGE); }} />
          <MyEvents entries={entries} />
          <EventCategories onChoose={choose} />
        </aside>
      </div>

      {creating && <EventFormDialog submit={mode === 'submit'} onClose={() => setCreating(false)} />}
      {editing && <EventFormDialog event={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
