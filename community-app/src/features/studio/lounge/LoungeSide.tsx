/**
 * The Lounge's right-hand column (Joey's Lounge mockup): who is online, community highlights, upcoming activities and
 * the Indie Film Lab card. Every card shows real data only and disappears when it has nothing to show.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getEvents, getProjects, isModuleOn } from '@/core/api';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { useViewer } from '@/core/auth/useViewer';
import { visibleModules } from '@/core/modules/registry';
import type { CommunityEvent, MockStill, ProjectPreview } from '@/core/types';
import { Avatar, DateTile, Icon } from '@/design-system';
import { useOnline } from '@/features/community/OnlinePresence';
import { DateChip, outlineButton, PhotoImg, photoOr, SectionTitle, StudioCard, StudioPhotoEdit, useStudioPhoto, whenLabel } from '../kit';
import { poolPhoto } from '../photos';
import { nextEvents } from '../events/eventFilters';
import { LineIcon } from '../events/icons';
import { pickMembers, useMembersById } from '@/core/members/useMembersById';
import { kindText, stageText } from '../terms';
import { fmtDate, fmtList, fmtNumber, useT } from '@/core/i18n';
import { useChapterSite } from '@/features/chapters/ChapterSite';

const SHOWN_ONLINE = 5;

/** Online now: members only, from the site's live presence (the same list that draws the green dots). */
function OnlineNow({ canSeeDirectory }: { canSeeDirectory: boolean }) {
  const ids = useOnline((s) => s.ids);
  const online = [...ids];
  const people = pickMembers(useMembersById(online), online);
  const { t } = useT('studioLounge');
  if (people.length === 0) return null;
  const extra = people.length - SHOWN_ONLINE;
  return (
    <StudioCard aria-labelledby="lounge-online" className="p-4 sm:p-5">
      <SectionTitle id="lounge-online" to={canSeeDirectory ? '/members' : undefined}>{t('Side.online', { n: fmtNumber(people.length) })}</SectionTitle>
      <ul className="mt-3 flex flex-wrap items-center gap-2" aria-label={t('Side.onlineList')}>
        {people.slice(0, SHOWN_ONLINE).map((m) => (
          <li key={m.id}>
            <Link to={`/members/${m.handle}`} className="relative block rounded-[22%]" title={m.displayName}>
              <Avatar member={m} size="md" className="ring-2 ring-tungsten/70" onlineDot={false} />
              <span aria-hidden className="absolute -bottom-0.5 -end-0.5 block size-3 rounded-full bg-success ring-2 ring-surface" />
              <span className="sr-only">{t('Side.isOnline', { name: m.displayName })}</span>
            </Link>
          </li>
        ))}
        {extra > 0 && <li className="grid size-11 place-items-center rounded-[22%] border border-line bg-surface-2 text-sm font-medium" aria-label={t('Side.andMore', { count: extra })}>+{fmtNumber(extra)}</li>}
      </ul>
    </StudioCard>
  );
}

interface Highlight { key: string; to: string; title: string; line: string }

/** The thing's own picture when it has one, otherwise a Studio pool photo. */
function HighlightThumb({ still, pool, id }: { still?: MockStill; pool: 'event' | 'project' | 'learning'; id: string }) {
  const fallback = useStudioPhoto(poolPhoto(pool, id));
  return <PhotoImg photo={photoOr(still, fallback)} />;
}

function HighlightRow({ h, pool, still, iso }: { h: Highlight; pool: 'event' | 'project' | 'learning'; still?: MockStill; /** An event's start: its date box beside the picture (event_cards). */ iso?: string }) {
  return (
    <li className="relative flex items-center gap-3 border-t border-line py-3 first:border-t-0 first:pt-0">
      {iso && isModuleOn('event_cards') && <DateTile iso={iso} size="md" eventId={h.key} />}
      <span className="h-12 w-20 shrink-0 overflow-hidden rounded-md border border-line"><HighlightThumb still={still} pool={pool} id={h.key} /></span>
      <span className="min-w-0 flex-1">
        <Link to={h.to} className="block break-words text-[15px] font-semibold after:absolute after:inset-0 after:content-[''] hover:text-tungsten focus-visible:outline-none focus-visible:underline">{h.title}</Link>
        <span className="block break-words text-[13px] text-text/85">{h.line}</span>
      </span>
      <Icon name="arrow" className="size-4 shrink-0 text-tungsten" />
    </li>
  );
}

const shortDay = (iso: string) => fmtDate(iso, { weekday: 'short', month: 'short', day: 'numeric' });

