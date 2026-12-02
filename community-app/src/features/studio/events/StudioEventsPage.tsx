/**
 * The Studio Events page (Joey's mockup 09, 2026-11-16): photo header; tabs All Events, Meetups, Workshops, Screenings,
 * Panels & Talks, Challenges and The Lab; search, location (Online is a place) and dates, grid or list; the Featured
 * Event banner (the team's pick); Upcoming Events; and on the right Create an Event, the calendar, My Events and Event
 * Categories. Staff see submitted events waiting for approval. Each event's page keeps RSVPs, sign-ups and admin.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useMemo, useState } from 'react';
import { isModuleOn } from '@/core/api';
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
import { eventTabText } from '../terms';
import { fmtDate, useT } from '@/core/i18n';
import { ChapterEventSelect, useChapterEventFilter } from '@/features/chapters/ChapterEventFilter';

const PAGE = 6;
const CALENDAR_ID = 'events-calendar';
type DateFilter = '' | 'week' | 'month' | 'next-month';
const DATE_FILTERS: Exclude<DateFilter, ''>[] = ['week', 'month', 'next-month'];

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
  const oneLine = isModuleOn('events_one_line_filters');
  const { viewer, account } = useViewer();
  const { t } = useT('studioEvents');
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
  // Chapters (Joey, Nov 18): a chapter's events are the events in its Space.
  const chapter = useChapterEventFilter();

  const now = new Date();
  const choose = (id: EventTabId) => { setTab(id); setDay(null); setShown(PAGE); };
  const clear = () => { setQuery(''); setLocation(''); setDates(''); setDay(null); chapter.setSlug(''); setShown(PAGE); };
  const cities = useMemo(() => [...new Set(entries.filter((x) => !x.event.online).map((x) => cityOf(x.event.location)).filter((c) => c && !/^online$/i.test(c)))].sort((a, b) => a.localeCompare(b)), [entries]);
  const featuredIds = entries.filter((x) => x.featuredRank != null).sort((a, b) => a.featuredRank! - b.featuredRank!).map((x) => x.event.id);

  const tabbed = entries.filter((x) => inTab(x, tab));
  const q = query.trim().toLowerCase();
  const found = tabbed.filter((x) => {
    const e = x.event;
    if (q && !`${e.title} ${e.summary} ${e.location}`.toLowerCase().includes(q)) return false;
    if (location === 'online' && !isOnline(e)) return false;
    if (location && location !== 'online' && cityOf(e.location) !== location) return false;
    if (chapter.spaceId && e.spaceId !== chapter.spaceId) return false;
    return matchesDates(e, dates, now);
  });
  const filtered = Boolean(q || location || dates || day || chapter.spaceId);
  const past = found.filter((x) => isOver(x.event, now.getTime())).reverse();

  // The Featured banner: the team's first pick still to come, otherwise the next event that's going ahead.
  const live = (x: EventDirEntry) => !isOver(x.event, now.getTime()) && x.event.status !== 'cancelled' && (x.event.approval ?? 'approved') === 'approved';
  const featured = tab === 'all' && !filtered
    ? (featuredIds.map((id) => entries.find((x) => x.event.id === id)).find((x): x is EventDirEntry => Boolean(x && live(x))) ?? entries.find(live))
    : undefined;
  const list = (day ? found.filter((x) => dayKey(x.event.startsAt) === day) : found.filter((x) => !isOver(x.event, now.getTime()))).filter((x) => x !== featured);
  const tabLabel = eventTabText(tab);
  const heading = day
    ? t('Page.eventsOn', { date: fmtDate(`${day}T12:00:00`, { weekday: 'long', month: 'long', day: 'numeric' }) })
    : tab === 'all' ? t('Page.upcoming') : tabLabel;

  return (
    <div className="studio-events flex flex-col gap-5">
      <PhotoHeader
        photoId="events-header-v2" photoLabel={t('Page.photoLabel')} eyebrow={t('Page.eyebrow')} title={t('Page.title')}
        actions={COMMUNITY_IS_DEMO ? <MockBadge>{t('Page.preview')}</MockBadge> : undefined}
      >
        {t('Page.intro')}
      </PhotoHeader>

      {/* One line (Joey, 2026-11-26): the row spans the page above the calendar column so every type fits on desktop
          (icons drop between lg and xl, where the sidebar leaves the least room); on phones it swipes sideways. */}
      {oneLine && (
        <div role="group" aria-label={t('Page.types')} className="event-type-row flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {EVENT_TAB_LIST.map((x) => {
            const on = x.id === tab;
            return (
              <button key={x.id} type="button" aria-pressed={on} onClick={(ev) => { choose(x.id); ev.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }}
                className={clsx('inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition lg:flex-auto lg:px-2 xl:py-2.5 xl:text-[15px]',
                  on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}>
                <Icon name={tabIcon(x.id)} className="size-4 shrink-0 [stroke-width:1.6] lg:max-xl:hidden" /><span>{eventTabText(x.id)}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {/* Classic row beside the calendar while events_one_line_filters is off. */}
          {!oneLine && (
            <div role="group" aria-label={t('Page.types')} className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5">
              {EVENT_TAB_LIST.map((x) => {
                const on = x.id === tab;
                return (
                  <button key={x.id} type="button" aria-pressed={on} onClick={() => choose(x.id)}
                    className={clsx('inline-flex min-w-0 items-center gap-2 text-start rounded-lg px-4 py-2.5 text-[15px] transition',
                      on ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2')}>
                    <Icon name={tabIcon(x.id)} className="size-5 shrink-0 [stroke-width:1.45]" /><span className="min-w-0 break-words">{eventTabText(x.id)}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor={ids.search} className="relative flex-1">
              <span className="sr-only">{t('Page.search')}</span>
              <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
              <input id={ids.search} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder={t('Page.searchPlaceholder')}
                className="w-full rounded-full border border-line bg-surface py-2.5 ps-11 pe-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={ids.location} className="sr-only">{t('Page.location')}</label>
              <select id={ids.location} value={location} onChange={(e) => { setLocation(e.target.value); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                <option value="">{t('Page.allLocations')}</option>
                <option value="online">{t('Page.online')}</option>
                {cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <label htmlFor={ids.dates} className="sr-only">{t('Page.dates.label')}</label>
              <select id={ids.dates} value={dates} onChange={(e) => { setDates(e.target.value as DateFilter); setShown(PAGE); }} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
                <option value="">{t('Page.allDates')}</option>
                {DATE_FILTERS.map((d) => <option key={d} value={d}>{t(`Page.dates.${d}`)}</option>)}
              </select>
              <ChapterEventSelect filter={chapter} onChange={() => setShown(PAGE)} />
              <div role="group" aria-label={t('Page.layout')} className="flex rounded-lg border border-line bg-surface p-0.5">
                {(['grid', 'list'] as const).map((l) => (
                  <button key={l} type="button" aria-pressed={layout === l} aria-label={l === 'grid' ? t('Page.grid') : t('Page.list')} onClick={() => setLayout(l)}
                    className={clsx('grid size-8 place-items-center rounded-md', layout === l ? 'bg-tungsten text-ink' : 'text-text hover:bg-surface-2')}>
                    <Icon name={l === 'grid' ? 'spaces' : 'list'} className="size-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isLoading ? <Skeleton className="h-48" /> : featured && <FeaturedEventBanner entry={featured} />}

          <section aria-labelledby="upcoming-events-title" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="upcoming-events-title" className="font-display text-[1.6rem] leading-tight">{heading}</h2>
              {list.length > shown && (
                <button type="button" onClick={() => setShown(list.length)} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-tungsten hover:underline">{t('Page.viewAll')} <Icon name="arrow" className="size-4" /></button>
              )}
            </div>
            {filtered && (
              <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-text/85">
                {t('Page.matches', { count: list.length })}
                <button type="button" onClick={clear} className="font-medium text-tungsten hover:underline">{t('Page.clear')}</button>
              </p>
            )}
            {isLoading && <Skeleton className="h-64" />}
            {!isLoading && list.length === 0 && (
              <StudioCard className="p-5 text-sm text-text/85">
                {entries.length === 0 ? t('Page.noneScheduled') : t('Page.noMatch')}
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
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="self-center rounded-lg border border-line px-5 py-2 text-sm hover:border-tungsten/60">{t('Page.showMore')}</button>
            )}
            {!day && past.length > 0 && (
              <details className="rounded-xl border border-line bg-surface px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium text-tungsten">{t('Page.past', { count: past.length })}</summary>
                <ul aria-label={t('Page.pastLabel')} className="mt-2">{past.map((x) => <EventRow key={x.event.id} event={x.event} onEdit={() => setEditing(x.event)} past />)}</ul>
              </details>
            )}
          </section>
        </div>

        <aside aria-label={t('Page.aside')} className="flex flex-col gap-5">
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
