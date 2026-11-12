import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { createEvent, EVENT_KINDS, EVENT_STATUSES, getSpaces, updateEvent, type NewEventInput } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent, EventStatus } from '@/core/types';
import { Button } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/** Local date and time input value for a Date. */
function localInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Create an event, or change one: details, date and time, Space and status. Moderators and the
 * super-admin can do both (Joey, 2026-11-12); pictures are changed on the event itself.
 */
export function EventFormDialog({ event, onClose }: { event?: CommunityEvent; onClose: () => void }) {
  const { viewer, account } = useViewer();
  const descId = useId();
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const start = new Date(Date.now() + 7 * 864e5);
  start.setHours(19, 0, 0, 0);
  const [input, setInput] = useState<NewEventInput & { local: string; status: EventStatus }>(() => event
    ? { title: event.title, kind: event.kind, startsAt: event.startsAt, local: localInput(new Date(event.startsAt)), location: event.location, spaceId: event.spaceId ?? '', summary: event.summary, description: event.description ?? '', status: event.status ?? 'scheduled' }
    : { title: '', kind: 'Workshop', startsAt: '', local: localInput(start), location: '', spaceId: '', summary: '', description: '', status: 'scheduled' });
  const set = <K extends keyof typeof input>(k: K, v: (typeof input)[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => {
    const { local, ...rest } = input;
    const payload = { ...rest, startsAt: local ? new Date(local).toISOString() : '', spaceId: rest.spaceId || undefined };
    return event ? updateEvent(viewer, event.id, payload) : createEvent(viewer, payload);
  }, onClose);

  return (
    <AdminDialog
      title={event ? `Edit ${event.title}` : 'Create an event'}
      description={event ? 'Change its details, date, Space or status. Every change goes in the Audit log.' : 'It shows in Events & Workshops, and in its Space if you choose one. You can add a banner and picture afterwards.'}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Kind
            <select value={input.kind} onChange={(e) => set('kind', e.target.value as NewEventInput['kind'])} className={inputClass}>
              {EVENT_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </label>
          <label className={labelClass}>Starts<input type="datetime-local" value={input.local} onChange={(e) => set('local', e.target.value)} className={inputClass} required /></label>
        </div>
        <label className={labelClass}>Where<input value={input.location} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder="Brooklyn, NY, or Online" required /></label>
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
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Saving…' : event ? 'Save changes' : 'Create event'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
