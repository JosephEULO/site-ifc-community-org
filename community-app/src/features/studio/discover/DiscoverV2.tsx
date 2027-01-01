/**
 * Discover v2 (Joey's mockup, 2026-11-16): the Featured Right Now carousel, Browse by Category with its explainer
 * panel, and the bottom row (People to Connect With, Active Projects, Upcoming Events). Everything shown is real data
 * handed in by the page; a member's picture is always their own, never a face from the mockup.
 */
import { ShortRole } from '../home/FeaturedMembers';
import { ConnectButton } from '@/features/connections/ConnectButton';
import clsx from 'clsx';
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router';
import type { NearbyMember } from '@/core/community';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { CommunityEvent, Member, MockStill, ProjectPreview } from '@/core/types';
import { DateTile, Icon, inlineSign, scrolledFromStart } from '@/design-system';
import { DateChip, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, StudioPhotoEdit, toneFor, useStudioPhoto, whenLabel, type StudioPhoto } from '../kit';
import { poolPhoto, type StudioPhotoId } from '../photos';
import { MemberPhoto, MiniIcon } from './bits';
import { EventPhotoWithTile } from '../events/EventRow';
import { isModuleOn } from '@/core/api';
import { stageText } from '../terms';
import { fmtList, useT } from '@/core/i18n';

type IconName = Parameters<typeof Icon>[0]['name'];

// Featured Right Now -------------------------------------------------------------------------------------------

export type FeaturedKind = 'project' | 'event' | 'space' | 'casting';
const KIND_POOL = { project: 'project', event: 'event', space: 'space', casting: 'casting' } as const;

export interface FeaturedItem {
  kind: FeaturedKind;
  id: string;
  title: string;
  line: string;
  to: string;
  /** The thing's own picture, when it has one. */
  still?: MockStill;
  /** Where it sits among the items of its kind: the first of each kind gets that kind's photo from the mockup. */
  order: number;
  /** An event's start, for its date box (event_cards switch on). */
  iso?: string;
}

function FeaturedCard({ item }: { item: FeaturedItem }) {
  const photoId: StudioPhotoId = item.order === 0 ? `featured-${item.kind}` : poolPhoto(KIND_POOL[item.kind], item.id);
  const photo = photoOr(item.still, useStudioPhoto(photoId));
  const { t } = useT('studioDiscover');
  return (
    <li className="relative isolate flex min-h-40 w-[16.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-lg border border-line sm:w-[18.5rem]">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/70 to-transparent" />
      {item.kind === 'event' && item.iso && <div className="px-4 pt-4"><DateTile iso={item.iso} size="md" eventId={item.id} /></div>}
      {/* The date sits above the words, not over them, so a long title makes the card taller instead of running under it (LOOK-001). */}
      <div className="mt-auto flex items-end gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="studio-eyebrow text-[11px]">{t(`V2.kinds.${item.kind}`)}</p>
          <h3 className="break-words text-lg font-medium leading-snug">
            <Link to={item.to} className="after:absolute after:inset-0 hover:text-tungsten as-written">{item.title}</Link>
          </h3>
          {item.line && <p className="break-words text-xs text-text/85">{item.line}</p>}
        </div>
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-tungsten text-ink"><Icon name="arrow" className="size-4" /></span>
      </div>
    </li>
  );
}

export function FeaturedNow({ items, className }: { items: FeaturedItem[]; className?: string }) {
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => setEdges({ start: scrolledFromStart(el) <= 4, end: scrolledFromStart(el) + el.clientWidth >= el.scrollWidth - 4 });
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => { el.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); };
  }, [items.length]);
  const { t } = useT('studioDiscover');
  const move = (dir: 1 | -1) => list.current?.scrollBy({ left: dir * inlineSign() * Math.max(240, list.current.clientWidth * 0.8), behavior: 'smooth' });
  const arrow = 'absolute top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border transition disabled:pointer-events-none disabled:opacity-0';
  return (
    <StudioCard aria-labelledby="discover-featured-now" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-featured-now">{t('V2.featuredNow')}</SectionTitle>
      <div className="relative">
        <button type="button" aria-label={t('V2.earlier')} disabled={edges.start} onClick={() => move(-1)} className={clsx(arrow, '-start-2 border-line bg-ink text-text hover:border-tungsten')}>
          <MiniIcon name="chevronLeft" className="size-4" />
        </button>
        <ul ref={list} className="no-scrollbar flex snap-x gap-4 overflow-x-auto scroll-smooth">
          {items.map((i) => <FeaturedCard key={`${i.kind}-${i.id}`} item={i} />)}
        </ul>
        <button type="button" aria-label={t('V2.more')} disabled={edges.end} onClick={() => move(1)} className={clsx(arrow, '-end-2 border-tungsten bg-tungsten text-ink hover:brightness-110')}>
          <MiniIcon name="chevronRight" className="size-4" />
        </button>
      </div>
    </StudioCard>
  );
}

