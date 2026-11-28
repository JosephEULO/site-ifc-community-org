/**
 * The Super Admin makes or changes a Rough Cuts event: name, when and where, when submissions close, how many films and how
 * long, and a cover picture (Joey, 2026-11-28: "Allow image uploads for Rough Cut Events when creating an Event"). The cover
 * uses the site's picture editor and upload (kind rough_cut_event). An upload is filed under its event, so a new event gets
 * its cover in a second step right after it's created, the same way site events get their pictures (EventFormDialog).
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import type { WriteResult } from '@/core/profile/schema';
import { useT } from '@/core/i18n';
import { createEvent, editEvent, getEvent, setEventCover, type EventCover, type EventInput, type EventStatus, type RoughCutEvent } from '@/core/roughCutEvents';
import { Button, Still } from '@/design-system';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { AdminDialog, Errors, inputClass, labelClass } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';
import { boxToIso, eventCoverStill, localDateTime, localDay } from './parts';

const STATUSES: EventStatus[] = ['draft', 'open', 'closed', 'archived'];

export function EventDialog({ event, onClose }: { event?: RoughCutEvent; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const navigate = useNavigate();
  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [starts, setStarts] = useState(localDateTime(event?.startsAt ?? null));
  const [place, setPlace] = useState(event?.place ?? '');
  const [closes, setCloses] = useState(localDay(event?.submissionsCloseAt ?? null));
  const [slots, setSlots] = useState(String(event?.slots ?? 6));
  const [maxMinutes, setMaxMinutes] = useState(event?.maxMinutes ? String(event.maxMinutes) : '15');
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'open');
  const [created, setCreated] = useState<{ id: string; title: string } | null>(null);
  const input = (): EventInput => ({
    title, description, startsAt: boxToIso(starts) ?? '', place, submissionsCloseAt: boxToIso(closes, true),
    slots: Number(slots), maxMinutes: maxMinutes ? Number(maxMinutes) : null, status,
  });
  const save = useAdminMutation(
    async (): Promise<WriteResult<string>> => {
      if (!event) return createEvent(viewer, input());
      const r = await editEvent(viewer, event.id, input());
      return r.ok ? { ok: true, value: event.id } : r;
    },
    (id) => { if (event) onClose(); else setCreated({ id, title: title.trim() }); },
  );
  if (created) {
    const finish = () => { onClose(); navigate(`/rough-cuts/events/${created.id}`); };
    return (
      <AdminDialog title={t('EventDialog.addCover')} description={t('EventDialog.created', { title: created.title })} onClose={finish}>
        <div className="mt-5 flex flex-col gap-4">
          <EventCoverField eventId={created.id} title={created.title} cover={null} />
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" onClick={finish}>{t('EventDialog.done')}</Button></div>
        </div>
      </AdminDialog>
    );
  }
  return (
    <AdminDialog title={event ? t('EventDialog.editTitle') : t('EventDialog.newTitle')} description={t('EventDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>{t('EventDialog.name')}<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder={t('EventDialog.namePlaceholder')} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t('EventDialog.starts')}<input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('EventDialog.closes')}<input type="date" value={closes} onChange={(e) => setCloses(e.target.value)} className={inputClass} /></label>
        </div>
        <label className={labelClass}>{t('EventDialog.place')}<input value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} className={inputClass} placeholder={t('EventDialog.placePlaceholder')} /></label>
        <label className={labelClass}>{t('EventDialog.about')}<textarea value={description} rows={3} maxLength={2000} onChange={(e) => setDescription(e.target.value)} className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>{t('EventDialog.slots')}<input type="number" min={1} max={50} value={slots} onChange={(e) => setSlots(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('EventDialog.maxMinutes')}<input type="number" min={1} max={300} value={maxMinutes} onChange={(e) => setMaxMinutes(e.target.value)} className={inputClass} placeholder={t('EventDialog.noLimit')} /></label>
          <label className={labelClass}>{t('EventDialog.status')}<select value={status} onChange={(e) => setStatus(e.target.value as EventStatus)} className={inputClass}>{STATUSES.map((s) => <option key={s} value={s}>{t(`EventDialog.statuses.${s}`)}</option>)}</select></label>
        </div>
        {event ? <EventCoverField eventId={event.id} title={event.title} cover={event.cover} /> : <p className="text-xs text-muted">{t('EventDialog.coverNext')}</p>}
        <p className="text-xs text-muted">{t('EventDialog.help')}</p>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{event ? t('EventDialog.save') : t('EventDialog.create')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** The event's cover picture with the upload, crop and position editor. A change saves straight away. */
function EventCoverField({ eventId, title, cover }: { eventId: string; title: string; cover: EventCover | null }) {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const refresh = useRefreshAfterPicture();
  const [current, setCurrent] = useState<EventCover | null>(cover);
  const still = eventCoverStill({ cover: current, title });
  return (
    <fieldset className="flex flex-col gap-3 border border-line p-4">
      <legend className="label-caps px-1 text-muted">{t('EventDialog.cover')}</legend>
      <div className="flex flex-wrap items-center gap-4">
        <Still still={still} decorative className="aspect-[16/9] w-40 shrink-0 rounded-[var(--radius-card)]" />
        <PictureEditButton
          slot="banner"
          trigger="button"
          label={current ? t('EventDialog.changeCover') : t('EventDialog.uploadCover')}
          ownerLabel={title}
          owner={{ kind: 'rough_cut_event', id: eventId }}
          current={still}
          onSave={async (p) => {
            const next = p ? { src: p.src, focusX: p.focusX, focusY: p.focusY, zoom: p.zoom } : null;
            const r = await refresh(await setEventCover(viewer, eventId, next));
            if (r.ok) setCurrent((await getEvent(viewer, eventId))?.cover ?? next);
            return r;
          }}
        />
      </div>
      <p className="text-xs text-muted">{t('EventDialog.coverNote')}</p>
    </fieldset>
  );
}
