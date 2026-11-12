import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { eventFallback, getEvents, getSpaceById, setEventPicture } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canEditEventPictures, canManageCommunityContent, canManageEvent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import { EventFormDialog } from './EventFormDialog';
import { RichText } from '@/features/richtext';
import { PictureEditButton } from '../media/PictureEditor';
import { HeroBanner } from '../hero/HeroBanner';
import { HeroSlidesButton } from '../hero/HeroSlidesEditor';
import { isSuperAdmin } from '@/core/permissions';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { eventDate } from '@/core/format';
import { Avatar, Button, Card, MockBadge, PageHeader, Pill, Reveal, Skeleton } from '@/design-system';

export function EventsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CommunityEvent | null>(null);
  return (
    <div>
      <PageHeader eyebrow="Gather" title="Events & Workshops" actions={<div className="flex flex-wrap items-center gap-3"><MockBadge>RSVP arrives in Phase 2</MockBadge>{canManageCommunityContent(viewer) && <Button type="button" onClick={() => setCreating(true)}>Create an event</Button>}</div>}>
        Workshops, screenings, mixers and Rough Cuts nights, online and across NY, NJ and Philadelphia.
      </PageHeader>
      <ul className="flex flex-col gap-4">
        {isLoading && [0, 1].map((i) => <li key={i}><Skeleton className="h-28" /></li>)}
        {data?.map((e, i) => {
          const d = eventDate(e.startsAt);
          const space = e.spaceId ? getSpaceById(e.spaceId) : undefined;
          const canManage = canEditEventPictures(viewer, e, space);
          const fallback = eventFallback(e);
          const banner = e.banner ?? fallback;
          const image = e.image ?? fallback;
          return (
            <li key={e.id}>
              <Reveal index={i}>
                <Card className="overflow-hidden">
                  <HeroBanner banner={banner} hero={e.hero} label={e.title} compact showAdminNotes={isSuperAdmin(viewer)} decorative className="h-24 sm:h-28">
                    {canManage && (
                      <div className="absolute right-3 top-3 z-30 flex flex-wrap justify-end gap-2">
                        <PictureEditButton slot="banner" trigger="overlay" ownerLabel={`${e.title}’s`} current={banner} onSave={async (p) => refresh(await setEventPicture(viewer, e.id, 'banner', p))} />
                        <HeroSlidesButton owner={{ kind: 'event', id: e.id }} ownerLabel={`${e.title}’s`} banner={banner} onChanged={refresh} />
                        <PictureEditButton slot="avatar" trigger="overlay" ownerLabel={`${e.title}’s`} initials={e.title.slice(0, 2)} current={image} shape="square" onSave={async (p) => refresh(await setEventPicture(viewer, e.id, 'avatar', p))} />
                      </div>
                    )}
                  </HeroBanner>
                  <div className="flex gap-5 p-5">
                    <div className="flex shrink-0 flex-col items-center gap-3">
                      <Avatar member={{ displayName: e.title, avatar: image }} size="lg" shape="square" className="-mt-14 ring-4 ring-surface" />
                      <span className="grid w-16 place-items-center rounded-[var(--radius-card)] border border-line py-2 text-center leading-tight">
                        <span className="text-xs uppercase text-tungsten">{d.month}</span>
                        <span className="font-display text-2xl">{d.day}</span>
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={e.spaceId === LAB_SPACE_ID ? 'lab' : 'neutral'}>{e.kind}</Pill>
                        {e.status === 'cancelled' && <Pill className="border-danger/60 text-danger">Cancelled</Pill>}
                        {e.status === 'postponed' && <Pill tone="tungsten">Postponed</Pill>}
                        {e.spaceId === LAB_SPACE_ID && <span className="text-xs text-projector">Lab members</span>}
                      </div>
                      <h2 className="mt-2 font-display text-2xl">{e.title}</h2>
                      <p className="mt-1 text-sm text-muted">{d.full} · {e.location}</p>
                      <p className="mt-2 text-sm text-text/85">{e.summary}</p>
                      {e.description && <RichText text={e.description} size="sm" className="mt-3 text-text/85" />}
                      {canManageEvent(viewer, e, space) && <Button type="button" variant="ghost" className="mt-3 px-3 py-1.5" onClick={() => setEditing(e)}>Edit event<span className="sr-only">: {e.title}</span></Button>}
                    </div>
                  </div>
                </Card>
              </Reveal>
            </li>
          );
        })}
      </ul>
      {creating && <EventFormDialog onClose={() => setCreating(false)} />}
      {editing && <EventFormDialog event={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