// Browse by Category -------------------------------------------------------------------------------------------

/** How an item's tile leads: an icon, the event's red date tile, a project's poster or a Space's cover. */
export type CategoryLead =
  | { kind: 'icon'; icon: IconName }
  | { kind: 'date'; iso: string; eventId: string }
  | { kind: 'poster'; photo: StudioPhoto }
  | { kind: 'cover'; photo: StudioPhoto };
export interface CategoryItem {
  key: string;
  label: string;
  /** One short line under the label: the project, the length, "Workshop · Online", "42 members". */
  sub?: string;
  /** A pay badge (green when it's paid). */
  badge?: { text: string; paid: boolean };
  lead: CategoryLead;
  to: string;
}
export interface CategoryTile {
  id: string;
  label: string;
  tagline: string;
  icon: IconName;
  description: string;
  photoId: StudioPhotoId;
  to: string;
  browseLabel: string;
  /** What the tiles are ("Open gigs", "Coming up", "Departments"), instead of a bare "Includes:". */
  heading: string;
  /** The count beside it ("23 open", "11 events"), or nothing while it's unknown. */
  count?: string;
  items: CategoryItem[];
  /** How many there are in all, for "+N more" when it's more than the panel shows. */
  total: number;
}

/** At most 6 tiles: 5 and a "+N more" tile when there are more than 6. Fewer when the panel has no room for them. */
const PANEL_CAP = 6;

function ItemLead({ lead }: { lead: CategoryLead }) {
  switch (lead.kind) {
    case 'date': return <DateTile iso={lead.iso} size="sm" eventId={lead.eventId} />;
    case 'poster': return <span className="relative block h-10 w-7 shrink-0 overflow-hidden rounded-[4px]"><PhotoImg photo={lead.photo} /></span>;
    case 'cover': return <span className="relative block h-8 w-10 shrink-0 overflow-hidden rounded-md"><PhotoImg photo={lead.photo} /></span>;
    default: return <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tungsten/15"><Icon name={lead.icon} className="size-[18px] text-tungsten" /></span>;
  }
}

const tileClass = 'flex h-full min-h-[3.25rem] items-center gap-2 rounded-[10px] border border-line bg-surface-2 px-2.5 py-1.5 transition hover:border-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tungsten motion-reduce:transition-none';

/**
 * How many tiles fit, "+N more" included (Joey, Nov 16: the panels keep the height and width they had before). Side by
 * side, the left column sets the panel's height as it always did and the tiles take only the rows that fit beside it;
 * stacked, the list gets the room the old icon row took. Either way a tile that would spill over is left to "+N more".
 */
