/**
 * Add-to-calendar links for an event (milestone 8). Made in the browser: an .ics file any calendar app opens,
 * and a Google Calendar link. Events last two hours unless they say otherwise.
 */
import type { CommunityEvent } from '../types';

const HOURS = 2;
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escapeIcs = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

function span(event: Pick<CommunityEvent, 'startsAt'>) {
  const start = new Date(event.startsAt);
  return { start, end: new Date(start.getTime() + HOURS * 3_600_000) };
}

/** An iCalendar file (RFC 5545) for one event. */
export function icsFor(event: Pick<CommunityEvent, 'id' | 'title' | 'startsAt' | 'location' | 'summary'>, pageUrl?: string): string {
  const { start, end } = span(event);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Indie Film Collective//Events//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${event.id}@indiefilmcollective`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeIcs(event.title)}`, `LOCATION:${escapeIcs(event.location)}`,
    `DESCRIPTION:${escapeIcs(event.summary + (pageUrl ? `\n${pageUrl}` : ''))}`,
    ...(pageUrl ? [`URL:${pageUrl}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/** A data: link that downloads the .ics file. */
export function icsHref(event: Parameters<typeof icsFor>[0], pageUrl?: string): string {
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(event, pageUrl))}`;
}

export function googleCalendarUrl(event: Pick<CommunityEvent, 'title' | 'startsAt' | 'location' | 'summary'>): string {
  const { start, end } = span(event);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: event.title, dates: `${stamp(start)}/${stamp(end)}`, details: event.summary, location: event.location });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
