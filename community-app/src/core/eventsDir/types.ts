/**
 * The Events page (Joey's mockup 09, 2026-11-16): each event with what the page needs beyond the event itself (its
 * Featured pick, counts, the viewer's own RSVP, and whether it's a Lab event they can't open), plus who may host.
 */
import type { RsvpStatus } from '../community/types';
import type { CommunityEvent, EventKind } from '../types';

/** direct: the team; space: a Space moderator (publishes in their Spaces); submit: Filmmaker members; none: everyone else. */
export type HostMode = 'direct' | 'space' | 'submit' | 'none';
export const FEATURED_EVENT_LIMIT = 5;

export interface EventDirEntry {
  event: CommunityEvent;
  featuredRank: number | null;
  going: number;
  interested: number;
  myRsvp: RsvpStatus | null;
  /** In the Indie Film Lab's Space. */
  lab: boolean;
  /** A Lab event the viewer can't open (outside the Lab): the page shows a lock. */
  locked: boolean;
}

/** The tabs Joey confirmed (2026-11-16), in his order. Rough Cuts nights are screenings. The Lab is its own tab. */
export type EventTabId = 'all' | 'meetups' | 'workshops' | 'screenings' | 'panels' | 'challenges' | 'lab';
export const EVENT_TAB_LIST: { id: EventTabId; label: string; kinds?: EventKind[] }[] = [
  { id: 'all', label: 'All Events' },
  { id: 'meetups', label: 'Meetups', kinds: ['Meetup'] },
  { id: 'workshops', label: 'Workshops', kinds: ['Workshop'] },
  { id: 'screenings', label: 'Screenings', kinds: ['Screening', 'Rough Cuts'] },
  { id: 'panels', label: 'Panels & Talks', kinds: ['Panel'] },
  { id: 'challenges', label: 'Challenges', kinds: ['Challenge'] },
  { id: 'lab', label: 'The Lab' },
];

export function inTab(e: EventDirEntry, tab: EventTabId): boolean {
  if (tab === 'all') return true;
  if (tab === 'lab') return e.lab;
  return Boolean(EVENT_TAB_LIST.find((t) => t.id === tab)?.kinds?.includes(e.event.kind));
}

/** The pill on each card: Joey's words for each kind. */
export const KIND_PILL: Record<EventKind, string> = {
  Meetup: 'Meetup', Workshop: 'Workshop', Screening: 'Screening', 'Rough Cuts': 'Rough Cuts', Panel: 'Panel', Challenge: 'Challenge',
};