function useTileFit(left: RefObject<HTMLElement | null>, list: RefObject<HTMLUListElement | null>, max: number, count: number) {
  const [fit, setFit] = useState(max);
  const least = useRef(2);
  const seen = useRef({ count, width: -1, height: -1 });
  // Start again from all of them only when the room or the number of tiles really changes; a reset to the same
  // number is skipped by React and would leave the trimming below stuck.
  useEffect(() => {
    const el = left.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const ul = list.current;
      if (ul) least.current = Math.max(2, getComputedStyle(ul).gridTemplateColumns.split(' ').filter(Boolean).length);
      const was = seen.current;
      seen.current = { ...was, width, height };
      if (was.width >= 0 && (Math.abs(was.width - width) > 0.5 || Math.abs(was.height - height) > 0.5)) setFit(max);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [left, list, max]);
  useLayoutEffect(() => {
    if (seen.current.count !== count) { seen.current = { ...seen.current, count }; setFit(max); return; }
    const ul = list.current;
    if (!ul || fit <= least.current) return;
    if (ul.scrollHeight > ul.clientHeight + 1) setFit(fit - 1);
  });
  return fit;
}

/**
 * The open category's panel (Joey, Nov 16, the before-and-after he approved, at the size it was before): the photo
 * beside the name, description and Browse; on the right a specific heading with the count, and bordered tiles of real
 * content (an event's date tile, a project's poster, a Space's cover and members, a gig's role icon, pay and length, a
 * role and its project, a department and how many people are in it), with "+N more" for the rest.
 */
function CategoryPanel({ tile, id, onClose }: { tile: CategoryTile; id: string; onClose: () => void }) {
  const photo = useStudioPhoto(tile.photoId);
  const close = useRef<HTMLButtonElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const headingId = useId();
  const { t } = useT('studioDiscover');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const total = Math.max(tile.total, tile.items.length);
  const fit = useTileFit(left, list, PANEL_CAP, tile.items.length);
  const over = total > fit;
  const shown = over ? tile.items.slice(0, Math.max(0, fit - 1)) : tile.items.slice(0, fit);
  return (
    <div id={id} role="region" aria-label={tile.label} className="relative grid gap-5 rounded-xl border-2 border-tungsten bg-surface p-4 pe-12 sm:p-5 sm:pe-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)]">
      <div ref={left} className="flex gap-4">
        <div className="relative hidden h-28 w-40 shrink-0 overflow-hidden rounded-lg sm:block">
          <PhotoImg photo={photo} />
          <StudioPhotoEdit id={tile.photoId} label={t('V2.panelPhoto', { label: tile.label })} className="absolute start-1 top-1" />
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:border-e sm:border-line sm:pe-5">
          <h3 className="font-display text-3xl leading-tight">{tile.label}</h3>
          <p className="text-sm leading-relaxed text-text/85">{tile.description}</p>
          <Link to={tile.to} className="mt-auto inline-flex items-center gap-1 self-start text-sm font-medium text-tungsten hover:underline">
            {tile.browseLabel} <Icon name="arrow" className="size-4" />
          </Link>
        </div>
      </div>
      {tile.items.length > 0 && (
        <div className="relative min-w-0 lg:min-h-[6.5rem]">
          <div className="flex min-w-0 flex-col gap-2.5 lg:absolute lg:inset-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p id={headingId} className="text-sm font-semibold text-tungsten">{tile.heading}</p>
              {tile.count && <span className="text-xs text-muted">{tile.count}</span>}
            </div>
            <ul ref={list} aria-labelledby={headingId} className="grid max-h-[12rem] min-h-0 flex-1 auto-rows-max content-start grid-cols-1 gap-2 overflow-hidden min-[480px]:max-h-[7.5rem] min-[480px]:grid-cols-2 sm:grid-cols-3 lg:max-h-none lg:grid-cols-2 xl:grid-cols-3">
              {shown.map((it) => (
                <li key={it.key} className="min-w-0">
                  <Link to={it.to} className={tileClass}>
                    <ItemLead lead={it.lead} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="line-clamp-2 text-[13px] font-semibold leading-tight">{it.label}</span>
                      {(it.sub || it.badge) && (
                        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-tight text-text/75">
                          {/* The separators keep the label, line and badge apart for screen readers. */}
                          {it.sub && <span className="break-words"><span className="sr-only">,</span> {it.sub}</span>}
                          {it.badge && (
                            <span className={clsx('break-words rounded-full px-1.5 text-[11px] font-semibold', it.badge.paid ? 'bg-success/15 text-success' : 'bg-surface text-text/75')}><span className="sr-only">,</span> {it.badge.text}</span>
                          )}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
              {over && (
                <li className="min-w-0">
                  <Link to={tile.to} className={clsx(tileClass, 'justify-center border-dashed text-sm font-semibold text-tungsten')}>
                    {t('V2.moreTile', { count: total - shown.length })} <span className="sr-only">{t('V2.moreIn', { label: tile.label })}</span>
                  </Link>
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
      <button ref={close} type="button" aria-label={t('V2.close', { label: tile.label })} onClick={onClose} className="absolute end-3 top-3 grid size-8 place-items-center rounded-md text-text hover:bg-surface-2">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

/**
 * One category (LOOK-001; owner, Dec 23, 2026: "more visually appealing and lest cartoony"): its own film photo, the one
 * the open panel shows and the team can change, with a gold line icon and the name in the headline face. Dark in every
 * theme, like the page headers.
 */
function CategoryTileButton({ tile, on, panelId, onToggle, buttonRef }: { tile: CategoryTile; on: boolean; panelId: string; onToggle: () => void; buttonRef: (el: HTMLButtonElement | null) => void }) {
  const photo = useStudioPhoto(tile.photoId);
  return (
    <button ref={buttonRef} type="button" data-theme="dark" aria-expanded={on} aria-controls={on ? panelId : undefined} onClick={onToggle}
      className={clsx('group relative isolate flex h-full min-h-36 w-full flex-col justify-end overflow-hidden rounded-xl bg-black p-3.5 text-start text-text ring-inset transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten',
        on ? 'ring-2 ring-tungsten' : 'ring-1 ring-white/10 hover:ring-tungsten/70')}>
      <span aria-hidden className="absolute inset-0 -z-20 brightness-150 transition duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"><PhotoImg photo={photo} /></span>
      <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 from-5% via-black/45 via-45% to-transparent to-80%" />
      <span className="mb-auto grid size-9 place-items-center rounded-full bg-black/55"><Icon name={tile.icon} className="size-5 text-tungsten [stroke-width:1.5]" /></span>
      <span className="title-serif mt-6 break-words font-display text-[1.45rem] leading-[1.1] 2xl:text-[1.3rem]">{tile.label}</span>
      <span className="mt-1 break-words text-xs text-text/85">{tile.tagline}</span>
    </button>
  );
}

export function BrowseByCategory({ tiles, className }: { tiles: CategoryTile[]; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const base = useId();
  const current = tiles.find((x) => x.id === open);
  const panelId = `${base}-panel`;
  const { t } = useT('studioDiscover');
  const tileRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const closePanel = () => {
    const was = open;
    setOpen(null);
    if (was) tileRefs.current[was]?.focus();
  };
  return (
    <section aria-labelledby={`${base}-title`} className={clsx('flex flex-col gap-3', className)}>
      {/* Not shown (Joseph, Dec 22, 2026); kept for screen readers, which use it to name this section. */}
      <h2 id={`${base}-title`} className="sr-only">{t('V2.browseByCategory')}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-8">
        {tiles.map((x) => {
          const on = x.id === open;
          return (
            <li key={x.id}>
              <CategoryTileButton tile={x} on={on} panelId={panelId} onToggle={() => setOpen(on ? null : x.id)} buttonRef={(el) => { tileRefs.current[x.id] = el; }} />
            </li>
          );
        })}
      </ul>
      {current && <CategoryPanel key={current.id} tile={current} id={panelId} onClose={closePanel} />}
    </section>
  );
}

// The bottom row -----------------------------------------------------------------------------------------------

export function PeopleToConnect({ members, title, className, showPlace, id = 'discover-connect' }: { id?: string } & { members: (Member | NearbyMember)[]; title: string; className?: string; /** Each member's city under their role (People Near Me). */ showPlace?: boolean }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby={id} className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id={id} to="/members">{title}</SectionTitle>
      {/* As many columns as fit, at least 6.5rem each, so names and roles wrap whole (Governor 22: at 1280 the card is
          narrow and four columns cut names and broke roles mid-word). Phones keep two across. */}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]">
        {members.map((m) => {
          const primary = rankedRoleLabels(m.roles)[0]?.label;
          return (
            <li key={m.id} className="flex flex-col items-center gap-1 text-center">
              <MemberPhoto member={m} to={`/members/${m.handle}`} className="aspect-square w-full max-w-[6rem] rounded-[22%]" initialsClass="text-2xl" />
              <h3 className="mt-1 w-full break-words text-sm font-medium">{m.displayName}</h3>
              {primary && <p className="w-full break-words text-xs text-text/85"><ShortRole>{primary}</ShortRole></p>}
              {showPlace && <p className="w-full break-words text-xs text-text/75">{m.location.split(',')[0]}</p>}
              {/* Connect while Connections is on (Builder 2, 2026-11-16); otherwise their profile. */}
              <div className="mt-1 flex flex-col items-center gap-1">
                <ConnectButton member={m} className={clsx(smallOutline, 'max-w-full text-center')} fallback={<Link to={`/members/${m.handle}`} className={clsx(smallOutline, 'max-w-full text-center')}>{t('V2.viewProfile')}<span className="sr-only">: {m.displayName}</span></Link>} />
              </div>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

function ProjectRow({ project }: { project: ProjectPreview }) {
  const photo = photoOr(project.still, useStudioPhoto(poolPhoto('activeProject', project.id)));
  const to = `/${project.kind === 'Challenge' ? 'challenges' : 'projects'}/${project.id}`;
  const { t } = useT('studioDiscover');
  const needs = project.lookingFor.length ? t('V2.seeking', { roles: fmtList(project.lookingFor.slice(0, 2)) }) : '';
  return (
    <li className="relative flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <div className="h-14 w-24 shrink-0 overflow-hidden rounded-md"><PhotoImg photo={photo} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 break-words text-sm font-medium"><Link to={to} className="after:absolute after:inset-0 hover:text-tungsten as-written">{project.title}</Link></h3>
          {project.stage && <Pill tone={toneFor(project.stage)}>{stageText(project.stage)}</Pill>}
        </div>
        <p className="break-words text-xs text-text/85">{[project.kind === 'Challenge' ? t('V2.challenge') : '', needs].filter(Boolean).join(' • ') || t('V2.openProject')}</p>
      </div>
      <MiniIcon name="chevronRight" className="size-4 shrink-0 text-tungsten" />
    </li>
  );
}

export function ActiveProjects({ projects, title, className }: { projects: ProjectPreview[]; title?: string; className?: string }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby="discover-active-projects" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-active-projects" to="/projects">{title ?? t('V2.activeProjects')}</SectionTitle>
      <ul className="flex flex-col gap-3">{projects.map((p) => <ProjectRow key={p.id} project={p} />)}</ul>
    </StudioCard>
  );
}

function EventLine({ event }: { event: CommunityEvent }) {
  return (
    <li className="relative flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <DateChip iso={event.startsAt} eventId={event.id} />
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-sm font-medium"><Link to={`/events/${event.id}`} className="after:absolute after:inset-0 hover:text-tungsten as-written">{event.title}</Link></h3>
        <p className="break-words text-xs text-text/85">{[event.location, whenLabel(event.startsAt)].filter(Boolean).join(' • ')}</p>
      </div>
      <MiniIcon name="chevronRight" className="size-4 shrink-0 text-tungsten" />
    </li>
  );
}

/** An event as a picture card (Joey, 2026-11-28: "All Events in Discover show up as cards with images"): its banner or
 *  picture, or a stand-in photo when it has none, with the red date box on the corner and the whole title. */
function EventPictureCard({ event }: { event: CommunityEvent }) {
  const to = `/events/${event.id}`;
  return (
    <li className="relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface-2">
      <EventPhotoWithTile event={event} to={to} place="corner" bare className="h-32" />
      <div className="min-w-0 px-3 pb-3 pt-9">
        <h3 className="break-words text-sm font-medium leading-snug"><Link to={to} className="after:absolute after:inset-0 hover:text-tungsten as-written">{event.title}</Link></h3>
        <p className="break-words text-xs text-text/85">{[event.location, whenLabel(event.startsAt)].filter(Boolean).join(' • ')}</p>
      </div>
    </li>
  );
}

export function EventsSoon({ events, title, className }: { events: CommunityEvent[]; title: string; className?: string }) {
  const cards = isModuleOn('event_cards');
  return (
    <StudioCard aria-labelledby="discover-events-soon" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-events-soon" to="/events">{title}</SectionTitle>
      {cards
        ? <ul data-testid="discover-event-cards" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{events.map((e) => <EventPictureCard key={e.id} event={e} />)}</ul>
        : <ul className="flex flex-col gap-3">{events.map((e) => <EventLine key={e.id} event={e} />)}</ul>}
    </StudioCard>
  );
}
