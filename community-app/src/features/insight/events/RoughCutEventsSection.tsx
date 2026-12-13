/** The events at the top of the Rough Cuts page (switch rough_cut_events): one card each, soonest first. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { listEvents, type RoughCutEvent } from '@/core/roughCutEvents';
import { Avatar, Button, DateTile, Still } from '@/design-system';
import { EventDialog } from './EventDialog';
import { EntryStatusPill, EventStatusPill, eventCoverStill, whenText } from './parts';

export function EventCard({ event: e }: { event: RoughCutEvent }) {
  const { t } = useT('insight');
  return (
    <Link to={`/rough-cuts/events/${e.id}`} className="flex h-full flex-col overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      {/* The cover the Super Admin uploaded (Joey, 2026-11-28); an event without one keeps the card as it was. */}
      {e.cover && <Still still={eventCoverStill(e)} decorative className="aspect-[16/9] w-full" />}
      <div className="flex flex-1 gap-4 p-4">
        <DateTile iso={e.startsAt} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-1.5"><EventStatusPill event={e} />{e.myEntry && <EntryStatusPill status={e.myEntry.status} />}</div>
          <p className="font-display text-xl leading-tight">{e.title}</p>
          <p className="text-sm text-muted">{whenText(e.startsAt)}{e.place ? ` · ${e.place}` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            {e.lineupPeople.length > 0 && <span className="flex -space-x-2">{e.lineupPeople.map((p) => <Avatar key={p.id} member={p} size="sm" onlineDot={false} />)}</span>}
            <span className="text-xs text-muted">{t('RoughCutEvents.inLineup', { n: e.approvedCount, slots: e.slots })}</span>
            {e.waitingCount ? <span className="text-xs font-semibold text-tungsten">{t('RoughCutEvents.waitingCount', { count: e.waitingCount })}</span> : null}
          </div>
        </div>
      </div>
    </Link>
  );
}

export function RoughCutEventsSection() {
  const { viewer } = useViewer();
  const { t } = useT('insight');
  const version = useSession((s) => s.storeVersion);
  const admin = isSuperAdmin(viewer);
  const on = isModuleOn('rough_cut_events');
  const [archived, setArchived] = useState(false);
  const [making, setMaking] = useState(false);
  const { data = [] } = useQuery({ queryKey: ['rough-cut-events', viewer.member?.id, archived, version], queryFn: () => listEvents(viewer, archived), enabled: on || admin });
  if (!on && !admin) return null;
  if (!admin && !data.length) return null;
  return (
    <section aria-labelledby="rough-cut-events-title" className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="rough-cut-events-title" className="font-display text-2xl">{archived ? t('RoughCutEvents.archivedTitle') : t('RoughCutEvents.title')}</h2>
          {admin && !on && <p className="mt-1 text-sm text-muted">{t('RoughCutEvents.offForMembers')}</p>}
        </div>
        {admin && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={() => setArchived((a) => !a)}>{archived ? t('RoughCutEvents.showCurrent') : t('RoughCutEvents.showArchived')}</Button>
            <Button type="button" onClick={() => setMaking(true)}>{t('RoughCutEvents.create')}</Button>
          </div>
        )}
      </div>
      {data.length ? (
        <ul className="mt-3 grid gap-4 lg:grid-cols-2">{data.map((e) => <li key={e.id}><EventCard event={e} /></li>)}</ul>
      ) : <p className="mt-3 text-sm text-muted">{archived ? t('RoughCutEvents.noArchived') : t('RoughCutEvents.none')}</p>}
      {making && <EventDialog onClose={() => setMaking(false)} />}
    </section>
  );
}
