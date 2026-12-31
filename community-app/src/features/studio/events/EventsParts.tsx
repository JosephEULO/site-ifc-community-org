/**
 * The pieces of the Events page (Joey's mockup 09, 2026-11-16): event cards, the Featured Event banner, My Events, Event
 * Categories, the team's approval list and the host button.
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { setRsvp } from '@/core/community';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { EVENT_TAB_LIST, FEATURED_EVENT_LIMIT, KIND_PILL, reviewEvent, saveFeaturedEvents, type EventDirEntry, type EventTabId, type HostMode } from '@/core/eventsDir';
import { canModerate } from '@/core/permissions';
import type { CommunityEvent, EventKind } from '@/core/types';
import { DateTile, Icon, DropdownRoot } from '@/design-system';
import { goldButton, Pill, PhotoImg, smallOutline, StudioCard, type PillTone } from '../kit';
import { EventPhotoWithTile, EventStaffMenu, useEventPhoto } from './EventRow';
import { RegisterButton } from './RegisterButton';
import { LineIcon } from './icons';
import { eventTabText, kindText } from '../terms';
import { fmtDate, fmtTime, t as tr, useT } from '@/core/i18n';

type IconName = Parameters<typeof Icon>[0]['name'];

export const KIND_TONE: Record<EventKind, PillTone> = {
  Meetup: 'goldSolid', Workshop: 'blue', Screening: 'violet', 'Rough Cuts': 'violet', Panel: 'rose', Challenge: 'rose',
};
const TAB_ICON: Record<EventTabId, IconName> = {
  all: 'events', meetups: 'users', workshops: 'resources', screenings: 'screening', panels: 'mic', challenges: 'challenges', lab: 'lab',
};
export const tabIcon = (id: EventTabId): IconName => TAB_ICON[id];

/**
 * "Wed, Dec 9, 2026 · 6:30 PM EST", or "Jan 1 – Jan 31, 2027" for an event over several days. Times show in the viewer's
 * own time zone, named, so a browser set to another zone (or UTC) can't make an evening event look like midnight.
 */
