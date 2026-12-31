import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useSpaceText } from '@/features/spaces/greenRoomText';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getEvents, getMembers, leaveSpace, spaceMemberCount } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { formatCount } from '@/core/format';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import {
  cleanTopics, FEATURED_LIMIT, getMySpaceInvites, requestSpace, respondSpaceInvite, saveFeaturedSpaces, TOPIC_LIMIT,
  type OpenVisibility, type SpaceDirEntry, type SpaceInviteView, type SpaceRequest, type SpaceRequestInput,
} from '@/core/spacesDir';
import type { Space } from '@/core/types';
import { Avatar, DateTile, Icon, Still, inlineSign } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { CreateSpaceDialog } from '@/features/admin/CreateSpaceDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { JoinButton } from '@/features/spaces/JoinButton';
import { spaceKindLabel, spacePath, visibilityExplainer, visibilityLabel } from '@/features/spaces/SpacesPage';
import { GreenRoomCover, showsGreenRoomCover } from '@/features/spaces/GreenRoomCover';
import { goldButton, SectionTitle, smallOutline, StudioCard } from '../kit';
import { fmtDateTime, useT } from '@/core/i18n';

export interface DirSpace extends Space { dir?: SpaceDirEntry }

/** The Film Challenges Space links to Challenges (Joey, 2026-11-16). */
const challengesLink = (s: Space) => (s.slug === 'film-challenges' ? '/challenges' : null);

function Faces({ space }: { space: DirSpace }) {
  const faces = space.dir?.faces ?? [];
  const { t } = useT('studioSpaces');
  return (
    <p className="flex items-center gap-2 text-sm text-text/85">
      {faces.length > 0 && (
        <span className="flex -space-x-2" aria-hidden>
          {faces.map((f) => <Avatar key={f.id} member={f} size="sm" className="size-7 ring-2 ring-surface" />)}
        </span>
      )}
      {t('Parts.members', { count: spaceMemberCount(space), n: formatCount(spaceMemberCount(space)) })}
    </p>
  );
}

function LockBadge({ space }: { space: Space }) {
  const { t } = useT('studioSpaces');
  // A Green Room's card says so (Joey, 2026-12-14), where other Rooms show no kind.
  if (space.greenRoom) {
    const kind = spaceKindLabel(space);
    return (
      <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">
        <Icon name={kind.icon} className="size-3.5" />{kind.text}
      </span>
    );
  }
  if (space.visibility !== 'private') return null;
  return (
    <span className="absolute end-2 top-2 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2 py-0.5 text-xs text-text">
      <Icon name="lock" className="size-3.5" />{t('Parts.private')}
    </span>
  );
}

