/** Shared pieces of Rough Cuts Events: the status line and date helpers for the forms. Feedback itself is the existing
 * Rough Cuts feedback (Insight) on each film's own page; events show none of their own. */
import { Pill } from '@/design-system';
import { fmtDate, fmtDateTime, useT } from '@/core/i18n';
import type { EntryStatus, RoughCutEvent } from '@/core/roughCutEvents';
import type { MockStill } from '@/core/types';

/** "2026-12-12T19:00" for a datetime-local box, in the member's own time zone. */
export function localDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** "2026-12-12" for a date box, in the member's own time zone, `plusDays` later. */
export function localDay(iso: string | null, plusDays = 0): string {
  if (!iso) return '';
  return localDateTime(new Date(new Date(iso).getTime() + plusDays * 86_400_000).toISOString()).slice(0, 10);
}
/** A datetime-local or date box's value as ISO, or null when empty. A date alone means the end of that day. */
export function boxToIso(value: string, endOfDay = false): string | null {
  if (!value) return null;
  const d = new Date(value.length === 10 ? `${value}T${endOfDay ? '23:59:00' : '00:00:00'}` : value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function EventStatusPill({ event: e }: { event: RoughCutEvent }) {
  const { t } = useT('insight');
  if (e.status === 'draft') return <Pill>{t('RoughCutEvents.draft')}</Pill>;
  if (e.status === 'archived') return <Pill>{t('RoughCutEvents.archived')}</Pill>;
  if (e.accepting) {
    return <Pill tone="tungsten">{e.submissionsCloseAt ? t('RoughCutEvents.openUntil', { date: fmtDate(e.submissionsCloseAt, { month: 'short', day: 'numeric' }) }) : t('RoughCutEvents.open')}</Pill>;
  }
  return <Pill>{t('RoughCutEvents.closed')}</Pill>;
}

export function EntryStatusPill({ status }: { status: EntryStatus }) {
  const { t } = useT('insight');
  return <Pill tone={status === 'approved' ? 'tungsten' : 'neutral'}>{t(`RoughCutEvents.entry.${status}`)}</Pill>;
}

export function whenText(iso: string) {
  return fmtDateTime(iso, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}


/** The event's cover picture as a frame, or the Rough Cuts gradient when it has none yet. */
export function eventCoverStill(e: Pick<RoughCutEvent, 'cover' | 'title'>): MockStill {
  const c = e.cover;
  return { from: '#3a2a16', to: '#0b0b0d', alt: e.title, src: c?.src, focusX: c?.focusX, focusY: c?.focusY, zoom: c?.zoom };
}