export function eventDateLabel(e: Pick<CommunityEvent, 'startsAt' | 'endsAt'>): string {
  const s = new Date(e.startsAt);
  if (e.endsAt) {
    const end = new Date(e.endsAt);
    if (end.toDateString() !== s.toDateString()) {
      const short = (d: Date) => fmtDate(d, { month: 'short', day: 'numeric' });
      return tr('studioEvents:Card.range', { start: short(s), end: short(end), year: fmtDate(end, { year: 'numeric' }) });
    }
  }
  const day = fmtDate(s, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return tr('studioEvents:Card.when', { day, time: fmtTime(s, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) });
}

/** Waiting for approval, or declined with the team's note: shown to the host (and the team) only. */
function ReviewBadge({ event }: { event: CommunityEvent }) {
  const { t } = useT('studioEvents');
  if (!event.approval || event.approval === 'approved') return null;
  return event.approval === 'pending'
    ? <Pill tone="gold">{t('Card.waiting')}</Pill>
    : <Pill tone="rose">{event.approvalNote ? t('Card.declinedNote', { note: event.approvalNote }) : t('Card.declined')}</Pill>;
}

/** Staff pick or drop an event for the Featured banner. */
export function FeatureToggle({ event, featuredIds }: { event: CommunityEvent; featuredIds: string[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioEvents');
  if (!canModerate(viewer) || (event.approval && event.approval !== 'approved')) return null;
  const featured = featuredIds.includes(event.id);
  return (
    <span className="text-xs">
      <button type="button" className={smallOutline} disabled={!featured && featuredIds.length >= FEATURED_EVENT_LIMIT} onClick={async () => {
        const r = await saveFeaturedEvents(viewer, featured ? featuredIds.filter((id) => id !== event.id) : [...featuredIds, event.id]);
        if (!r.ok) return setError(r.errors[0] ?? t('Register.failed'));
        setError(null);
        await qc.invalidateQueries({ queryKey: ['event-directory'] });
      }}>{featured ? t('Card.unfeature') : t('Card.feature')}<span className="sr-only">: {event.title}</span></button>
      {error && <span role="alert" className="ms-2 text-danger">{error}</span>}
    </span>
  );
}

/**
 * One event as a card (Upcoming Events grid): the wide photo with the red date tile on its lower-left corner, half over
 * the photo and half over the card, like a member's avatar over their banner (Joey, Nov 16); the kind pill beside the
 * tile; then title, summary, date, place and an arrow.
 */
export function EventCard({ entry, featuredIds, onEdit }: { entry: EventDirEntry; featuredIds: string[]; onEdit: () => void }) {
  const e = entry.event;
  const to = entry.locked ? '/lab' : `/events/${e.id}`;
  const { t } = useT('studioEvents');
  return (
    <li className="relative isolate flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition hover:border-tungsten/60">
      <EventPhotoWithTile event={e} to={to} place="corner" className="h-36" bare>
        <span className="absolute end-2 top-2 z-10"><EventStaffMenu event={e} onEdit={onEdit} /></span>
      </EventPhotoWithTile>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        {/* The kind pill sits beside the tile's lower half, so the title starts clear of it. */}
        <span className="flex min-h-8 flex-wrap items-start gap-1.5 ps-[4.75rem]">
          <Pill tone={entry.lab ? 'green' : KIND_TONE[e.kind]}>{entry.lab ? eventTabText('lab') : kindText(KIND_PILL[e.kind])}</Pill>
          {entry.locked && <Pill tone="neutral"><Icon name="lock" className="size-3" />{t('Card.labMembers')}</Pill>}
        </span>
        <ReviewBadge event={e} />
        <h3 className="text-lg font-medium leading-tight">
          <Link to={to} className="after:absolute after:inset-0 hover:text-tungsten as-written">{e.title}</Link>
        </h3>
        <p className="line-clamp-2 text-sm text-text/85 as-written">{e.summary}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          <div className="min-w-0 text-[13px] text-text/85">
            <p className="flex items-center gap-1.5 break-words"><LineIcon name="calendar" className="text-tungsten" />{eventDateLabel(e)}</p>
            <p className="flex items-center gap-1.5 break-words"><LineIcon name="pin" className="text-tungsten" />{e.location}</p>
            {e.status === 'cancelled' && <p className="font-semibold text-danger">{t('Row.cancelled')}</p>}
            {e.status === 'postponed' && <p className="font-semibold text-tungsten">{t('Row.postponed')}</p>}
          </div>
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-tungsten text-ink"><Icon name="arrow" className="size-4" /></span>
        </div>
        {/* Register on the card too (Joey, 2026-11-16); locked Lab events have none. */}
        {!entry.locked && <div className="relative z-10 empty:hidden"><RegisterButton event={e} /></div>}
        <div className="relative z-10 empty:hidden"><FeatureToggle event={e} featuredIds={featuredIds} /></div>
      </div>
    </li>
  );
}

/** The Featured Event banner: the team's first pick that hasn't happened yet, otherwise the next event. */
export function FeaturedEventBanner({ entry }: { entry: EventDirEntry }) {
  const e = entry.event;
  const photo = useEventPhoto(e, 'featured-event');
  const { t } = useT('studioEvents');
  const to = entry.locked ? '/lab' : `/events/${e.id}`;
  return (
    <section aria-labelledby="featured-event-title" className="relative isolate grid overflow-hidden rounded-xl border-2 border-tungsten/80 bg-surface sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="relative min-h-44"><PhotoImg photo={photo} /></div>
      <div className="flex flex-col justify-center gap-2 p-5 sm:border-s sm:border-tungsten/40 sm:p-6">
        <p className="studio-eyebrow">{t('Featured.eyebrow')}</p>
        <h2 id="featured-event-title" className="font-display text-3xl leading-tight sm:text-4xl as-written">{e.title}</h2>
        <p className="text-[15px] text-text/85 as-written">{e.summary}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text/85">
            <span className="inline-flex items-center gap-1.5"><LineIcon name="calendar" className="text-tungsten" />{eventDateLabel(e)}</span>
            <span className="inline-flex items-center gap-1.5"><LineIcon name="pin" className="text-tungsten" />{e.location}</span>
          </p>
          <Link to={to} className={goldButton}>{t('Featured.view')} <Icon name="arrow" className="size-4" /><span className="sr-only">: {e.title}</span></Link>
        </div>
      </div>
    </section>
  );
}

const RSVP_WORD = (entry: EventDirEntry) => entry.myRsvp === 'going' ? tr(entry.event.kind === 'Workshop' ? 'studioEvents:Mine.registered' : 'studioEvents:Mine.attending')
  : entry.myRsvp === 'interested' ? tr('studioEvents:Mine.interested') : entry.myRsvp === 'waitlist' ? tr('studioEvents:Mine.waitlist') : '';

/** My Events: what the viewer is going to, registered for or interested in, and the events they submitted. */
export function MyEvents({ entries }: { entries: EventDirEntry[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const me = viewer.member?.id;
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioEvents');
  const cancel = useMutation({
    mutationFn: (eventId: string) => setRsvp(viewer, eventId, null),
    onSuccess: (r) => { if (!r.ok) return setError(r.errors[0] ?? t('Register.failed')); setError(null); void qc.invalidateQueries({ queryKey: ['event-directory'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); },
  });
  const now = Date.now() - 43_200_000;
  const mine = entries.filter((x) => (x.myRsvp || (me && x.event.createdBy === me && x.event.approval && x.event.approval !== 'approved'))
    && Date.parse(x.event.endsAt ?? x.event.startsAt) >= now);
  if (!viewer.member) return null;
  return (
    <StudioCard aria-labelledby="my-events-title" className="flex flex-col gap-3 p-5">
      <h2 id="my-events-title" className="font-display text-[1.6rem] leading-tight">{t('Mine.title')}</h2>
      {mine.length === 0 ? <p className="text-sm text-text/85">{t('Mine.empty')}</p> : (
        <ul className="flex flex-col gap-3">
          {mine.slice(0, 6).map((x) => <MyEventRow key={x.event.id} entry={x} onCancel={() => cancel.mutate(x.event.id)} />)}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </StudioCard>
  );
}

function MyEventRow({ entry, onCancel }: { entry: EventDirEntry; onCancel: () => void }) {
  const e = entry.event;
  const photo = useEventPhoto(e);
  const { t } = useT('studioEvents');
  const word = RSVP_WORD(entry);
  const short = fmtDate(e.startsAt, { month: 'short', day: 'numeric' });
  return (
    <li className="flex items-center gap-3">
      {isModuleOn('event_cards') && <DateTile iso={e.startsAt} size="sm" eventId={e.id} />}
      <Link to={`/events/${e.id}`} tabIndex={-1} aria-hidden className="block h-11 w-16 shrink-0 overflow-hidden rounded-md border border-line"><PhotoImg photo={photo} /></Link>
      <div className="min-w-0 flex-1">
        <Link to={`/events/${e.id}`} className="block break-words text-sm font-medium leading-tight hover:text-tungsten as-written">{e.title}</Link>
        <p className="text-xs text-text/85">{short}{word ? ` · ${word}` : ''}{!word && e.approval === 'pending' ? ` · ${t('Card.waiting')}` : ''}{!word && e.approval === 'declined' ? ` · ${t('Card.declined')}` : ''}</p>
      </div>
      {entry.myRsvp === 'interested'
        ? <Icon name="spark" className="size-5 shrink-0 text-tungsten" />
        : entry.myRsvp ? <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-success text-[11px] font-bold text-ink">✓</span> : null}
      <DropdownRoot>
        <Dropdown.Trigger className="grid size-7 shrink-0 place-items-center rounded-md text-text hover:bg-surface-2 hover:text-tungsten" aria-label={t('Mine.more', { title: e.title })}>
          <Icon name="more" className="size-4" />
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="end" sideOffset={6} className="z-50 w-48 rounded-lg border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
            <Dropdown.Item asChild><Link to={`/events/${e.id}`} className="block rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">{t('Mine.view')}</Link></Dropdown.Item>
            {entry.myRsvp && <Dropdown.Item onSelect={onCancel} className="cursor-pointer rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">{entry.myRsvp === 'interested' ? t('Mine.notInterested') : t('Mine.cancel')}</Dropdown.Item>}
          </Dropdown.Content>
        </Dropdown.Portal>
      </DropdownRoot>
    </li>
  );
}

/** Each category's line is in studioEvents.json under Categories.notes.<tab id>. */

/** Event Categories: each tab with a line about it; choosing one switches the page to that tab. */
export function EventCategories({ onChoose }: { onChoose: (tab: EventTabId) => void }) {
  const { t } = useT('studioEvents');
  return (
    <StudioCard aria-labelledby="event-categories-title" className="flex flex-col gap-1 p-5">
      <h2 id="event-categories-title" className="mb-2 font-display text-[1.6rem] leading-tight">{t('Categories.title')}</h2>
      <ul className="flex flex-col">
        {EVENT_TAB_LIST.filter((x) => x.id !== 'all').map((x) => (
          <li key={x.id} className="border-t border-line first:border-t-0">
            <button type="button" onClick={() => onChoose(x.id)} className="flex w-full items-center gap-3 py-2.5 text-start hover:text-tungsten">
              <Icon name={tabIcon(x.id)} className="size-6 shrink-0 text-text/85" />
              <span className="min-w-0 flex-1 break-words"><span className="block font-medium">{eventTabText(x.id)}</span><span className="block text-xs text-text/85">{t(`Categories.notes.${x.id}`)}</span></span>
              <Icon name="arrow" className="size-4 shrink-0 text-tungsten" />
            </button>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

/** The team's list of submitted events waiting for approval. */
export function PendingEvents({ entries }: { entries: EventDirEntry[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioEvents');
  const pending = entries.filter((x) => x.event.approval === 'pending');
  if (!canModerate(viewer) || pending.length === 0) return null;
  const review = async (id: string, approve: boolean) => {
    const r = await reviewEvent(viewer, id, approve, notes[id] ?? '');
    if (!r.ok) return setError(r.errors[0] ?? t('Register.failed'));
    setError(null);
    await qc.invalidateQueries({ queryKey: ['event-directory'] });
    await qc.invalidateQueries({ queryKey: ['events'] });
  };
  return (
    <StudioCard aria-labelledby="pending-events-title" className="flex flex-col gap-3 border-tungsten/60 p-5">
      <h2 id="pending-events-title" className="font-display text-[1.6rem] leading-tight">{t('Pending.title')} <span className="text-base text-text/85">({pending.length})</span></h2>
      <ul className="flex flex-col gap-4">
        {pending.map((x) => (
          <li key={x.event.id} className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
            <Link to={`/events/${x.event.id}`} className="font-medium hover:text-tungsten">{x.event.title}</Link>
            <p className="text-xs text-text/85">{kindText(KIND_PILL[x.event.kind])} · {eventDateLabel(x.event)} · {x.event.location}</p>
            <label className="text-xs text-text/85">{t('Pending.note')}
              <input value={notes[x.event.id] ?? ''} maxLength={300} onChange={(ev) => setNotes((n) => ({ ...n, [x.event.id]: ev.target.value }))}
                className="mt-1 w-full rounded-md border border-line bg-surface px-2 py-1.5 text-sm focus:border-tungsten focus:outline-none" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallOutline} onClick={() => void review(x.event.id, true)}>{t('Pending.approve')}<span className="sr-only">: {x.event.title}</span></button>
              <button type="button" className={clsx(smallOutline, 'border-line text-text')} onClick={() => void review(x.event.id, false)}>{t('Pending.decline')}<span className="sr-only">: {x.event.title}</span></button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </StudioCard>
  );
}

/** Create an Event (staff and Space moderators), Submit an Event (Filmmaker members), or a note on who can host. */
export function HostButton({ mode, onCreate }: { mode: HostMode; onCreate: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studioEvents');
  if (!viewer.member) return null;
  if (mode === 'none') {
    return (
      <StudioCard className="p-4 text-sm text-text/85">
        {t('Host.none')} <Link to="/settings#membership" className="text-tungsten hover:underline">{t('Host.memberships')}</Link>
      </StudioCard>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={onCreate} className={clsx(goldButton, 'w-full py-3.5 text-base')}><Icon name="plus" className="size-5" />{mode === 'submit' ? t('Host.submit') : t('Host.create')}</button>
      {mode === 'submit' && <p className="text-center text-xs text-text/85">{t('Host.submitNote')}</p>}
      {mode === 'space' && <p className="text-center text-xs text-text/85">{t('Host.spaceNote')}</p>}
    </div>
  );
}
