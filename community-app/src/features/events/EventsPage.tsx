import { useQuery } from '@tanstack/react-query';
import { getEvents } from '@/core/api/mockApi';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { eventDate } from '@/core/format';
import { Card, MockBadge, PageHeader, Pill, Reveal, Skeleton } from '@/design-system';

export function EventsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  return (
    <div>
      <PageHeader eyebrow="Gather" title="Events and workshops" actions={<MockBadge>RSVP arrives in Phase 2</MockBadge>}>
        Workshops, screenings, mixers and Rough Cuts nights, online and across NY, NJ and Philadelphia.
      </PageHeader>
      <ul className="flex flex-col gap-4">
        {isLoading && [0, 1].map((i) => <li key={i}><Skeleton className="h-28" /></li>)}
        {data?.map((e, i) => {
          const d = eventDate(e.startsAt);
          return (
            <li key={e.id}>
              <Reveal index={i}>
                <Card className="flex gap-5 p-5">
                  <span className="grid w-16 shrink-0 place-items-center rounded-[var(--radius-card)] border border-line py-2 text-center leading-tight">
                    <span className="text-xs uppercase text-tungsten">{d.month}</span>
                    <span className="font-display text-2xl">{d.day}</span>
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={e.spaceId === LAB_SPACE_ID ? 'lab' : 'neutral'}>{e.kind}</Pill>
                      {e.spaceId === LAB_SPACE_ID && <span className="text-xs text-projector">Lab members</span>}
                    </div>
                    <h2 className="mt-2 font-display text-2xl">{e.title}</h2>
                    <p className="mt-1 text-sm text-muted">{d.full} · {e.location}</p>
                    <p className="mt-2 text-sm text-text/85">{e.summary}</p>
                  </div>
                </Card>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
