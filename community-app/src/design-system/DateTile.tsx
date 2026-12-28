/**
 * The event date tile (Joey, 2026-11-15: "use this style and lay out for event icons"): a calendar-app tile, a
 * rounded red square with the short month in white capitals over a big bold day. Shown in the member's own time zone.
 * The red is the one place to change it (for example to the Collective's gold). It is also an event's avatar
 * (Joey, 2026-11-15: "Make the event Avatar the date of the event").
 * With the event_cards switch on, the tile also shows the year (Joey, 2026-11-28: "Add the Year to the red Date Box").
 * It is one calendar-page shape (Joey, 2026-11-28: "The red date icons look off can you fix them?"): the month in a slim
 * darker band across the top, the bold day centred under it, and the year small under the day on the same red, so
 * nothing reads as a second box. Every size is a square, and no text on it is ever under 9px.
 */
import clsx from 'clsx';
import { LiveBadge, useLiveAvatar, type LiveBadgeSize } from './LiveBadge';
import { currentLanguage, fmtDate, useT } from '@/core/i18n';
import { isModuleOn } from '@/core/api';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Dark enough that the white month passes contrast (5:1). */
export const DATE_TILE_RED = '#d21f1f';
/** The month band across the top: a deeper shade of the same red (white on it passes 8:1). */
export const DATE_TILE_BAND = '#9e1414';

const SIZES = {
  sm: { box: 'size-10 rounded-[10px]', month: 'text-[9px]', day: 'text-lg' },
  md: { box: 'size-12 rounded-[12px]', month: 'text-[10px]', day: 'text-[22px]' },
  lg: { box: 'size-16 rounded-[15px]', month: 'text-xs', day: 'text-3xl' },
  /** The event's own picture spot, the size of a large member avatar (Joey, 2026-11-15: the event's avatar is its date).
   *  The corner is in pixels, like the other sizes, so the month band's top corners (which inherit it) match the tile's:
   *  a percentage made the band's corners squashed and flatter than the bottom ones (Joey, 2026-12-03: "This is suppose
   *  to be a Square with rounded corder"). */
  xl: { box: 'size-20 rounded-[18px]', month: 'text-sm', day: 'text-4xl' },
} as const;
/** With the year: the band height, the month in it, the day and the year under it, and the gap between day and year.
 *  The day and year use a line height of 0.75, which in Inter is the height of the digits themselves, so the space the
 *  eye sees above the day, between day and year, and under the year is the space set here and comes out even (Joey,
 *  2026-12-03: "this date icon looks off": the year sat 5px from the bottom edge with 8px above the day). No text is
 *  under 9px, and the year is white at 90%, which still passes 4.5:1 on the red. */
const YEAR_SIZES = {
  sm: { band: 'h-3 text-[9px]', day: 'text-base', year: 'text-[9px]', gap: 'gap-[2px]' },
  md: { band: 'h-[14px] text-[10px]', day: 'text-xl', year: 'text-[9px]', gap: 'gap-[3px]' },
  lg: { band: 'h-[18px] text-xs', day: 'text-[28px]', year: 'text-[11px]', gap: 'gap-1' },
  xl: { band: 'h-[22px] text-sm', day: 'text-[36px]', year: 'text-[13px]', gap: 'gap-[5px]' },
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
          <span data-testid="date-tile-month" style={{ backgroundColor: DATE_TILE_BAND }}
            className={clsx('flex w-full shrink-0 items-center justify-center rounded-t-[inherit] font-semibold leading-none tracking-wider', y.band)}>{month}</span>
          <span className={clsx('flex min-h-0 w-full flex-1 flex-col items-center justify-center', y.gap)}>
            <span className={clsx('font-bold tabular-nums leading-[0.75]', y.day)}>{d.getDate()}</span>
            <span data-testid="date-tile-year" className={clsx('font-medium tabular-nums leading-[0.75] tracking-wide text-white/90', y.year)}>{d.getFullYear()}</span>
          </span>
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
