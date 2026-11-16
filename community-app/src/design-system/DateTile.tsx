/**
 * The event date tile (Joey, 2026-11-15: "use this style and lay out for event icons"): a calendar-app tile, a
 * rounded red square with the short month in white capitals over a big bold day. Shown in the member's own time zone.
 * The red is the one place to change it (for example to the Collective's gold). It is also an event's avatar
 * (Joey, 2026-11-15: "Make the event Avatar the date of the event").
 */
import clsx from 'clsx';
import { LiveBadge, useLiveAvatar, type LiveBadgeSize } from './LiveBadge';
import { currentLanguage, fmtDate, useT } from '@/core/i18n';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Dark enough that the white month passes contrast (5:1). */
export const DATE_TILE_RED = '#d21f1f';

const SIZES = {
  sm: { box: 'size-10 rounded-[10px]', month: 'text-[9px]', day: 'text-lg' },
  md: { box: 'size-12 rounded-[12px]', month: 'text-[10px]', day: 'text-[22px]' },
  lg: { box: 'size-16 rounded-[15px]', month: 'text-xs', day: 'text-3xl' },
  /** The event's own picture spot, the size of a large member avatar (Joey, 2026-11-15: the event's avatar is its date). */
  xl: { box: 'size-20 rounded-[22%]', month: 'text-sm', day: 'text-4xl' },
} as const;
const BADGE: Record<keyof typeof SIZES, LiveBadgeSize> = { sm: 'xs', md: 'xs', lg: 'sm', xl: 'md' };

/** Pass the event's id and the tile shows LIVE while one of the event's sessions is live (and a click opens it). */
export function DateTile({ iso, size = 'md', className, eventId }: { iso: string; size?: keyof typeof SIZES; className?: string; eventId?: string }) {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  const s = SIZES[size];
  const live = useLiveAvatar(eventId ? { type: 'event', id: eventId } : null, size === 'xl');
  const { t } = useT('ui');
  const label = fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' });
  // English keeps its three-letter capitals; other languages use their own short month ("NOV." becomes "NOV").
  const month = currentLanguage() === 'en' ? MONTHS[d.getMonth()] : fmtDate(d, { month: 'short' }).replace(/\.$/, '').toLocaleUpperCase();
  return (
    <span
      role="img"
      aria-label={live.live ? (live.title ? t('DateTile.liveTitle', { date: label, title: live.title }) : t('DateTile.live', { date: label })) : label}
      {...live.frame}
      style={{ backgroundColor: DATE_TILE_RED }}
      className={clsx('event-date-tile relative flex shrink-0 flex-col items-center justify-center gap-0.5 text-center leading-none text-white shadow-sm', s.box, className, live.frame.className)}
    >
      <span className={clsx('font-semibold tracking-wide', s.month)}>{month}</span>
      <span className={clsx('font-bold tabular-nums', s.day)}>{d.getDate()}</span>
      {live.live && <LiveBadge size={BADGE[size]} />}
    </span>
  );
}