function FeatureToggle({ space, featured, featuredIds }: { space: DirSpace; featured: boolean; featuredIds: string[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { t } = useT('studioSpaces');
  if (!canModerate(viewer) || space.slug === 'lab' || space.id === 'space-collective' || space.slug === 'lounge') return null;
  const toggle = async () => {
    setBusy(true);
    const next = featured ? featuredIds.filter((id) => id !== space.id) : [...featuredIds, space.id];
    const r = await saveFeaturedSpaces(viewer, next);
    setBusy(false);
    if (!r.ok) return setError(r.errors[0] ?? t('Parts.failed'));
    setError(null);
    await qc.invalidateQueries();
  };
  return (
    <div className="shrink-0 text-xs">
      <button type="button" className={tightOutline} disabled={busy || (!featured && featuredIds.length >= FEATURED_LIMIT)} onClick={() => void toggle()}>
        {featured ? t('Parts.unfeature') : t('Parts.feature')}<span className="sr-only">: {space.name}</span>
      </button>
      {error && <p role="alert" className="mt-1 max-w-48 text-danger">{error}</p>}
    </div>
  );
}

/** A small button on a Room card, a little tighter than the kit's so two fit side by side on a narrow card. */
// Swap the kit's px-3 rather than add px-2 beside it: without tailwind-merge, px-3 would still win.
const tightOutline = clsx(smallOutline.replace('px-3', 'px-1.5'), 'whitespace-nowrap tracking-tight');

/**
 * The Room card's small buttons (See Challenges, Feature / Unfeature) sit together on one line
 * (Joey, 2026-11-29): next to Join Room when there's room, otherwise as one row under it. They only
 * stack if a longer language can't fit both on the card at all, rather than spill off it.
 */
function SmallActions({ space, challenges, featured, featuredIds }: { space: DirSpace; challenges: string | null; featured: boolean; featuredIds: string[] }) {
  const { t } = useT('studioSpaces');
  return (
    <div className="flex flex-wrap items-start gap-1 empty:hidden">
      {challenges && <Link to={challenges} className={clsx(tightOutline, 'shrink-0')}>{t('Parts.seeChallenges')}</Link>}
      <FeatureToggle space={space} featured={featured} featuredIds={featuredIds} />
    </div>
  );
}

export function SpaceCard({ space, layout = 'grid', featuredIds }: { space: DirSpace; layout?: 'grid' | 'list'; featuredIds: string[] }) {
  const featured = space.dir?.featuredRank != null;
  const topics = space.dir?.topics ?? [];
  const challenges = challengesLink(space);
  const text = useSpaceText();
  if (layout === 'list') {
    return (
      <li>
        <StudioCard as="article" className="flex gap-4 p-3">
          <Link to={spacePath(space)} className="relative block w-32 shrink-0 overflow-hidden rounded-lg sm:w-40" tabIndex={-1} aria-hidden>
            <Still still={space.cover} className="aspect-[16/10] h-full" decorative>{showsGreenRoomCover(space) && <GreenRoomCover compact />}</Still>
            <LockBadge space={space} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h3 className="font-display text-xl leading-tight"><Link to={spacePath(space)} className="hover:text-tungsten">{text.title(space)}</Link></h3>
            <p className="line-clamp-2 text-sm text-text/85">{text.tagline(space)}</p>
            {topics.length > 0 && <TopicPills topics={topics} name={space.name} />}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <Faces space={space} />
              <div className="flex flex-wrap items-center gap-2">
                <SmallActions space={space} challenges={challenges} featured={featured} featuredIds={featuredIds} />
                <JoinButton space={space} compact />
              </div>
            </div>
          </div>
        </StudioCard>
      </li>
    );
  }
  return (
    <li>
      <StudioCard as="article" className="flex h-full flex-col overflow-hidden">
        <Link to={spacePath(space)} className="relative block" tabIndex={-1} aria-hidden>
          <Still still={space.cover} className="aspect-[16/8]" decorative>{showsGreenRoomCover(space) && <GreenRoomCover compact />}</Still>
          <LockBadge space={space} />
        </Link>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="font-display text-xl leading-tight"><Link to={spacePath(space)} className="hover:text-tungsten">{text.title(space)}</Link></h3>
          <p className="line-clamp-2 text-sm text-text/85">{text.tagline(space)}</p>
          {topics.length > 0 && <TopicPills topics={topics.slice(0, 3)} name={space.name} />}
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <Faces space={space} />
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
              <JoinButton space={space} compact />
              <SmallActions space={space} challenges={challenges} featured={featured} featuredIds={featuredIds} />
            </div>
          </div>
        </div>
      </StudioCard>
    </li>
  );
}

function TopicPills({ topics, name }: { topics: string[]; name: string }) {
  const { t } = useT('studioSpaces');
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t('Parts.topicsOf', { name })}>
      {topics.map((x) => <li key={x} className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs">{x}</li>)}
    </ul>
  );
}

/** Featured Spaces: the staff's picks, in order, scrolled sideways (Joey's mockup 07). */
export function FeaturedSpaces({ spaces }: { spaces: DirSpace[] }) {
  const rail = useRef<HTMLUListElement>(null);
  const { t } = useT('studioSpaces');
  if (!spaces.length) return null;
  const scroll = (dir: 1 | -1) => rail.current?.scrollBy?.({ left: dir * 280 * inlineSign(), behavior: 'smooth' });
  return (
    <section aria-labelledby="spaces-featured" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle id="spaces-featured">{t('Parts.featured')}</SectionTitle>
        {spaces.length > 3 && (
          <div className="flex gap-2">
            <button type="button" className="grid size-8 place-items-center rounded-full border border-line hover:border-tungsten" aria-label={t('Parts.earlier')} onClick={() => scroll(-1)}><Icon name="chevron" className="size-4 rotate-90 rtl:-rotate-90" /></button>
            <button type="button" className="grid size-8 place-items-center rounded-full border border-tungsten text-tungsten" aria-label={t('Parts.more')} onClick={() => scroll(1)}><Icon name="chevron" className="size-4 -rotate-90 rtl:rotate-90" /></button>
          </div>
        )}
      </div>
      <ul ref={rail} className="no-scrollbar flex snap-x gap-4 overflow-x-auto pb-1">
        {spaces.map((s, i) => (
          <li key={s.id} className="w-64 shrink-0 snap-start">
            <StudioCard as="article" className={clsx('flex h-full flex-col overflow-hidden', i === 0 && 'border-tungsten')}>
              <Link to={spacePath(s)} className="relative block" tabIndex={-1} aria-hidden>
                <Still still={s.cover} className="aspect-[16/9]" decorative />
                <LockBadge space={s} />
              </Link>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <h3 className="font-display text-lg leading-tight"><Link to={spacePath(s)} className="hover:text-tungsten as-written">{s.name}</Link></h3>
                <p className="line-clamp-2 text-sm text-text/85 as-written">{s.tagline}</p>
                <div className="mt-auto pt-1"><Faces space={s} /></div>
              </div>
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Create a Space: the Super Admin makes one directly; members ask the team with Request a Space (Joey, 2026-11-16). */
export function CreateSpaceButton() {
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  const { t } = useT('studioSpaces');
  const { data: members = [] } = useQuery({ queryKey: ['members-for-space', viewer.member?.id], queryFn: () => getMembers({}, viewer), enabled: open && isSuperAdmin(viewer) });
  if (!viewer.member) return <Link to="/join" className={clsx(goldButton, 'w-full py-3 text-base')}><Icon name="plus" className="size-5" />{t('Parts.joinToCreate')}</Link>;
  const admin = isSuperAdmin(viewer);
  return (
    <>
      <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setOpen(true)}>
        <Icon name="plus" className="size-5" />{admin ? t('Parts.create') : t('Parts.request')}
      </button>
      {open && (admin
        ? <CreateSpaceDialog allMembers={members.filter((m) => !m.isAi)} onClose={() => setOpen(false)} />
        : <RequestSpaceDialog onClose={() => setOpen(false)} />)}
    </>
  );
}

const VISIBILITIES: OpenVisibility[] = ['public', 'members', 'private'];

export function RequestSpaceDialog({ onClose }: { onClose: () => void }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const [input, setInput] = useState<SpaceRequestInput>({ name: '', tagline: '', description: '', visibility: 'members', topics: [], reason: '' });
  const [topicText, setTopicText] = useState('');
  const set = <K extends keyof SpaceRequestInput>(k: K, v: SpaceRequestInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => requestSpace(viewer, { ...input, topics: cleanTopics(topicText.split(',')) }), () => { onClose(); navigate('/spaces/requests'); });
  const visId = useId();
  const { t } = useT('studioSpaces');
  return (
    <AdminDialog title={t('Parts.request')} description={t('Request.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>{t('Request.name')}<input value={input.name} maxLength={60} onChange={(e) => set('name', e.target.value)} className={inputClass} required /></label>
        <label className={labelClass}>{t('Request.tagline')}<input value={input.tagline} maxLength={120} onChange={(e) => set('tagline', e.target.value)} className={inputClass} placeholder={t('Request.taglinePlaceholder')} required /></label>
        <label className={labelClass}>{t('Request.purpose')}<textarea value={input.description} rows={4} maxLength={1800} onChange={(e) => set('description', e.target.value)} className={inputClass} required /></label>
        <fieldset className={labelClass}>
          <legend id={visId} className="mb-1.5">{t('Request.who')}</legend>
          <div className="flex flex-col gap-2 normal-case tracking-normal">
            {VISIBILITIES.map((v) => (
              <label key={v} className="flex items-start gap-2 text-sm font-normal text-text">
                <input type="radio" name="request-visibility" checked={input.visibility === v} onChange={() => set('visibility', v)} className="mt-1" />
                <span><span className="font-medium">{visibilityLabel[v].text}</span><span className="block text-xs text-muted">{visibilityExplainer[v]}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className={labelClass}>{t('Request.topics', { limit: TOPIC_LIMIT })}<input value={topicText} onChange={(e) => setTopicText(e.target.value)} className={inputClass} placeholder={t('Request.topicsPlaceholder')} /></label>
        <label className={labelClass}>{t('Request.why')}<textarea value={input.reason} rows={2} maxLength={1000} onChange={(e) => set('reason', e.target.value)} className={inputClass} /></label>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="px-4 py-2 text-sm text-muted hover:text-text" onClick={onClose}>{t('Request.cancel')}</button>
          <button type="submit" className={goldButton} disabled={save.pending}>{t('Request.send')}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** My Spaces: the ones you're in, with a dot for posts you haven't seen (Joey's mockup 07). */
export function MySpacesCard({ spaces, onViewAll }: { spaces: DirSpace[]; onViewAll: () => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const bump = useSession((s) => s.bumpStore);
  const { t } = useT('studioSpaces');
  if (!viewer.member) return null;
  const leave = async (s: Space) => {
    if (!window.confirm(t('Mine.leaveConfirm', { name: s.name }))) return;
    const r = await leaveSpace(viewer, s.id);
    if (r.ok) { bump(); await qc.invalidateQueries(); }
  };
  return (
    <StudioCard aria-labelledby="spaces-mine" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle id="spaces-mine">{t('Mine.title')}</SectionTitle>
        {spaces.length > 3 && <button type="button" className="text-sm text-tungsten hover:underline" onClick={onViewAll}>{t('Mine.viewAll')}</button>}
      </div>
      {spaces.length === 0 ? <p className="text-sm text-text/85">{t('Mine.empty')}</p> : (
        <ul className="flex flex-col divide-y divide-line">
          {spaces.slice(0, 3).map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <Still still={s.cover} className="size-12 shrink-0 rounded-md" decorative />
              <div className="min-w-0 flex-1">
                <Link to={spacePath(s)} className="block break-words font-medium hover:text-tungsten as-written">{s.name}</Link>
                <p className="text-xs text-text/85">{t('Parts.members', { count: spaceMemberCount(s), n: formatCount(spaceMemberCount(s)) })}</p>
              </div>
              {s.dir?.hasNew && <span className="size-2.5 shrink-0 rounded-full bg-tungsten" role="img" aria-label={t('Mine.newPosts')} />}
              <details className="relative">
                <summary className="grid size-7 cursor-pointer list-none place-items-center rounded-md hover:bg-surface-2" aria-label={t('Mine.more', { name: s.name })}><Icon name="more" className="size-4" /></summary>
                <div className="absolute end-0 z-10 mt-1 flex w-36 flex-col rounded-lg border border-line bg-surface p-1 text-sm shadow-lg">
                  <Link to={spacePath(s)} className="rounded px-2 py-1.5 hover:bg-surface-2">{t('Mine.open')}</Link>
                  {s.id !== 'space-collective' && s.slug !== 'lounge' && s.slug !== 'lab' && <button type="button" className="rounded px-2 py-1.5 text-start hover:bg-surface-2" onClick={() => void leave(s)}>{t('Mine.leave')}</button>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </StudioCard>
  );
}

/** Upcoming events in your Spaces (or in any Space, before you've joined one). */
export function UpcomingSpaceEvents({ spaces, mine }: { spaces: Space[]; mine: Set<string> }) {
  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: () => getEvents() });
  const { t } = useT('studioSpaces');
  const now = new Date().toISOString();
  const named = new Map(spaces.map((s) => [s.id, s.name]));
  const inSpaces = events.filter((e) => e.spaceId && named.has(e.spaceId) && e.startsAt >= now && e.status !== 'cancelled');
  const shown = (mine.size ? inSpaces.filter((e) => mine.has(e.spaceId!)) : inSpaces).slice(0, 3);
  if (!shown.length) return null;
  return (
    <StudioCard aria-labelledby="spaces-events" className="flex flex-col gap-3 p-5">
      <SectionTitle id="spaces-events">{t('Events.title')}</SectionTitle>
      <ul className="flex flex-col divide-y divide-line">
        {shown.map((e) => (
          <li key={e.id}>
            <Link to={`/events/${e.id}`} className="flex items-center gap-3 py-2.5 hover:text-tungsten">
              <DateTile iso={e.startsAt} eventId={e.id} />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium as-written">{e.title}</span>
                <span className="block truncate text-xs text-text/85">{named.get(e.spaceId!)}</span>
                <span className="block text-xs text-text/85">{fmtDateTime(e.startsAt)}</span>
              </span>
              <Icon name="chevron" className="size-4 -rotate-90 text-tungsten rtl:rotate-90" />
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function AboutSpaces() {
  const { t } = useT('studioSpaces');
  return (
    <StudioCard aria-labelledby="spaces-about" className="flex flex-col gap-2 border-tungsten/60 p-5">
      <SectionTitle id="spaces-about">{t('About.title')}</SectionTitle>
      <p className="text-sm leading-relaxed text-text/85">
        {t('About.body')}
      </p>
    </StudioCard>
  );
}

/** My Invites: personal invites from a Space's moderators (Joey, 2026-11-16). */
export function InvitesList() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const bump = useSession((s) => s.bumpStore);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: invites = [], isLoading } = useQuery({ queryKey: ['my-space-invites', account.id, version], placeholderData: keepAcrossVersions(['my-space-invites', account.id, version]), queryFn: () => getMySpaceInvites(viewer) });
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioSpaces');
  const answer = async (i: SpaceInviteView, accept: boolean) => {
    const r = await respondSpaceInvite(viewer, i.id, accept);
    if (!r.ok) return setError(r.errors[0] ?? t('Parts.failed'));
    setError(null);
    bump();
    await qc.invalidateQueries();
    if (accept) navigate(`/spaces/${r.value.slug}`);
  };
  if (isLoading) return null;
  if (!invites.length) return <p className="rounded-xl border border-line bg-surface p-6 text-sm text-text/85">{t('Invites.none')}</p>;
  return (
    <section aria-labelledby="spaces-invites" className="flex flex-col gap-3">
      <h2 id="spaces-invites" className="sr-only">{t('Invites.title')}</h2>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <ul className="flex flex-col gap-3">
        {invites.map((i) => (
          <li key={i.id}>
            <StudioCard as="article" className="flex flex-wrap items-center gap-4 p-4">
              <Still still={i.space.cover} className="size-16 shrink-0 rounded-lg" decorative />
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-xl">{i.space.name}</h3>
                <p className="text-sm text-text/85">{i.space.tagline}</p>
                <p className="mt-1 text-xs text-text/85">{i.invitedBy ? t('Invites.by', { name: i.invitedBy.displayName }) : t('Invites.youWere')} · {visibilityLabel[i.space.visibility].text}</p>
                {i.note && <p className="mt-1 text-sm">“{i.note}”</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={goldButton} onClick={() => void answer(i, true)}>{t('Invites.accept')}<span className="sr-only">: {i.space.name}</span></button>
                <button type="button" className={smallOutline} onClick={() => void answer(i, false)}>{t('Invites.decline')}<span className="sr-only">: {i.space.name}</span></button>
              </div>
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyRequestsList({ requests }: { requests: SpaceRequest[] }) {
  const { t } = useT('studioSpaces');
  if (!requests.length) return <p className="rounded-xl border border-line bg-surface p-6 text-sm text-text/85">{t('Requests.none')}</p>;
  return (
    <section aria-labelledby="spaces-requests" className="flex flex-col gap-3">
      <h2 id="spaces-requests" className="sr-only">{t('Requests.title')}</h2>
      <ul className="flex flex-col gap-3">
        {requests.map((r) => (
          <li key={r.id}>
            <StudioCard as="article" className="flex flex-col gap-1 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl as-written">{r.name}</h3>
                <span className={clsx('rounded-full px-2.5 py-0.5 text-xs', r.status === 'approved' ? 'bg-success/20 text-success' : r.status === 'declined' ? 'bg-danger/15 text-danger' : 'bg-tungsten/15 text-tungsten')}>{t(`Requests.status.${r.status}`)}</span>
              </div>
              <p className="text-sm text-text/85 as-written">{r.tagline}</p>
              {r.note && <p className="text-sm">{t('Requests.teamSaid', { note: r.note })}</p>}
              {r.spaceSlug && <Link to={`/spaces/${r.spaceSlug}`} className="text-sm text-tungsten hover:underline">{t('Requests.open')}</Link>}
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}