/** The next Rough Cuts event, the newest project looking for people, and the next Lab event. */
function CommunityHighlights({ events, projects, labOn }: { events: CommunityEvent[]; projects: ProjectPreview[]; labOn: boolean }) {
  const upcoming = nextEvents(events);
  const roughCuts = upcoming.find((e) => e.kind === 'Rough Cuts');
  const seeking = [...projects].reverse().find((p) => p.kind === 'Project' && p.status !== 'closed' && p.lookingFor.length > 0);
  const lab = labOn ? upcoming.find((e) => e.spaceId === LAB_SPACE_ID && e.id !== roughCuts?.id) : undefined;
  const { t } = useT('studioLounge');
  if (!roughCuts && !seeking && !lab) return null;
  return (
    <StudioCard aria-labelledby="lounge-highlights" className="p-4 sm:p-5">
      <SectionTitle id="lounge-highlights">{t('Side.highlights')}</SectionTitle>
      <ul className="mt-3">
        {roughCuts && <HighlightRow pool="event" iso={roughCuts.startsAt} still={roughCuts.banner?.src ? roughCuts.banner : roughCuts.image} h={{ key: roughCuts.id, to: `/events/${roughCuts.id}`, title: roughCuts.title, line: `${shortDay(roughCuts.startsAt)} · ${roughCuts.location}` }} />}
        {seeking && <HighlightRow pool="project" still={seeking.still} h={{ key: seeking.id, to: `/projects/${seeking.id}`, title: t('Side.project', { title: seeking.title }), line: `${stageText(seeking.stage)} · ${t('Side.seeking', { roles: fmtList(seeking.lookingFor.slice(0, 2)) })}` }} />}
        {lab && <HighlightRow pool="learning" iso={lab.startsAt} still={lab.banner?.src ? lab.banner : lab.image} h={{ key: lab.id, to: `/events/${lab.id}`, title: t('Side.lab', { title: lab.title }), line: `${shortDay(lab.startsAt)} · ${kindText(lab.kind)}` }} />}
      </ul>
    </StudioCard>
  );
}

function UpcomingActivities({ events }: { events: CommunityEvent[] }) {
  const next = nextEvents(events).slice(0, 3);
  const { t } = useT('studioLounge');
  if (!next.length) return null;
  return (
    <StudioCard aria-labelledby="lounge-upcoming" className="p-4 sm:p-5">
      <SectionTitle id="lounge-upcoming" to="/events">{t('Side.upcoming')}</SectionTitle>
      <ul className="mt-3" aria-label={t('Side.upcomingList')}>
        {next.map((e) => (
          <li key={e.id} className="relative flex items-center gap-3 border-t border-line py-3 first:border-t-0 first:pt-0">
            <DateChip iso={e.startsAt} eventId={e.id} />
            <span className="min-w-0 flex-1">
              <Link to={`/events/${e.id}`} className="block text-[15px] font-semibold leading-snug after:absolute after:inset-0 after:content-[''] hover:text-tungsten focus-visible:outline-none focus-visible:underline as-written">{e.title}</Link>
              <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-text/85"><LineIcon name="pin" className="size-3.5 shrink-0" /><span className="break-words">{e.location}</span></span>
              <span className="flex items-center gap-1.5 text-[13px] text-text/85"><LineIcon name="clock" className="size-3.5" />{whenLabel(e.startsAt)}</span>
            </span>
            <Icon name="arrow" className="size-4 shrink-0 text-tungsten" />
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

function LabCard() {
  const photo = useStudioPhoto('lab-card-wide');
  const { t } = useT('studioLounge');
  return (
    <StudioCard aria-labelledby="lounge-lab" className="relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-l rtl:bg-gradient-to-r from-ink via-ink/80 to-ink/20" />
      <div className="flex min-h-[190px] flex-col items-center justify-center gap-3 p-6 text-center sm:items-end sm:pe-8">
        <div className="flex flex-col items-center gap-2">
          <h2 id="lounge-lab" className="text-2xl font-medium tracking-[0.22em]">{t('Side.labTitle')}</h2>
          <p className="text-[15px] text-text/85">{t('Side.labTag')}</p>
          <Link to="/lab" className={`${outlineButton} mt-2`}>{t('Side.enterLab')} <Icon name="arrow" className="size-4" /></Link>
        </div>
      </div>
      <StudioPhotoEdit id="lab-card-wide" label={t('Side.labPhoto')} className="absolute start-3 top-3" />
    </StudioCard>
  );
}

export function LoungeSide() {
  const { viewer } = useViewer();
  const site = useChapterSite();
  const modules = visibleModules(viewer, site.slug ? site.chapter : null);
  const on = (id: string) => modules.some((m) => m.id === id);
  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const eventsOn = on('events');
  const { t } = useT('studioLounge');
  const shownEvents = eventsOn ? events : [];
  return (
    <aside aria-label={t('Side.aside')} className="flex flex-col gap-5">
      {viewer.member && <OnlineNow canSeeDirectory={on('members')} />}
      <CommunityHighlights events={shownEvents} projects={on('projects') ? projects : []} labOn={on('lab')} />
      <UpcomingActivities events={shownEvents} />
      {on('lab') && <LabCard />}
    </aside>
  );
}
