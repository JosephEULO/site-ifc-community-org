import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { eventFallback, getEvents, getSpaceById, setEventPicture, setPageAbout, setPageShowAvatar } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getEventDirectory } from '@/core/eventsDir';
import { canEditEventPictures, canManageCommunityContent, canManageEvent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import { EventFormDialog } from './EventFormDialog';
import { EventRsvp, RegistrationSettings } from '../community/EventRsvp';
import { HeroBanner } from '../hero/HeroBanner';
import { normalizeHero } from '@/core/hero';
import { useStudioPhoto } from '../studio/kit';
import { poolPhoto } from '../studio/photos';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { EditableAbout } from '../admin/EditableAbout';
import { isSuperAdmin } from '@/core/permissions';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { eventDate } from '@/core/format';
import { COMMUNITY_IS_DEMO } from '@/core/community';
import { Button, Card, DateTile, MockBadge, PageHeader, Pill, Reveal, Skeleton, TextArrow } from '@/design-system';
import { useT } from '@/core/i18n';
import { useEventLabels } from './labels';
import { TranslatedText } from '@/features/languages/Translated';
import { isModuleOn } from '@/core/api';
import { EventCheckInPanel } from '@/features/engagement/EventCheckInPanel';
import { CinematicEventCard } from './CinematicEvent';
import { ChapterEventSelect, useChapterEventFilter } from '@/features/chapters/ChapterEventFilter';

/** One event: its banner, picture and details, and for whoever may change it an About editor and an Admin section. */
export function EventCard({ event: e, onEdit, standalone = false, locked = false }: { event: CommunityEvent; onEdit: () => void; /** On the event's own page: a taller banner, the title as the page heading. */ standalone?: boolean; /** A Lab event seen from outside the Lab: no details or RSVP (Joey, 2026-11-16). */ locked?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('events');
  const labels = useEventLabels();
  const refresh = useRefreshAfterPicture();
  const [editingAbout, setEditingAbout] = useState(false);
  const d = eventDate(e.startsAt);
  const space = e.spaceId ? getSpaceById(e.spaceId) : undefined;
  const canManage = canManageEvent(viewer, e, space);
  const canEditPictures = canEditEventPictures(viewer, e, space);
  const fallback = eventFallback(e);
  const banner = e.banner ?? fallback;
  // No banner of its own: a steady film photo from the event pool, not a plain blur (Joey, 2026-11-15).
  const pool = useStudioPhoto(poolPhoto('event', e.id));
  const shownBanner = banner.src ? banner : { ...banner, src: pool.src, alt: pool.alt, focusX: pool.focusX ?? 50, focusY: pool.focusY ?? 50 };
  // Slides that are only colour, with no picture or video, would hide that photo, so they're left out.
  const realSlides = normalizeHero(e.hero).slides.some((sl) => (sl.kind === 'video' ? Boolean(sl.videoUrl || sl.videoFile) : Boolean(sl.picture?.src)));
  const image = e.image ?? fallback;
  const showAvatar = e.showAvatar !== false;
  const owner = { kind: 'event', id: e.id } as const;
  const ownerLabel = t('EventCard.ownerLabel', { title: e.title });
  return (
    <Card className="overflow-hidden">
      <HeroBanner banner={shownBanner} hero={realSlides ? e.hero : undefined} label={e.title} compact={!standalone} showAdminNotes={isSuperAdmin(viewer)} decorative className={standalone ? 'h-36 sm:h-52' : 'h-24 sm:h-28'} />
      {/* The date tile on the left with the details beside it, on phones too (Joey, 2026-11-15). */}
      <div className="flex gap-4 p-4 sm:gap-5 sm:p-5">
        <div className="flex shrink-0 flex-col items-center gap-3">
          {/* The event's avatar is its date (Joey, 2026-11-15). */}
          {/* "Show the event picture over the banner" now places the date over the banner, or below it when off. */}
          {/* No white frame round it (Joey, 2026-12-03: "No white out line. Have the red date badge fill the space"): the
              red tile sits on the banner by itself, with the same soft shadow as the cinematic event page. */}
          {showAvatar
            ? <span data-page-picture className="contents"><DateTile iso={e.startsAt} size="xl" className="relative z-10 -mt-14 shadow-[0_8px_24px_rgba(0,0,0,0.45)]" eventId={e.id} /></span>
            : <DateTile iso={e.startsAt} size="xl" eventId={e.id} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={e.spaceId === LAB_SPACE_ID ? 'lab' : 'neutral'}>{labels.kind(e.kind)}</Pill>
            {e.status === 'cancelled' && <Pill className="border-danger/60 text-danger">{labels.status('cancelled')}</Pill>}
            {e.status === 'postponed' && <Pill tone="tungsten">{labels.status('postponed')}</Pill>}
            {e.spaceId === LAB_SPACE_ID && <span className="text-xs text-projector">{t('EventCard.labMembers')}</span>}
            {e.approval === 'pending' && <Pill tone="tungsten">{t('EventCard.pending')}</Pill>}
            {e.approval === 'declined' && <Pill className="border-danger/60 text-danger">{e.approvalNote ? t('EventCard.declinedNote', { note: e.approvalNote }) : t('EventCard.declined')}</Pill>}
          </div>
          {standalone
            ? <h1 className="mt-2 font-display text-3xl sm:text-4xl as-written">{e.title}</h1>
            : <h2 className="mt-2 font-display text-2xl"><Link to={`/events/${e.id}`} className="hover:text-tungsten focus-visible:underline as-written">{e.title}</Link></h2>}
          <p className="mt-1 text-sm text-muted">{d.full} · {e.location}</p>
          <TranslatedText kind="event" id={e.id} field="summary" text={e.summary} className="mt-2 text-sm text-text/85" />
          {!standalone && <Link to={`/events/${e.id}`} className="mt-2 inline-block text-sm text-tungsten hover:underline">{t('EventCard.view')}<span className="sr-only">: {e.title}</span></Link>}
          {locked ? (
            <p className="mt-3 text-sm text-text/85">{t('EventCard.locked')} <Link to="/lab" className="text-tungsten hover:underline">{t('EventCard.aboutLab')}</Link></p>
          ) : (
            <>
              <EditableAbout
                kind="event" name={e.title} text={e.description ?? ''} canEdit={canManage} size="sm" translate={{ kind: 'event', id: e.id, field: 'description' }}
                editing={editingAbout} onEditingChange={setEditingAbout}
                onSave={async (text) => refresh(await setPageAbout(viewer, owner, text))}
              />
              {(e.approval ?? 'approved') === 'approved' && <EventRsvp event={e} />}
            </>
          )}
          {canManage && <Button type="button" variant="ghost" className="mt-1 px-3 py-1.5" onClick={onEdit}>{t('EventCard.edit')}<span className="sr-only">: {e.title}</span></Button>}
          {(canManage || canEditPictures) && (
            <AdminSection context={e.title} className="mt-3">
              <PageAdminPanel
                level={3}
                ownerLabel={ownerLabel}
                pictureOwner={{ kind: 'event', id: e.id }}
                banner={canEditPictures ? { current: banner, onSave: async (p) => refresh(await setEventPicture(viewer, e.id, 'banner', p)) } : undefined}
                slides={{ owner, banner, onChanged: refresh }}
                picture={canEditPictures ? { current: image, initials: e.title.slice(0, 2), onSave: async (p) => refresh(await setEventPicture(viewer, e.id, 'avatar', p)) } : undefined}
                pictureToggle={canManage ? {
                  checked: showAvatar, label: t('EventCard.pictureToggle'),
                  hint: t('EventCard.pictureToggleHint'),
                  onChange: async (on) => refresh(await setPageShowAvatar(viewer, owner, on)),
                } : undefined}
                about={canManage ? { onEdit: () => setEditingAbout(true) } : undefined}
              />
              {canManage && <RegistrationSettings event={e} />}
            </AdminSection>
          )}
        </div>
      </div>
    </Card>
  );
}

export function EventsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const { viewer } = useViewer();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);
  const { t } = useT('events');
  // Chapters (Joey, Nov 18): a chapter's events are the events in its Space.
  const chapter = useChapterEventFilter();
  const shown = chapter.spaceId ? data?.filter((e) => e.spaceId === chapter.spaceId) : data;
  return (
    <div>
      <PageHeader eyebrow={t('EventsPage.eyebrow')} title={t('EventsPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{COMMUNITY_IS_DEMO && <MockBadge>{t('EventsPage.preview')}</MockBadge>}{canManageCommunityContent(viewer) && <Button type="button" onClick={() => setCreating(true)}>{t('EventsPage.create')}</Button>}</div>}>
        {t('EventsPage.intro')}
      </PageHeader>
      {chapter.chapters.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2"><ChapterEventSelect filter={chapter} /></div>}
      <ul className="flex flex-col gap-4">
        {isLoading && [0, 1].map((i) => <li key={i}><Skeleton className="h-28" /></li>)}
        {shown?.map((e, i) => <li key={e.id}><Reveal index={i}><EventCard event={e} onEdit={() => setEditing(e)} /></Reveal></li>)}
      </ul>
      {creating && <EventFormDialog onClose={() => setCreating(false)} />}
      {editing && <EventFormDialog event={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** One event on its own page, with its own link (Joey, 2026-11-14: "Members should be able to click into events"). */
export function EventPage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  // The Events page's list: it has the host's own submissions and the Lab lock. Older events come from the full list.
  const dir = useQuery({ queryKey: ['event-directory', account.id], queryFn: () => getEventDirectory(viewer) });
  const { data, isLoading } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const [editing, setEditing] = useState(false);
  const { t } = useT('events');
  const entry = dir.data?.find((x) => x.event.id === id);
  const event = entry?.event ?? data?.find((e) => e.id === id);
  if (isLoading || dir.isLoading) return <Skeleton className="h-96" />;
  if (!event) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-3xl">{t('EventPage.missing')}</h1>
        <p className="text-muted">{t('EventPage.missingBody')}</p>
        <Link to="/events" className="text-tungsten hover:underline">{t('EventPage.seeAll')}</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Link to="/events" className="text-sm text-muted hover:text-tungsten"><TextArrow to="back" /> {t('EventPage.all')}</Link>
      {/* The cinematic page (Joey, 2026-11-28, "Build it"): switch cinematic_event_page, off at first. */}
      {isModuleOn('cinematic_event_page')
        ? <CinematicEventCard event={event} onEdit={() => setEditing(true)} locked={entry?.locked ?? false} />
        : <EventCard event={event} onEdit={() => setEditing(true)} standalone locked={entry?.locked ?? false} />}
      {/* Engagement Tracker (Joey, Nov 30): the check-in QR code, for the event's hosts. Switch engagement_tracker, off at first. */}
      <EventCheckInPanel event={event} />
      {editing && <EventFormDialog event={event} onClose={() => setEditing(false)} />}
    </div>
  );
}
