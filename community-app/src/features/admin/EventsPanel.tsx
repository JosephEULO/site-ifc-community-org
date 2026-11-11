import * as Dialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { createEvent, EVENT_KINDS, getEvents, getSpaces, type NewEventInput } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { eventDate } from '@/core/format';
import { Button, Card, Pill, Skeleton } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

/** Local date and time input value for a Date. */
function localInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CreateEventDialog({ onClose }: { onClose: () => void }) {
  const { viewer, account } = useViewer();
  const descId = useId();
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const start = new Date(Date.now() + 7 * 864e5);
  start.setHours(19, 0, 0, 0);
  const [input, setInput] = useState<NewEventInput & { local: string }>({ title: '', kind: 'Workshop', startsAt: '', local: localInput(start), location: '', spaceId: '', summary: '', description: '' });
  const set = <K extends keyof typeof input>(k: K, v: (typeof input)[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => {
    const { local, ...rest } = input;
    return createEvent(viewer, { ...rest, startsAt: local ? new Date(local).toISOString() : '', spaceId: rest.spaceId || undefined });
  }, onClose);

  return (
    <AdminDialog title="Create an event" description="It shows in Events & Workshops, and in its Space if you choose one. You can add a banner and picture afterwards." onClose={onClose}>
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
        <label className={labelClass}>Space (optional)
          <select value={input.spaceId} onChange={(e) => set('spaceId', e.target.value)} className={inputClass}>
            <option value="">The whole Collective</option>
            {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className={labelClass}>Summary<input value={input.summary} onChange={(e) => set('summary', e.target.value)} maxLength={200} className={inputClass} placeholder="One or two lines for the event list" required /></label>
        <div className={labelClass}><span id={descId}>Details (optional)</span><RichTextField labelId={descId} value={input.description ?? ''} onChange={(v) => set('description', v)} maxLength={2000} variant="full" size="sm" /></div>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Creating…' : 'Create event'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Events: create new ones; pictures are changed on the Events page. */
export function EventsPanel() {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['events', version], queryFn: getEvents, placeholderData: keepPreviousData });
  const [creating, setCreating] = useState(false);
  return (
    <section aria-labelledby="events-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="events-h" className="font-display text-3xl">Events</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Workshops, screenings, meetups and Rough Cuts nights. Change an event's banner or picture from the Events & Workshops page.</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)}>Create an event</Button>
      </div>
      {!data ? <Skeleton className="h-40" /> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {data.map((e) => (
            <li key={e.id}>
              <Card className="flex flex-col gap-1 p-4">
                <div className="flex items-start justify-between gap-3"><h3 className="font-display text-xl leading-tight">{e.title}</h3><Pill>{e.kind}</Pill></div>
                <p className="text-xs text-muted">{eventDate(e.startsAt).full} · {e.location}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {creating && <CreateEventDialog onClose={() => setCreating(false)} />}
    </section>
  );
}
