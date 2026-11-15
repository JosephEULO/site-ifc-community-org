/**
 * The Studio Events page's filters: the kind tabs, the calendar day and the "Find Events" box. Plain functions, so the
 * page and its tests agree on what each filter means.
 */
import { LAB_SPACE_ID } from '@/core/api/seed';
import type { CommunityEvent } from '@/core/types';

export type EventTab = 'all' | 'workshops' | 'screenings' | 'meetups' | 'rough-cuts' | 'lab';

/**
 * Joey's tabs mapped to the event kinds the app really has (Workshop, Screening, Meetup, Rough Cuts) and to the Lab's
 * own events. "Panels" and "Community" have no kind behind them, so they aren't offered.
 */
export const EVENT_TABS: readonly { id: EventTab; label: string; matches: (e: CommunityEvent) => boolean }[] = [
  { id: 'all', label: 'All Events', matches: () => true },
  { id: 'workshops', label: 'Workshops', matches: (e) => e.kind === 'Workshop' },
  { id: 'screenings', label: 'Screenings', matches: (e) => e.kind === 'Screening' },
  { id: 'meetups', label: 'Meetups', matches: (e) => e.kind === 'Meetup' },
  { id: 'rough-cuts', label: 'Rough Cuts', matches: (e) => e.kind === 'Rough Cuts' },
  { id: 'lab', label: 'Lab Series', matches: (e) => e.spaceId === LAB_SPACE_ID },
];

/** Only the tabs that have at least one event behind them (All is always there). */
export function tabsFor(events: CommunityEvent[]) {
  return EVENT_TABS.filter((t) => t.id === 'all' || events.some(t.matches));
}

export function matchesTab(e: CommunityEvent, tab: EventTab): boolean {
  return (EVENT_TABS.find((t) => t.id === tab) ?? EVENT_TABS[0]!).matches(e);
}

/** The local calendar day of a date, as YYYY-MM-DD. */
export function dayKey(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** The local month of a date, as YYYY-MM. */
export const monthKey = (d: Date | string) => dayKey(d).slice(0, 7);

/** Past once it started more than 12 hours ago (the same rule the RSVP buttons use). */
export function isPast(e: CommunityEvent, now = Date.now()): boolean {
  return Date.parse(e.startsAt) < now - 43_200_000;
}

/** Upcoming events that are going ahead, soonest first: the featured carousel and the Lounge's lists use these. */
export function nextEvents(events: CommunityEvent[], now = Date.now()): CommunityEvent[] {
  return events.filter((e) => !isPast(e, now) && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export interface FindFilters {
  /** An event's location exactly as written, or '' for all. */
  location: string;
  /** A month as YYYY-MM, or '' for all dates. */
  month: string;
  /** An event kind, or '' for all. */
  kind: string;
}

export const NO_FILTERS: FindFilters = { location: '', month: '', kind: '' };

/** The choices in the Find Events selects, built from the events themselves. */
export function findOptions(events: CommunityEvent[]) {
  const uniq = (xs: string[]) => [...new Set(xs)];
  const months = uniq([...events].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((e) => monthKey(e.startsAt)));
  return {
    locations: uniq(events.map((e) => e.location.trim()).filter(Boolean)).sort((a, b) => a.localeCompare(b)),
    months: months.map((m) => ({ value: m, label: new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) })),
    kinds: uniq(events.map((e) => e.kind)),
  };
}

export function matchesFind(e: CommunityEvent, f: FindFilters): boolean {
  return (!f.location || e.location.trim() === f.location)
    && (!f.month || monthKey(e.startsAt) === f.month)
    && (!f.kind || e.kind === f.kind);
}
