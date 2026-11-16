import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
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
import { Avatar, DateTile, Icon, Still } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { CreateSpaceDialog } from '@/features/admin/CreateSpaceDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { JoinButton } from '@/features/spaces/JoinButton';
import { spacePath, visibilityExplainer, visibilityLabel } from '@/features/spaces/SpacesPage';
import { goldButton, SectionTitle, smallOutline, StudioCard } from '../kit';

export interface DirSpace extends Space { dir?: SpaceDirEntry }

/** The Film Challenges Space links to Challenges (Joey, 2026-11-16). */
const challengesLink = (s: Space) => (s.slug === 'film-challenges' ? '/challenges' : null);

function Faces({ space }: { space: DirSpace }) {
  const faces = space.dir?.faces ?? [];
  return (
    <p className="flex items-center gap-2 text-sm text-text/85">
      {faces.length > 0 && (
        <span className="flex -space-x-2" aria-hidden>
          {faces.map((f) => <Avatar key={f.id} member={f} size="sm" className="size-7 ring-2 ring-surface" />)}
        </span>
      )}
      {formatCount(spaceMemberCount(space))} {spaceMemberCount(space) === 1 ? 'member' : 'members'}
    </p>
  );
}

function LockBadge({ space }: { space: Space }) {
  if (space.visibility !== 'private') return null;
  return (
    <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2 py-0.5 text-xs text-text">
      <Icon name="lock" className="size-3.5" />Private
    </span>
  );
}

function FeatureToggle({ space, featured, featuredIds }: { space: DirSpace; featured: boolean; featuredIds: string[] }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canModerate(viewer) || space.slug === 'lab' || space.id === 'space-collective' || space.slug === 'lounge') return null;
  const toggle = async () => {
    setBusy(true);
    const next = featured ? featuredIds.filter((id) => id !== space.id) : [...featuredIds, space.id];
    const r = await saveFeaturedSpaces(viewer, next);
    setBusy(false);
    if (!r.ok) return setError(r.errors[0] ?? 'That didn’t work.');
    setError(null);
    await qc.invalidateQueries();
  };
  return (
    <div className="text-xs">
      <button type="button" className={smallOutline} disabled={busy || (!featured && featuredIds.length >= FEATURED_LIMIT)} onClick={() => void toggle()}>
        {featured ? 'Unfeature' : 'Feature'}<span className="sr-only">: {space.name}</span>
      </button>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </div>
  );
}

