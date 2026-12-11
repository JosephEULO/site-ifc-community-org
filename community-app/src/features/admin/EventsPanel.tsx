import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getEvents, isModuleOn } from '@/core/api';
import { eventDate } from '@/core/format';
import type { CommunityEvent } from '@/core/types';
import { Button, Card, DateTile, Pill, Skeleton } from '@/design-system';
import { EventFormDialog } from '@/features/events/EventFormDialog';
import { MoveToTrash } from './MoveToTrash';
import { useT } from '@/core/i18n';

/** Events: create new ones; pictures are changed on the Events page. */
export function EventsPanel() {
  const { t } = useT('admin');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents, placeholderData: keepPreviousData });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);
  return (
    <section aria-labelledby="events-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="events-h" className="font-display text-3xl">{t('EventsPanel.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('EventsPanel.intro')}</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)}>{t('EventsPanel.create')}</Button>
      </div>
      {!data ? <Skeleton className="h-40" /> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {data.map((e) => (
            <li key={e.id}>
              <Card className="flex flex-col gap-1 p-4">
                {isModuleOn('event_cards') && <DateTile iso={e.startsAt} size="sm" eventId={e.id} className="mb-1" />}
                <div className="flex items-start justify-between gap-3"><h3 className="font-display text-xl leading-tight">{e.title}</h3><Pill>{t(`EventsPanel.kinds.${e.kind}`, { defaultValue: e.kind })}</Pill></div>
                <p className="text-xs text-muted">{eventDate(e.startsAt).full} · {e.location}{e.status && e.status !== 'scheduled' ? ` · ${e.status === 'cancelled' ? t('EventsPanel.cancelled') : t('EventsPanel.postponed')}` : ''}</p>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setEditing(e)} aria-label={t('EventsPanel.editLabel', { title: e.title })}>{t('common:edit')}</Button>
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
