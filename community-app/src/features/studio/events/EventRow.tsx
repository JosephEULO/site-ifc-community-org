/**
 * One row of the Studio "Upcoming Events" list (Joey's Events mockup): the event photo with its red date tile over the
 * photo's left side (Joey, Nov 16: "Date Tiles should be positioned over the Image on the left side. Like an Avatar
 * photo."), title, summary, place, time, type pill, Register, and for staff a "…" menu with the classic page's edit
 * and admin tools.
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { Link } from 'react-router';
import { getSpaceById } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canEditEventPictures, canManageEvent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import clsx from 'clsx';
import { DateTile, Icon, DropdownRoot } from '@/design-system';
import { Pill, PhotoImg, photoOr, toneFor, useStudioPhoto, whenLabel } from '../kit';
import { poolPhoto, type StudioPhotoId } from '../photos';
import { LineIcon } from './icons';
import { RegisterButton } from './RegisterButton';
import { kindText } from '../terms';
import { useT } from '@/core/i18n';

/** The event date tile (Joey, 2026-11-15), a little larger in the Events list. */
export function RedDateChip({ iso, className, eventId }: { iso: string; className?: string; eventId?: string }) {
  return <DateTile iso={iso} size="lg" className={className} eventId={eventId} />;
}

/** An event's own banner (or picture) when it has one, otherwise a Studio pool photo. */
export function useEventPhoto(e: CommunityEvent, fallback?: StudioPhotoId) {
  const pool = useStudioPhoto(fallback ?? poolPhoto('event', e.id));
  return photoOr(e.banner?.src ? e.banner : e.image, pool);
}

/**
 * The event photo with the red date tile over its left side, like an avatar over a banner (Joey, Nov 16). "edge" (the
 * Events list) centres the tile on the photo's left edge, half over the photo; "corner" (the Grid cards) sets it on
 * the lower-left corner, half over the photo and half over the card below. The photo is the event's banner or
 * picture, or a Studio photo when it has neither. A click opens the event; a live event's tile opens the session.
 */
export function EventPhotoWithTile({ event: e, to, place, bare = false, className, children }: {
  /** bare: no rounded border on the photo, for a card that frames it already. */
  event: CommunityEvent; to: string; place: 'edge' | 'corner'; bare?: boolean; className?: string; children?: React.ReactNode;
}) {
  const photo = useEventPhoto(e);
  return (
    <div className={clsx('event-photo-tile relative shrink-0', place === 'edge' && 'ps-8', className)}>
      <Link to={to} tabIndex={-1} aria-hidden className={clsx('block h-full overflow-hidden', !bare && 'rounded-lg border border-line')}>
        <PhotoImg photo={photo} />
      </Link>
      {children}
      <Link to={to} tabIndex={-1} className={clsx('absolute z-10 rounded-[15px] ring-4 ring-surface',
        // left-0/left-3 with rtl: overrides (the tests look for the left-* classes), so the tile sits on the start side.
        place === 'edge' ? 'left-0 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-0' : 'bottom-0 left-3 translate-y-1/2 rtl:left-auto rtl:right-3')}>
        <RedDateChip iso={e.startsAt} eventId={e.id} />
      </Link>
    </div>
  );
}

/** The staff "…" menu: edit the event, or open its page for pictures, slides and sign-ups (as on the classic page). */
export function EventStaffMenu({ event, onEdit }: { event: CommunityEvent; onEdit: () => void }) {
  const { viewer } = useViewer();
  const space = event.spaceId ? getSpaceById(event.spaceId) : undefined;
  const canManage = canManageEvent(viewer, event, space);
  const canPictures = canEditEventPictures(viewer, event, space);
  const { t } = useT('studioEvents');
  if (!canManage && !canPictures) return null;
  return (
    <DropdownRoot>
      <Dropdown.Trigger className="grid size-8 place-items-center rounded-md text-text hover:bg-surface-2 hover:text-tungsten" aria-label={t('Row.staff', { title: event.title })}>
        <Icon name="more" className="size-5" />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={6} className="z-50 w-60 rounded-lg border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
          {canManage && <Dropdown.Item onSelect={onEdit} className="cursor-pointer rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">{t('Row.edit')}</Dropdown.Item>}
          <Dropdown.Item asChild>
            <Link to={`/events/${event.id}`} className="block rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">{t('Row.admin')}</Link>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
}

export function EventRow({ event: e, onEdit, past = false }: { event: CommunityEvent; onEdit: () => void; past?: boolean }) {
  const { t } = useT('studioEvents');
  return (
    // The photo with its date tile on the left and the details beside it; on phones the photo runs across the top, the
    // tile still on its left side, and the details sit under it. The tile never shrinks or gets cut off.
    <li className="studio-event-row grid grid-cols-1 gap-x-5 gap-y-3 border-t border-line py-4 first:border-t-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <EventPhotoWithTile event={e} to={`/events/${e.id}`} place="edge" className="h-28 w-full sm:h-24 sm:w-48" />
      <div className="min-w-0">
        <h3 className="text-[17px] font-semibold leading-snug">
          <Link to={`/events/${e.id}`} className="hover:text-tungsten focus-visible:underline as-written">{e.title}</Link>
        </h3>
        <p className="mt-1 text-sm text-text/85 as-written">{e.summary}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-text/85">
          <span className="inline-flex items-center gap-1.5"><LineIcon name="pin" />{e.location}</span>
          <span className="inline-flex items-center gap-1.5"><LineIcon name="clock" />{whenLabel(e.startsAt)}</span>
        </p>
        {e.status === 'cancelled' && <p className="mt-1 text-sm font-semibold text-danger">{t('Row.cancelled')}</p>}
        {e.status === 'postponed' && <p className="mt-1 text-sm font-semibold text-tungsten">{t('Row.postponed')}</p>}
      </div>
      <div className="flex flex-row flex-wrap items-center gap-3 sm:flex-col sm:items-end">
        <div className="flex items-center gap-2">
          <Pill tone={toneFor(e.kind)}>{kindText(e.kind)}</Pill>
          <EventStaffMenu event={e} onEdit={onEdit} />
        </div>
        {!past && <RegisterButton event={e} />}
      </div>
    </li>
  );
}
