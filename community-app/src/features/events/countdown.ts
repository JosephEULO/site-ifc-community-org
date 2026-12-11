/**
 * The countdown chip on the cinematic event page (cinematic_event_page, Joey 2026-11-28): "in 10 days", "Tomorrow",
 * "Today" / "Tonight", "Happening now", counted in calendar days in the reader's own time zone. Nothing once it's over.
 */
export type Countdown =
  | { kind: 'days'; days: number }
  | { kind: 'tomorrow' }
  | { kind: 'today'; evening: boolean }
  | { kind: 'now' };

/** How long a one-day event counts as "happening now" when it has no end time. */
const DEFAULT_LENGTH_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function localDay(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

export function countdown(startsAt: string, endsAt: string | undefined, now: Date = new Date()): Countdown | null {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const endMs = endsAt && !Number.isNaN(Date.parse(endsAt)) ? Date.parse(endsAt) : start.getTime() + DEFAULT_LENGTH_MS;
  const t = now.getTime();
  if (t >= start.getTime()) return t < endMs ? { kind: 'now' } : null;
  const days = localDay(start) - localDay(now);
  if (days <= 0) return { kind: 'today', evening: start.getHours() >= 17 };
  if (days === 1) return { kind: 'tomorrow' };
  return { kind: 'days', days };
}
