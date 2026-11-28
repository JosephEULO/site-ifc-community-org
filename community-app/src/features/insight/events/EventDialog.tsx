/** The Super Admin makes or changes a Rough Cuts event: name, when and where, when submissions close, how many films and how long. */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import type { WriteResult } from '@/core/profile/schema';
import { useT } from '@/core/i18n';
import { createEvent, editEvent, type EventInput, type EventStatus, type RoughCutEvent } from '@/core/roughCutEvents';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../../admin/AdminDialog';
import { useAdminMutation } from '../../admin/useAdminMutation';
import { boxToIso, localDateTime, localDay } from './parts';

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
  const [cover, setCover] = useState(event?.coverUrl ?? '');
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'open');
  const input = (): EventInput => ({
    title, description, startsAt: boxToIso(starts) ?? '', place, submissionsCloseAt: boxToIso(closes, true),
    slots: Number(slots), maxMinutes: maxMinutes ? Number(maxMinutes) : null, coverUrl: cover.trim() || null, status,
  });
  const save = useAdminMutation(
    async (): Promise<WriteResult<string>> => {
      if (!event) return createEvent(viewer, input());
      const r = await editEvent(viewer, event.id, input());
      return r.ok ? { ok: true, value: event.id } : r;
    },
    (id) => { onClose(); if (!event) navigate(`/rough-cuts/events/${id}`); },
  );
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
        <label className={labelClass}>{t('EventDialog.cover')}<input type="url" value={cover} onChange={(e) => setCover(e.target.value)} className={inputClass} placeholder={/* i18n-ignore */ 'https://…'} /></label>
        <p className="text-xs text-muted">{t('EventDialog.help')}</p>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{event ? t('EventDialog.save') : t('EventDialog.create')}</Button></div>
      </form>
    </AdminDialog>
  );
}