export function SpaceCard({ space, layout = 'grid', featuredIds }: { space: DirSpace; layout?: 'grid' | 'list'; featuredIds: string[] }) {
  const featured = space.dir?.featuredRank != null;
  const topics = space.dir?.topics ?? [];
  const challenges = challengesLink(space);
  if (layout === 'list') {
    return (
      <li>
        <StudioCard as="article" className="flex gap-4 p-3">
          <Link to={spacePath(space)} className="relative block w-32 shrink-0 overflow-hidden rounded-lg sm:w-40" tabIndex={-1} aria-hidden>
            <Still still={space.cover} className="aspect-[16/10] h-full" decorative />
            <LockBadge space={space} />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h3 className="font-display text-xl leading-tight"><Link to={spacePath(space)} className="hover:text-tungsten">{space.name}</Link></h3>
            <p className="line-clamp-2 text-sm text-text/85">{space.tagline}</p>
            {topics.length > 0 && <TopicPills topics={topics} name={space.name} />}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <Faces space={space} />
              <div className="flex flex-wrap items-center gap-2">
                {challenges && <Link to={challenges} className={smallOutline}>See Challenges</Link>}
                <FeatureToggle space={space} featured={featured} featuredIds={featuredIds} />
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
          <Still still={space.cover} className="aspect-[16/8]" decorative />
          <LockBadge space={space} />
        </Link>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="font-display text-xl leading-tight"><Link to={spacePath(space)} className="hover:text-tungsten">{space.name}</Link></h3>
          <p className="line-clamp-2 text-sm text-text/85">{space.tagline}</p>
          {topics.length > 0 && <TopicPills topics={topics.slice(0, 3)} name={space.name} />}
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <Faces space={space} />
            <div className="flex flex-wrap items-center gap-2">
              <JoinButton space={space} compact />
              {challenges && <Link to={challenges} className={smallOutline}>See Challenges</Link>}
              <FeatureToggle space={space} featured={featured} featuredIds={featuredIds} />
            </div>
          </div>
        </div>
      </StudioCard>
    </li>
  );
}

function TopicPills({ topics, name }: { topics: string[]; name: string }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={`Topics of ${name}`}>
      {topics.map((t) => <li key={t} className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs">{t}</li>)}
    </ul>
  );
}

/** Featured Spaces: the staff's picks, in order, scrolled sideways (Joey's mockup 07). */
export function FeaturedSpaces({ spaces }: { spaces: DirSpace[] }) {
  const rail = useRef<HTMLUListElement>(null);
  if (!spaces.length) return null;
  const scroll = (dir: 1 | -1) => rail.current?.scrollBy?.({ left: dir * 280, behavior: 'smooth' });
  return (
    <section aria-labelledby="spaces-featured" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle id="spaces-featured">Featured Spaces</SectionTitle>
        {spaces.length > 3 && (
          <div className="flex gap-2">
            <button type="button" className="grid size-8 place-items-center rounded-full border border-line hover:border-tungsten" aria-label="Earlier featured Spaces" onClick={() => scroll(-1)}><Icon name="chevron" className="size-4 rotate-90" /></button>
            <button type="button" className="grid size-8 place-items-center rounded-full border border-tungsten text-tungsten" aria-label="More featured Spaces" onClick={() => scroll(1)}><Icon name="chevron" className="size-4 -rotate-90" /></button>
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
                <h3 className="font-display text-lg leading-tight"><Link to={spacePath(s)} className="hover:text-tungsten">{s.name}</Link></h3>
                <p className="line-clamp-2 text-sm text-text/85">{s.tagline}</p>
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
  const { data: members = [] } = useQuery({ queryKey: ['members-for-space', viewer.member?.id], queryFn: () => getMembers({}, viewer), enabled: open && isSuperAdmin(viewer) });
  if (!viewer.member) return <Link to="/join" className={clsx(goldButton, 'w-full py-3 text-base')}><Icon name="plus" className="size-5" />Join to create a Space</Link>;
  const admin = isSuperAdmin(viewer);
  return (
    <>
      <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={() => setOpen(true)}>
        <Icon name="plus" className="size-5" />{admin ? 'Create a Space' : 'Request a Space'}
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
  return (
    <AdminDialog title="Request a Space" description="Tell the team what the Space is for. If it’s approved, the Space is made and you moderate it." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Name<input value={input.name} maxLength={60} onChange={(e) => set('name', e.target.value)} className={inputClass} required /></label>
        <label className={labelClass}>Tagline<input value={input.tagline} maxLength={120} onChange={(e) => set('tagline', e.target.value)} className={inputClass} placeholder="One line on what it’s for" required /></label>
        <label className={labelClass}>What it’s for<textarea value={input.description} rows={4} maxLength={1800} onChange={(e) => set('description', e.target.value)} className={inputClass} required /></label>
        <fieldset className={labelClass}>
          <legend id={visId} className="mb-1.5">Who can join</legend>
          <div className="flex flex-col gap-2 normal-case tracking-normal">
            {VISIBILITIES.map((v) => (
              <label key={v} className="flex items-start gap-2 text-sm font-normal text-text">
                <input type="radio" name="request-visibility" checked={input.visibility === v} onChange={() => set('visibility', v)} className="mt-1" />
                <span><span className="font-medium">{visibilityLabel[v].text}</span><span className="block text-xs text-muted">{visibilityExplainer[v]}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className={labelClass}>Topics (up to {TOPIC_LIMIT}, separated by commas)<input value={topicText} onChange={(e) => setTopicText(e.target.value)} className={inputClass} placeholder="Horror, Practical effects" /></label>
        <label className={labelClass}>Why the Collective needs it (optional)<textarea value={input.reason} rows={2} maxLength={1000} onChange={(e) => set('reason', e.target.value)} className={inputClass} /></label>
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2">
          <button type="button" className="px-4 py-2 text-sm text-muted hover:text-text" onClick={onClose}>Cancel</button>
          <button type="submit" className={goldButton} disabled={save.pending}>Send request</button>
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
  if (!viewer.member) return null;
  const leave = async (s: Space) => {
    if (!window.confirm(`Leave ${s.name}?`)) return;
    const r = await leaveSpace(viewer, s.id);
    if (r.ok) { bump(); await qc.invalidateQueries(); }
  };
  return (
    <StudioCard aria-labelledby="spaces-mine" className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <SectionTitle id="spaces-mine">My Spaces</SectionTitle>
        {spaces.length > 3 && <button type="button" className="text-sm text-tungsten hover:underline" onClick={onViewAll}>View all</button>}
      </div>
      {spaces.length === 0 ? <p className="text-sm text-text/85">Join a Space to see it here.</p> : (
        <ul className="flex flex-col divide-y divide-line">
          {spaces.slice(0, 3).map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <Still still={s.cover} className="size-12 shrink-0 rounded-md" decorative />
              <div className="min-w-0 flex-1">
                <Link to={spacePath(s)} className="block truncate font-medium hover:text-tungsten">{s.name}</Link>
                <p className="text-xs text-text/85">{formatCount(spaceMemberCount(s))} members</p>
              </div>
              {s.dir?.hasNew && <span className="size-2.5 shrink-0 rounded-full bg-tungsten" role="img" aria-label="New posts" />}
              <details className="relative">
                <summary className="grid size-7 cursor-pointer list-none place-items-center rounded-md hover:bg-surface-2" aria-label={`More for ${s.name}`}><Icon name="more" className="size-4" /></summary>
                <div className="absolute right-0 z-10 mt-1 flex w-36 flex-col rounded-lg border border-line bg-surface p-1 text-sm shadow-lg">
                  <Link to={spacePath(s)} className="rounded px-2 py-1.5 hover:bg-surface-2">Open</Link>
                  {s.id !== 'space-collective' && s.slug !== 'lounge' && s.slug !== 'lab' && <button type="button" className="rounded px-2 py-1.5 text-left hover:bg-surface-2" onClick={() => void leave(s)}>Leave</button>}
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
  const version = useSession((s) => s.storeVersion);
  const { data: events = [] } = useQuery({ queryKey: ['events', version], placeholderData: keepAcrossVersions(['events', version]), queryFn: () => getEvents() });
  const now = new Date().toISOString();
  const named = new Map(spaces.map((s) => [s.id, s.name]));
  const inSpaces = events.filter((e) => e.spaceId && named.has(e.spaceId) && e.startsAt >= now && e.status !== 'cancelled');
  const shown = (mine.size ? inSpaces.filter((e) => mine.has(e.spaceId!)) : inSpaces).slice(0, 3);
  if (!shown.length) return null;
  return (
    <StudioCard aria-labelledby="spaces-events" className="flex flex-col gap-3 p-5">
      <SectionTitle id="spaces-events">Upcoming Space Events</SectionTitle>
      <ul className="flex flex-col divide-y divide-line">
        {shown.map((e) => (
          <li key={e.id}>
            <Link to={`/events/${e.id}`} className="flex items-center gap-3 py-2.5 hover:text-tungsten">
              <DateTile iso={e.startsAt} eventId={e.id} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{e.title}</span>
                <span className="block truncate text-xs text-text/85">{named.get(e.spaceId!)}</span>
                <span className="block text-xs text-text/85">{new Date(e.startsAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              </span>
              <Icon name="chevron" className="size-4 -rotate-90 text-tungsten" />
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

export function AboutSpaces() {
  return (
    <StudioCard aria-labelledby="spaces-about" className="flex flex-col gap-2 border-tungsten/60 p-5">
      <SectionTitle id="spaces-about">About Spaces</SectionTitle>
      <p className="text-sm leading-relaxed text-text/85">
        Spaces are focused communities inside the Collective. Join existing Spaces or ask for your own to connect with like-minded creatives,
        share work, get feedback, and collaborate on projects.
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
  const answer = async (i: SpaceInviteView, accept: boolean) => {
    const r = await respondSpaceInvite(viewer, i.id, accept);
    if (!r.ok) return setError(r.errors[0] ?? 'That didn’t work.');
    setError(null);
    bump();
    await qc.invalidateQueries();
    if (accept) navigate(`/spaces/${r.value.slug}`);
  };
  if (isLoading) return null;
  if (!invites.length) return <p className="rounded-xl border border-line bg-surface p-6 text-sm text-text/85">No invites waiting. When a Space’s moderators invite you, it shows here.</p>;
  return (
    <section aria-labelledby="spaces-invites" className="flex flex-col gap-3">
      <h2 id="spaces-invites" className="sr-only">My Invites</h2>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <ul className="flex flex-col gap-3">
        {invites.map((i) => (
          <li key={i.id}>
            <StudioCard as="article" className="flex flex-wrap items-center gap-4 p-4">
              <Still still={i.space.cover} className="size-16 shrink-0 rounded-lg" decorative />
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-xl">{i.space.name}</h3>
                <p className="text-sm text-text/85">{i.space.tagline}</p>
                <p className="mt-1 text-xs text-text/85">{i.invitedBy ? `${i.invitedBy.displayName} invited you` : 'You were invited'} · {visibilityLabel[i.space.visibility].text}</p>
                {i.note && <p className="mt-1 text-sm">“{i.note}”</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" className={goldButton} onClick={() => void answer(i, true)}>Accept<span className="sr-only">: {i.space.name}</span></button>
                <button type="button" className={smallOutline} onClick={() => void answer(i, false)}>Decline<span className="sr-only">: {i.space.name}</span></button>
              </div>
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATUS_TEXT: Record<SpaceRequest['status'], string> = { pending: 'Waiting for the team', approved: 'Approved', declined: 'Not approved' };

export function MyRequestsList({ requests }: { requests: SpaceRequest[] }) {
  if (!requests.length) return <p className="rounded-xl border border-line bg-surface p-6 text-sm text-text/85">You haven’t asked for a Space yet.</p>;
  return (
    <section aria-labelledby="spaces-requests" className="flex flex-col gap-3">
      <h2 id="spaces-requests" className="sr-only">My Requests</h2>
      <ul className="flex flex-col gap-3">
        {requests.map((r) => (
          <li key={r.id}>
            <StudioCard as="article" className="flex flex-col gap-1 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl">{r.name}</h3>
                <span className={clsx('rounded-full px-2.5 py-0.5 text-xs', r.status === 'approved' ? 'bg-success/20 text-success' : r.status === 'declined' ? 'bg-danger/15 text-danger' : 'bg-tungsten/15 text-tungsten')}>{STATUS_TEXT[r.status]}</span>
              </div>
              <p className="text-sm text-text/85">{r.tagline}</p>
              {r.note && <p className="text-sm">The team said: “{r.note}”</p>}
              {r.spaceSlug && <Link to={`/spaces/${r.spaceSlug}`} className="text-sm text-tungsten hover:underline">Open your Space</Link>}
            </StudioCard>
          </li>
        ))}
      </ul>
    </section>
  );
}
