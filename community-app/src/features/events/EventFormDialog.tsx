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

/** The kinds as the form names them (Joey's tabs, 2026-11-16). */
const KIND_OPTION: Record<CommunityEvent['kind'], string> = {
  Meetup: 'Meetup', Workshop: 'Workshop', Screening: 'Screening', 'Rough Cuts': 'Rough Cuts (work-in-progress screening)', Panel: 'Panel or talk', Challenge: 'Challenge',
};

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
      <AdminDialog title="Add a banner and picture" description={`${created.title} is created. Add its banner and picture now, or later from the event’s Admin section.`} onClose={onClose}>
        <div className="mt-5 flex flex-col gap-5">
          <EventPictures event={created} />
          <div className="flex justify-end"><Button type="button" onClick={onClose}>Done</Button></div>
        </div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog
      title={event ? `Edit ${event.title}` : submit ? 'Submit an event' : 'Create an event'}
      description={event ? 'Change its details, date, Space or status. Every change goes in the Audit log.' : submit ? 'The team reviews it before it shows in Events. You add its banner and picture next.' : 'It shows in Events, and in its Space if you choose one. You add its banner and picture next.'}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Kind
            <select value={input.kind} onChange={(e) => set('kind', e.target.value as NewEventInput['kind'])} className={inputClass}>
              {EVENT_KINDS.map((k) => <option key={k} value={k}>{KIND_OPTION[k]}</option>)}
            </select>
          </label>
          <label className={labelClass}>Starts<input type="datetime-local" value={input.local} onChange={(e) => set('local', e.target.value)} className={inputClass} required /></label>
        </div>
        <label className={labelClass}>Ends (optional, for events over several days)<input type="datetime-local" value={input.endLocal} min={input.local} onChange={(e) => set('endLocal', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Where<input value={input.location} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder="Brooklyn, NY, or Online (Zoom)" required /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(input.online)} onChange={(e) => set('online', e.target.checked)} className="size-4 accent-[var(--color-tungsten)]" />It’s held online</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Space (optional)
            <select value={input.spaceId} onChange={(e) => set('spaceId', e.target.value)} className={inputClass}>
              <option value="">The whole Collective</option>
              {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className={labelClass}>Status
            <select value={input.status} onChange={(e) => set('status', e.target.value as EventStatus)} className={inputClass}>
              {EVENT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
        </div>
        <label className={labelClass}>Summary<input value={input.summary} onChange={(e) => set('summary', e.target.value)} maxLength={200} className={inputClass} placeholder="One or two lines for the event list" required /></label>
        <div className={labelClass}><span id={descId}>Details (optional)</span><RichTextField labelId={descId} value={input.description ?? ''} onChange={(v) => set('description', v)} maxLength={2000} variant="full" size="sm" /></div>
        {event && <EventPictures event={event} />}
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Saving…' : event ? 'Save changes' : submit ? 'Submit for review' : 'Create event'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** The event's banner and picture, each with its upload, crop and position editor. Each change saves straight away. */
function EventPictures({ event }: { event: CommunityEvent }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const [current, setCurrent] = useState(event);
  const fallback = eventFallback(current);
  const owner = { kind: 'event', id: current.id } as const;
  const label = `${current.title}’s`;
  const saveSlot = (slot: 'banner' | 'avatar') => async (p: Parameters<typeof setEventPicture>[3]) => {
    const res = await refresh(await setEventPicture(viewer, current.id, slot, p));
    if (res.ok) setCurrent(res.value);
    return res;
  };
  return (
    <fieldset className="flex flex-col gap-3 border border-line p-4">
      <legend className="label-caps px-1 text-muted">Banner and picture</legend>
      <div className="flex flex-wrap items-center gap-4">
        <Still still={current.banner ?? fallback} decorative className="h-16 w-40 shrink-0 rounded-[var(--radius-card)]" />
        <PictureEditButton slot="banner" trigger="button" label="Upload banner" ownerLabel={label} owner={owner} current={current.banner ?? fallback} onSave={saveSlot('banner')} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Still still={current.image ?? fallback} decorative className="size-16 shrink-0 rounded-[var(--radius-card)]" />
        <PictureEditButton slot="avatar" trigger="button" label="Upload image" ownerLabel={label} owner={owner} shape="square" initials={current.title.slice(0, 2)} current={current.image ?? fallback} onSave={saveSlot('avatar')} />
      </div>
      <p className="text-xs text-muted">Each picture saves as soon as you choose it, and goes in the Audit log.</p>
    </fieldset>
  );
}
