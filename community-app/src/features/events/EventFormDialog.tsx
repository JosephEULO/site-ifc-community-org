import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { createEvent, EVENT_KINDS, EVENT_STATUSES, eventFallback, getSpaces, setEventPicture, updateEvent, type NewEventInput } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent, EventStatus } from '@/core/types';
import { Button, Still } from '@/design-system';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { RichTextField } from '@/features/richtext';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useT } from '@/core/i18n';
import { useEventLabels } from './labels';
import { VenuePicker } from '@/features/chapters/ChapterLocal';

/** Local date and time input value for a Date. */
function localInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Create an event, or change one: details, date and time, Space and status. Moderators and the
 * super-admin can do both (Joey, 2026-11-12). The banner and picture (Joey, 2026-11-14: "in that form … there should also
 * be a upload image, upload banner"): when editing they're in the form; a new event gets them in a second step right after
 * it's created, since an upload is filed under the event it belongs to.
 */
export function EventFormDialog({ event, onClose, submit = false }: { event?: CommunityEvent; onClose: () => void; submit?: boolean }) {
  const { viewer, account } = useViewer();
  const { t } = useT('events');
  const labels = useEventLabels();
  const descId = useId();
  const [created, setCreated] = useState<CommunityEvent | null>(null);
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const start = new Date(Date.now() + 7 * 864e5);
  start.setHours(19, 0, 0, 0);
  const [input, setInput] = useState<NewEventInput & { local: string; endLocal: string; status: EventStatus }>(() => event
    ? { title: event.title, kind: event.kind, startsAt: event.startsAt, local: localInput(new Date(event.startsAt)), endLocal: event.endsAt ? localInput(new Date(event.endsAt)) : '', online: Boolean(event.online), location: event.location, spaceId: event.spaceId ?? '', summary: event.summary, description: event.description ?? '', status: event.status ?? 'scheduled' }
    : { title: '', kind: 'Meetup', startsAt: '', local: localInput(start), endLocal: '', online: false, location: '', spaceId: '', summary: '', description: '', status: 'scheduled' });
  const set = <K extends keyof typeof input>(k: K, v: (typeof input)[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => {
    const { local, endLocal, ...rest } = input;
    const payload = { ...rest, startsAt: local ? new Date(local).toISOString() : '', endsAt: endLocal ? new Date(endLocal).toISOString() : '', spaceId: rest.spaceId || undefined };
    return event ? updateEvent(viewer, event.id, payload) : createEvent(viewer, payload);
  }, (saved) => (event ? onClose() : setCreated(saved)));

  if (created) {
    return (
      <AdminDialog title={t('EventFormDialog.addPictures')} description={t('EventFormDialog.created', { title: created.title })} onClose={onClose}>
        <div className="mt-5 flex flex-col gap-5">
          <EventPictures event={created} />
          <div className="flex justify-end"><Button type="button" onClick={onClose}>{t('common:done')}</Button></div>
        </div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog
      title={event ? t('EventFormDialog.editTitle', { title: event.title }) : submit ? t('EventFormDialog.submitTitle') : t('EventsPage.create')}
      description={event ? t('EventFormDialog.editDescription') : submit ? t('EventFormDialog.submitDescription') : t('EventFormDialog.createDescription')}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>{t('EventFormDialog.title')}<input value={input.title} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('EventFormDialog.kind')}
            <select value={input.kind} onChange={(e) => set('kind', e.target.value as NewEventInput['kind'])} className={inputClass}>
              {EVENT_KINDS.map((k) => <option key={k} value={k}>{labels.kindOption(k)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('EventFormDialog.starts')}<input type="datetime-local" value={input.local} onChange={(e) => set('local', e.target.value)} className={inputClass} required /></label>
        </div>
        <label className={labelClass}>{t('EventFormDialog.ends')}<input type="datetime-local" value={input.endLocal} min={input.local} onChange={(e) => set('endLocal', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>{t('EventFormDialog.where')}<input value={input.location} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder={t('EventFormDialog.wherePlaceholder')} required /></label>
        {/* Partner venues (chapter_venues): the chapter's venues, when the Room is a chapter's and the viewer keeps them. */}
        <VenuePicker spaceId={input.spaceId ?? ''} onPick={(location) => set('location', location)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(input.online)} onChange={(e) => set('online', e.target.checked)} className="size-4 accent-[var(--color-tungsten)]" />{t('EventFormDialog.online')}</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('EventFormDialog.space')}
            <select value={input.spaceId} onChange={(e) => set('spaceId', e.target.value)} className={inputClass}>
              <option value="">{t('EventFormDialog.wholeCollective')}</option>
              {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('EventFormDialog.status')}
            <select value={input.status} onChange={(e) => set('status', e.target.value as EventStatus)} className={inputClass}>
              {EVENT_STATUSES.map((s) => <option key={s.id} value={s.id}>{labels.status(s.id)}</option>)}
            </select>
          </label>
        </div>
        <label className={labelClass}>{t('EventFormDialog.summary')}<input value={input.summary} onChange={(e) => set('summary', e.target.value)} maxLength={200} className={inputClass} placeholder={t('EventFormDialog.summaryPlaceholder')} required /></label>
        <div className={labelClass}><span id={descId}>{t('EventFormDialog.details')}</span><RichTextField labelId={descId} value={input.description ?? ''} onChange={(v) => set('description', v)} maxLength={2000} variant="full" size="sm" /></div>
        {event && <EventPictures event={event} />}
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? t('common:saving') : event ? t('EventFormDialog.save') : submit ? t('EventFormDialog.submit') : t('EventFormDialog.createEvent')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** The event's banner and picture, each with its upload, crop and position editor. Each change saves straight away. */
function EventPictures({ event }: { event: CommunityEvent }) {
  const { viewer } = useViewer();
  const { t } = useT('events');
  const refresh = useRefreshAfterPicture();
  const [current, setCurrent] = useState(event);
  const fallback = eventFallback(current);
  const owner = { kind: 'event', id: current.id } as const;
  const label = t('EventCard.ownerLabel', { title: current.title });
  const saveSlot = (slot: 'banner' | 'avatar') => async (p: Parameters<typeof setEventPicture>[3]) => {
    const res = await refresh(await setEventPicture(viewer, current.id, slot, p));
    if (res.ok) setCurrent(res.value);
    return res;
  };
  return (
    <fieldset className="flex flex-col gap-3 border border-line p-4">
      <legend className="label-caps px-1 text-muted">{t('EventPictures.legend')}</legend>
      <div className="flex flex-wrap items-center gap-4">
        <Still still={current.banner ?? fallback} decorative className="h-16 w-40 shrink-0 rounded-[var(--radius-card)]" />
        <PictureEditButton slot="banner" trigger="button" label={t('EventPictures.uploadBanner')} ownerLabel={label} owner={owner} current={current.banner ?? fallback} onSave={saveSlot('banner')} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Still still={current.image ?? fallback} decorative className="size-16 shrink-0 rounded-[var(--radius-card)]" />
        <PictureEditButton slot="avatar" trigger="button" label={t('EventPictures.uploadImage')} ownerLabel={label} owner={owner} shape="square" initials={current.title.slice(0, 2)} current={current.image ?? fallback} onSave={saveSlot('avatar')} />
      </div>
      <p className="text-xs text-muted">{t('EventPictures.note')}</p>
    </fieldset>
  );
}
