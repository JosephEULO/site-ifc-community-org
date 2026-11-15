/**
 * One row of the Studio "Upcoming Events" list (Joey's Events mockup): photo, red date chip, title, summary, place,
 * time, type pill, Register, and for staff a "…" menu with the classic page's edit and admin tools.
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import clsx from 'clsx';
import { Link } from 'react-router';
import { getSpaceById } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canEditEventPictures, canManageEvent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import { Icon } from '@/design-system';
import { Pill, PhotoImg, photoOr, toneFor, useStudioPhoto, whenLabel } from '../kit';
import { poolPhoto, type StudioPhotoId } from '../photos';
import { LineIcon } from './icons';
import { RegisterButton } from './RegisterButton';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** The Events mockup's red date chip: month over day. */
export function RedDateChip({ iso, className }: { iso: string; className?: string }) {
  const d = new Date(iso);
  return (
    <span role="img" aria-label={d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
      className={clsx('grid h-14 w-12 shrink-0 place-items-center rounded-lg bg-[#c4161c] text-center leading-none text-white', className)}>
      <span className="text-[11px] font-semibold tracking-wide">{MONTHS[d.getMonth()]}</span>
      <span className="text-2xl font-semibold">{d.getDate()}</span>
    </span>
  );
}

/** An event's own banner (or picture) when it has one, otherwise a Studio pool photo. */
export function useEventPhoto(e: CommunityEvent, fallback?: StudioPhotoId) {
  const pool = useStudioPhoto(fallback ?? poolPhoto('event', e.id));
  return photoOr(e.banner?.src ? e.banner : e.image, pool);
}

/** The staff "…" menu: edit the event, or open its page for pictures, slides and sign-ups (as on the classic page). */
export function EventStaffMenu({ event, onEdit }: { event: CommunityEvent; onEdit: () => void }) {
  const { viewer } = useViewer();
  const space = event.spaceId ? getSpaceById(event.spaceId) : undefined;
  const canManage = canManageEvent(viewer, event, space);
  const canPictures = canEditEventPictures(viewer, event, space);
  if (!canManage && !canPictures) return null;
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="grid size-8 place-items-center rounded-md text-text hover:bg-surface-2 hover:text-tungsten" aria-label={`Staff actions for ${event.title}`}>
        <Icon name="more" className="size-5" />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={6} className="z-50 w-60 rounded-lg border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
          {canManage && <Dropdown.Item onSelect={onEdit} className="cursor-pointer rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">Edit event</Dropdown.Item>}
          <Dropdown.Item asChild>
            <Link to={`/events/${event.id}`} className="block rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">Pictures, sign-ups and admin</Link>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function EventRow({ event: e, onEdit, past = false }: { event: CommunityEvent; onEdit: () => void; past?: boolean }) {
  const photo = useEventPhoto(e);
  return (
    <li className="studio-event-row grid gap-4 border-t border-line py-4 first:border-t-0 sm:grid-cols-[minmax(0,12rem)_auto_minmax(0,1fr)_auto]">
      <Link to={`/events/${e.id}`} tabIndex={-1} aria-hidden className="hidden aspect-[16/9] overflow-hidden rounded-lg border border-line sm:block">
        <PhotoImg photo={photo} />
      </Link>
      <RedDateChip iso={e.startsAt} />
      <div className="min-w-0">
        <h3 className="text-[17px] font-semibold leading-snug">
          <Link to={`/events/${e.id}`} className="hover:text-tungsten focus-visible:underline">{e.title}</Link>
        </h3>
        <p className="mt-1 text-sm text-text/85">{e.summary}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-text/85">
          <span className="inline-flex items-center gap-1.5"><LineIcon name="pin" />{e.location}</span>
          <span className="inline-flex items-center gap-1.5"><LineIcon name="clock" />{whenLabel(e.startsAt)}</span>
        </p>
        {e.status === 'cancelled' && <p className="mt-1 text-sm font-semibold text-danger">Cancelled</p>}
        {e.status === 'postponed' && <p className="mt-1 text-sm font-semibold text-tungsten">Postponed</p>}
      </div>
      <div className="flex flex-row flex-wrap items-center gap-3 sm:flex-col sm:items-end">
        <div className="flex items-center gap-2">
          <Pill tone={toneFor(e.kind)}>{e.kind}</Pill>
          <EventStaffMenu event={e} onEdit={onEdit} />
        </div>
        {!past && <RegisterButton event={e} />}
      </div>
    </li>
  );
}
