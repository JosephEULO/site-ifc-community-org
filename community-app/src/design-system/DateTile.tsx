/**
 * The event date tile (Joey, 2026-11-15: "use this style and lay out for event icons"): a calendar-app tile, a
 * rounded red square with the short month in white capitals over a big bold day. Shown in the member's own time zone.
 * The red is the one place to change it (for example to the Collective's gold). It is also an event's avatar
 * (Joey, 2026-11-15: "Make the event Avatar the date of the event").
 * With the event_cards switch on, the year sits in a slim darker strip along the bottom (Joey, 2026-11-28: "Add the Year
 * to the red Date Box", then picked layout C). The strip and its type have a floor so the year never gets too small to
 * read or cut off, even on the smallest tile.
 */
import clsx from 'clsx';
import { LiveBadge, useLiveAvatar, type LiveBadgeSize } from './LiveBadge';
import { currentLanguage, fmtDate, useT } from '@/core/i18n';
import { isModuleOn } from '@/core/api';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Dark enough that the white month passes contrast (5:1). */
export const DATE_TILE_RED = '#d21f1f';
/** The year strip: a deeper shade of the same red (white on it passes 8:1). */
export const DATE_TILE_STRIP = '#9e1414';

const SIZES = {
  sm: { box: 'size-10 rounded-[10px]', month: 'text-[9px]', day: 'text-lg' },
  md: { box: 'size-12 rounded-[12px]', month: 'text-[10px]', day: 'text-[22px]' },
  lg: { box: 'size-16 rounded-[15px]', month: 'text-xs', day: 'text-3xl' },
  /** The event's own picture spot, the size of a large member avatar (Joey, 2026-11-15: the event's avatar is its date). */
  xl: { box: 'size-20 rounded-[22%]', month: 'text-sm', day: 'text-4xl' },
} as const;
/** With the year: the month and day shrink a little so the strip fits. The strip is never under 12px tall and its year
 *  never under 9px (Joey's pick C; the coordinator: "never cut the year off"). */
const YEAR_SIZES = {
  sm: { month: 'text-[9px]', day: 'text-base', strip: 'h-3 min-h-3 text-[9px]' },
  md: { month: 'text-[9px]', day: 'text-xl', strip: 'h-[13px] min-h-3 text-[10px]' },
  lg: { month: 'text-[11px]', day: 'text-[26px]', strip: 'h-4 min-h-3 text-[11px]' },
  xl: { month: 'text-[13px]', day: 'text-[32px]', strip: 'h-5 min-h-3 text-[13px]' },
} as const;
const BADGE: Record<keyof typeof SIZES, LiveBadgeSize> = { sm: 'xs', md: 'xs', lg: 'sm', xl: 'md' };

/** Pass the event's id and the tile shows LIVE while one of the event's sessions is live (and a click opens it). */
export function DateTile({ iso, size = 'md', className, eventId }: { iso: string; size?: keyof typeof SIZES; className?: string; eventId?: string }) {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  const s = SIZES[size];
  const live = useLiveAvatar(eventId ? { type: 'event', id: eventId } : null, size === 'xl');
  const { t } = useT('ui');
  const withYear = isModuleOn('event_cards');
  const label = fmtDate(d, withYear ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric' });
  // English keeps its three-letter capitals; other languages use their own short month ("NOV." becomes "NOV").
  const month = currentLanguage() === 'en' ? MONTHS[d.getMonth()] : fmtDate(d, { month: 'short' }).replace(/\.$/, '').toLocaleUpperCase();
  const y = YEAR_SIZES[size];
  return (
    <span
      role="img"
      aria-label={live.live ? (live.title ? t('DateTile.liveTitle', { date: label, title: live.title }) : t('DateTile.live', { date: label })) : label}
      {...live.frame}
      style={{ backgroundColor: DATE_TILE_RED }}
      className={clsx('event-date-tile relative flex shrink-0 flex-col items-center text-center leading-none text-white shadow-sm',
        !withYear && 'justify-center gap-0.5', s.box, className, live.frame.className)}
    >
      {withYear ? (
        <>
          <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-px">
            <span className={clsx('font-semibold tracking-wide', y.month)}>{month}</span>
            <span className={clsx('font-bold tabular-nums', y.day)}>{d.getDate()}</span>
          </span>
          <span data-testid="date-tile-year" style={{ backgroundColor: DATE_TILE_STRIP }}
            className={clsx('flex w-full shrink-0 items-center justify-center rounded-b-[inherit] font-semibold tabular-nums tracking-wide', y.strip)}>{d.getFullYear()}</span>
        </>
      ) : (
        <>
          <span className={clsx('font-semibold tracking-wide', s.month)}>{month}</span>
          <span className={clsx('font-bold tabular-nums', s.day)}>{d.getDate()}</span>
        </>
      )}
      {live.live && <LiveBadge size={BADGE[size]} />}
    </span>
  );
}
