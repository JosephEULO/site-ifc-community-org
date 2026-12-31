import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { CommunityEvent } from '@/core/types';
import { Avatar, Icon } from '@/design-system';
import { useOnline } from '@/features/community/OnlinePresence';
import { DateChip, goldButton, PhotoImg, Pill, SectionTitle, StudioCard, StudioPhotoEdit, useStudioPhoto, whenLabel } from '../kit';
import { useHomeMembers } from './FeaturedMembers';
import { useHomeModules } from './useHomeModules';
import { fmtNumber, useT } from '@/core/i18n';

const SHOWN_ONLINE = 4;

/**
 * "Members Online · N": who else is here right now, from the site's presence (members who switched off
 * "Show when I'm online" never appear). Members only, and only while someone else is online.
 */
export function MembersOnline() {
  const { viewer } = useViewer();
  const ids = useOnline((s) => s.ids);
  const { t } = useT('studio');
  const { data } = useHomeMembers();
  if (!viewer.member || !data) return null;
  const online = data.filter((m) => ids.has(m.id) && m.id !== viewer.member?.id);
  if (online.length === 0) return null;
  const extra = online.length - SHOWN_ONLINE;
  return (
    <StudioCard aria-labelledby="home-online" className="p-4">
      <h2 id="home-online" className="font-display text-[1.6rem] leading-tight">
        {t('Rail.membersOnline')} <span className="font-sans text-base text-tungsten">· {fmtNumber(online.length)}</span>
      </h2>
      <ul className="mt-3 flex items-center gap-2">
        {online.slice(0, SHOWN_ONLINE).map((m) => (
          <li key={m.id}>
            <Link to={`/members/${m.handle}`} title={m.displayName} className="relative block rounded-[22%]">
              <Avatar member={m} size="row" onlineDot={false} />
              <span className="absolute -bottom-0.5 -end-0.5 block size-3 rounded-full bg-success ring-2 ring-surface" aria-hidden />
              <span className="sr-only">{m.displayName}</span>
            </Link>
          </li>
        ))}
        {extra > 0 && (
          <li>
            <Link to="/members" className="grid size-14 place-items-center rounded-[22%] border border-line bg-surface-2 text-sm font-medium hover:border-tungsten">
              +{fmtNumber(extra)}<span className="sr-only">{t('Rail.moreOnline')}</span>
            </Link>
          </li>
        )}
      </ul>
    </StudioCard>
  );
}

/** One upcoming event, as in Joey's mockup (2026-11-15): date tile, name, place and time, a chevron; no picture. */
function EventRow({ event }: { event: CommunityEvent }) {
  const { t } = useT('studio');
  return (
    <li className="border-t border-line first:border-t-0 first:[&>a]:pt-0 last:[&>a]:pb-0">
      <Link to={`/events/${event.id}`} className="group flex items-center gap-3 py-3">
        <DateChip iso={event.startsAt} eventId={event.id} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-semibold leading-snug group-hover:text-tungsten as-written">{event.title}</span>
          <span className="mt-0.5 block break-words text-xs text-text/90">{event.location}</span>
          <span className="block text-xs text-text/90">{whenLabel(event.startsAt)}</span>
          {event.status === 'postponed' && <Pill tone="rose" className="mt-1">{t('Rail.postponed')}</Pill>}
        </span>
        <Icon name="chevron" className="size-5 shrink-0 -rotate-90 text-tungsten rtl:rotate-90" />
      </Link>
    </li>
  );
}

/** The next three events that haven't started and aren't cancelled. Hidden when the Events module is off. */
export function UpcomingEvents() {
  const modules = useHomeModules();
  const on = modules.has('events');
  const { t } = useT('studio');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents, enabled: on });
  if (!on) return null;
  const now = Date.now();
  const next = (data ?? []).filter((e) => Date.parse(e.startsAt) > now && e.status !== 'cancelled')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  return (
    <StudioCard aria-labelledby="home-events" className="p-4">
      <SectionTitle id="home-events" to="/events" linkLabel={t('Rail.viewAllCaps')} className="mb-3">{t('Rail.upcoming')}</SectionTitle>
      {!data ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface-2" />
      ) : next.length === 0 ? (
        <p className="text-sm text-muted">{t('Rail.noEvents')}</p>
      ) : (
        <ul className="flex flex-col">{next.map((e) => <EventRow key={e.id} event={e} />)}</ul>
      )}
    </StudioCard>
  );
}

/** The Indie Film Lab promo card (photo replaceable by the Super Admin). */
export function LabCard() {
  const modules = useHomeModules();
  const photo = useStudioPhoto('lab-card');
  const { t } = useT('studio');
  if (!modules.has('lab')) return null;
  return (
    <StudioCard aria-labelledby="home-lab" className="relative isolate flex min-h-[360px] flex-col overflow-hidden border-tungsten/40 p-6">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/90 via-ink/40 to-ink/85" />
      <StudioPhotoEdit id="lab-card" label={t('Rail.labPhoto')} className="absolute end-3 top-3" />
      <h2 id="home-lab" className="font-display text-[2.1rem] leading-tight">{t('Rail.labTitle')}</h2>
      <p className="mt-1 text-[15px] text-text">{t('Rail.labTag')}</p>
      <p className="mt-1 max-w-[15rem] text-[15px] leading-snug text-text">{t('Rail.labLine')}</p>
      <Link to="/lab" className={`${goldButton} mt-auto self-start`}>{t('Rail.enterLab')} <Icon name="arrow" className="size-4" /></Link>
    </StudioCard>
  );
}
