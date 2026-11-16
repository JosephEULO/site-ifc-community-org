/**
 * Small date helpers shared by the Events page, the calendar, the RSVP buttons and the Lounge.
 */
import type { CommunityEvent } from '@/core/types';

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
