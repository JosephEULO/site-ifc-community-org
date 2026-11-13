import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getEvents } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { eventDate } from '@/core/format';
import type { CommunityEvent } from '@/core/types';
import { Button, Card, Pill, Skeleton } from '@/design-system';
import { EventFormDialog } from '@/features/events/EventFormDialog';
import { MoveToTrash } from './MoveToTrash';

/** Events: create new ones; pictures are changed on the Events page. */
export function EventsPanel() {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['events', version], queryFn: getEvents, placeholderData: keepPreviousData });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);
  return (
    <section aria-labelledby="events-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="events-h" className="font-display text-3xl">Events</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Workshops, screenings, meetups and Rough Cuts nights. Edit changes an event's details, date or status. Change its banner or picture from the Events & Workshops page.</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)}>Create an event</Button>
      </div>
      {!data ? <Skeleton className="h-40" /> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {data.map((e) => (
            <li key={e.id}>
              <Card className="flex flex-col gap-1 p-4">
                <div className="flex items-start justify-between gap-3"><h3 className="font-display text-xl leading-tight">{e.title}</h3><Pill>{e.kind}</Pill></div>
                <p className="text-xs text-muted">{eventDate(e.startsAt).full} · {e.location}{e.status && e.status !== 'scheduled' ? ` · ${e.status === 'cancelled' ? 'Cancelled' : 'Postponed'}` : ''}</p>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setEditing(e)} aria-label={`Edit ${e.title}`}>Edit</Button>
                  <MoveToTrash kind="event" id={e.id} label={e.title} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {creating && <EventFormDialog onClose={() => setCreating(false)} />}
      {editing && <EventFormDialog event={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
