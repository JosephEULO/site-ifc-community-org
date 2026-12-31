/**
 * The sections of the Studio Discover page (Joey's mockup, 2026-11-15), each drawn from real data handed in by
 * useDiscoverData. A section with nothing to show is never drawn (the page decides that), so these assume data.
 */
import { ConnectButton } from '@/features/connections/ConnectButton';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { joinSpace, joinState, spaceMemberCount, spaceTierNeeded } from '@/core/api';
import { tierName } from '@/core/billing';
import { getAttendance, RESOURCE_CATEGORIES, setRsvp, type NearbyMember } from '@/core/community';
import type { CastingCall } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { CommunityEvent, Member, ProjectPreview, Space } from '@/core/types';
import { Icon } from '@/design-system';
import { useRefreshSession } from '@/features/account/SessionSync';
import { DateChip, PhotoImg, photoOr, Pill, SectionTitle, smallOutline, StudioCard, useStudioPhoto, whenLabel, outlineButton } from '../kit';
import { poolPhoto } from '../photos';
import { arrowLink, compactCount, MemberPhoto, MiniIcon, plainText, smallGold } from './bits';
import type { LearningItem } from './useDiscoverData';
import { stageText } from '../terms';
import { fmtList, useT } from '@/core/i18n';

const rolesLine = (roles: Member['roles']) => rankedRoleLabels(roles).map((r) => r.label).join(' • ');

/** The small gold capitals title of the top two cards ("FEATURED FILMMAKER"), with an optional View all link. */
function EyebrowTitle({ id, children, to }: { id: string; children: string; to?: string }) {
  const { t } = useT('studioDiscover');
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <h2 id={id} className="studio-eyebrow">{children}</h2>
      {to && <Link to={to} className={arrowLink}>{t('Sections.viewAll')} <Icon name="arrow" className="size-3.5" /><span className="sr-only">: {children}</span></Link>}
    </div>
  );
}

export function FeaturedFilmmaker({ member, title, className }: { member: Member; title?: string; className?: string }) {
  const { t } = useT('studioDiscover');
  const bio = plainText(member.bio);
  return (
    <StudioCard aria-labelledby="discover-featured" className={clsx('flex flex-col gap-4 p-5', className)}>
      <EyebrowTitle id="discover-featured" to="/members">{title ?? t('Sections.featuredFilmmaker')}</EyebrowTitle>
      <div className="grid gap-5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <MemberPhoto member={member} to={`/members/${member.handle}`} className="aspect-[4/5] w-full max-w-[11rem] rounded-lg" initialsClass="text-5xl" dot="inside" dotClass="size-5" />
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="font-display text-3xl leading-tight">{member.displayName}</h3>
          {member.roles.length > 0 && <p className="text-sm text-text/85">{rolesLine(member.roles)}</p>}
          {member.location && <p className="flex items-center gap-1.5 text-sm text-text/85"><MiniIcon name="pin" className="size-4 text-tungsten" />{member.location}</p>}
          {bio && <p className="line-clamp-3 text-sm leading-relaxed text-text/85">{bio}</p>}
          <div className="mt-auto flex flex-col items-start gap-1">
            <ConnectButton member={member} className={clsx(outlineButton, 'py-2')} fallback={(
              <Link to={`/members/${member.handle}`} className={clsx(outlineButton, 'py-2')}>
                {t('Sections.viewProfile')} <Icon name="arrow" className="size-4" /><span className="sr-only">: {member.displayName}</span>
              </Link>
            )} />
          </div>
        </div>
      </div>
    </StudioCard>
  );
}

function ProjectTile({ project }: { project: ProjectPreview }) {
  const photo = photoOr(project.still, useStudioPhoto(poolPhoto('project', project.id)));
  const to = `/${project.kind === 'Challenge' ? 'challenges' : 'projects'}/${project.id}`;
  const { t } = useT('studioDiscover');
  const challenge = project.kind === 'Challenge';
  return (
    <li className="relative isolate flex min-h-[13rem] flex-col justify-end overflow-hidden rounded-lg border border-line">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/75 to-ink/5" />
      <div className="flex flex-col gap-1.5 p-4">
        <h3 className="font-display text-2xl leading-tight as-written">{project.title}</h3>
        <p className="text-xs text-text/85">{[challenge ? t('Sections.kindChallenge') : t('Sections.kindProject'), stageText(project.stage)].filter(Boolean).join(' • ')}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          {project.lookingFor.length > 0
            ? <Pill tone="violet" className="max-w-full break-words">{t('V2.seeking', { roles: fmtList(project.lookingFor.slice(0, 2)) })}</Pill>
            : <span />}
          <Link to={to} className={arrowLink}>{challenge ? t('Sections.viewChallenge') : t('Sections.viewProject')} <Icon name="arrow" className="size-3.5" /><span className="sr-only">: {project.title}</span></Link>
        </div>
      </div>
    </li>
  );
}

export function FeaturedProjects({ projects, className }: { projects: ProjectPreview[]; className?: string }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby="discover-projects" className={clsx('flex flex-col gap-4 p-5', className)}>
      <EyebrowTitle id="discover-projects" to="/projects">{t('Sections.featuredProjects')}</EyebrowTitle>
      <ul className="grid gap-4 sm:grid-cols-2">{projects.map((p) => <ProjectTile key={p.id} project={p} />)}</ul>
    </StudioCard>
  );
}

export function Collaborators({ members, title, className }: { members: (Member | NearbyMember)[]; title: string; className?: string }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby="discover-people" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-people" to="/members">{title}</SectionTitle>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]">
        {members.map((m) => {
          const primary = rankedRoleLabels(m.roles)[0]?.label;
          return (
            <li key={m.id} className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface-2">
              <MemberPhoto member={m} to={`/members/${m.handle}`} className="aspect-[4/3] w-full" liveInside dot="inside" dotClass="size-5" />
              <div className="flex flex-1 flex-col gap-0.5 p-3">
                <h3 className="break-words font-medium">{m.displayName}</h3>
                {primary && <p className="break-words text-xs text-text/85">{primary}</p>}
                {m.location && <p className="flex items-center gap-1 break-words text-xs text-text/85"><MiniIcon name="pin" className="size-3.5 shrink-0" />{m.location}</p>}
                {/* Connect while Connections is on (Builder 2, 2026-11-16); otherwise their profile. */}
                <div className="mt-2 flex flex-col items-center gap-1">
                  <ConnectButton member={m} className={smallOutline} fallback={(
                    <Link to={`/members/${m.handle}`} className={smallOutline}>
                      <MiniIcon name="person" className="size-3.5" />{t('Sections.viewProfile')}<span className="sr-only">: {m.displayName}</span>
                    </Link>
                  )} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

/** Join, open or explain a Space, with the same rules as the Spaces page's Join button. */
function SpaceAction({ space }: { space: Space }) {
  const { viewer } = useViewer();
  const refreshSession = useRefreshSession();
  const [error, setError] = useState<string | null>(null);
  const state = joinState(viewer, space);
  const { t } = useT('studioDiscover');
  const join = useMutation({
    mutationFn: () => joinSpace(viewer, space.id),
    onSuccess: async (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('Sections.failed'));
      setError(null);
      await refreshSession();
    },
  });
  const wide = clsx(smallOutline, 'w-full py-2');
  let control: React.ReactNode;
  switch (state) {
    case 'joined':
    case 'staff': control = <Link to={`/spaces/${space.slug}`} className={wide} aria-label={t('Sections.openSpace', { name: space.name })}>{t('Sections.open')} <Icon name="arrow" className="size-3.5" /></Link>; break;
    case 'can-join': control = <button type="button" className={wide} disabled={join.isPending} onClick={() => join.mutate()} aria-label={t('Sections.joinSpaceLabel', { name: space.name })}>{join.isPending ? t('Sections.joining') : t('Sections.joinSpace')} <Icon name="arrow" className="size-3.5" /></button>; break;
    case 'apply': control = <Link to="/lab/apply" className={wide} aria-label={t('Sections.applyLabel', { name: space.name })}>{t('Sections.apply')}</Link>; break;
    case 'invite-only': control = <span className="inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs text-text/85"><Icon name="lock" className="size-3.5" />{t('Sections.inviteOnly')}</span>; break;
    case 'needs-tier': {
      const needed = spaceTierNeeded(space);
      control = <Link to="/settings#membership" className={wide}>{needed ? t('Sections.tierAndUp', { tier: tierName(needed) }) : t('Sections.paidMembers')} · {t('Sections.upgrade')}<span className="sr-only">: {space.name}</span></Link>;
      break;
    }
    case 'sign-in': control = <Link to="/join" className={wide}>{t('Sections.joinCollective')}</Link>; break;
  }
  return <div className="mt-auto flex flex-col gap-1">{control}{error && <p role="alert" className="text-xs text-danger">{error}</p>}</div>;
}

function SpaceTile({ space }: { space: Space }) {
  const photo = photoOr(space.cover, useStudioPhoto(poolPhoto('space', space.id)));
  const { t } = useT('studioDiscover');
  return (
    <li className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface-2">
      <div className="relative h-24">
        <PhotoImg photo={photo} />
        <span className="absolute bottom-2 start-2 inline-flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 text-xs font-medium text-text">
          <Icon name="users" className="size-3.5" />{compactCount(spaceMemberCount(space))}<span className="sr-only">{t('Sections.members')}</span>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="text-lg font-medium leading-tight"><Link to={`/spaces/${space.slug}`} className="hover:text-tungsten as-written">{space.name}</Link></h3>
        <p className="line-clamp-2 text-xs text-text/85 as-written">{space.tagline}</p>
        <div className="pt-2"><SpaceAction space={space} /></div>
      </div>
    </li>
  );
}

export function ActiveSpaces({ spaces, title, className }: { spaces: Space[]; title: string; className?: string }) {
  return (
    <StudioCard aria-labelledby="discover-spaces" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-spaces" to="/spaces">{title}</SectionTitle>
      <ul className="grid gap-3 sm:grid-cols-3">{spaces.map((s) => <SpaceTile key={s.id} space={s} />)}</ul>
    </StudioCard>
  );
}

/** RSVP from the card: "going" in one press, with the same rules (waitlist, sign-ups, cancelled events) as the event page. */
function RsvpControl({ event }: { event: CommunityEvent }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { data: a } = useQuery({ queryKey: ['attendance', event.id, viewer.member?.id], queryFn: () => getAttendance(viewer, event.id), enabled: Boolean(viewer.member) });
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioDiscover');
  const rsvp = useMutation({
    mutationFn: (wanted: 'going' | null) => setRsvp(viewer, event.id, wanted),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('Sections.failed'));
      setError(null);
      void qc.invalidateQueries({ queryKey: ['attendance', event.id] }); void qc.invalidateQueries({ queryKey: ['event-directory'] });
    },
  });
  if (!viewer.member) return <Link to="/join" className={smallGold}>{t('Sections.joinRsvp')}<span className="sr-only">: {event.title}</span></Link>;
  if (!a) return null;
  const full = a.capacity != null && a.going >= a.capacity;
  const closed = a.registrationRequired && !!a.registrationClosesAt && Date.parse(a.registrationClosesAt) < Date.now();
  let control: React.ReactNode;
  if (a.mine === 'going' || a.mine === 'waitlist') {
    control = (
      <span className="flex flex-col items-end gap-1">
        <span className="text-xs font-semibold text-tungsten">{a.mine === 'waitlist' ? t('Sections.onWaitlist') : t('Sections.going')}</span>
        <button type="button" className="text-xs text-text/85 underline-offset-2 hover:underline" disabled={rsvp.isPending} onClick={() => rsvp.mutate(null)}>
          {a.mine === 'waitlist' ? t('Sections.leaveWaitlist') : t('Sections.cancelRsvp')}<span className="sr-only">: {event.title}</span>
        </button>
      </span>
    );
  } else if (closed) {
    control = <span className="text-xs text-text/85">{t('Sections.closed')}</span>;
  } else {
    control = (
      <button type="button" className={smallGold} disabled={rsvp.isPending} onClick={() => rsvp.mutate('going')}>
        {full ? t('Sections.waitlist') : a.registrationRequired ? t('Sections.signUp') : t('Sections.rsvp')}<span className="sr-only">: {event.title}</span>
      </button>
    );
  }
  return <span className="flex flex-col items-end gap-1">{control}{error && <span role="alert" className="text-xs text-danger">{error}</span>}</span>;
}

function EventRow({ event }: { event: CommunityEvent }) {
  // The event's avatar is its date (Joey, 2026-11-15): no picture beside it.
  return (
    <li className="flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <DateChip iso={event.startsAt} eventId={event.id} />
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-sm font-medium"><Link to={`/events/${event.id}`} className="hover:text-tungsten as-written">{event.title}</Link></h3>
        <p className="flex items-center gap-1 break-words text-xs text-text/85"><MiniIcon name="pin" className="size-3.5 shrink-0" />{event.location}</p>
        <p className="flex items-center gap-1 break-words text-xs text-text/85"><MiniIcon name="calendar" className="size-3.5" />{whenLabel(event.startsAt)}</p>
      </div>
      <RsvpControl event={event} />
    </li>
  );
}

export function UpcomingEvents({ events, title, className }: { events: CommunityEvent[]; title: string; className?: string }) {
  return (
    <StudioCard aria-labelledby="discover-events" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-events" to="/events">{title}</SectionTitle>
      <ul className="flex flex-col gap-3">{events.map((e) => <EventRow key={e.id} event={e} />)}</ul>
    </StudioCard>
  );
}

function CallRow({ call, project, roles }: { call: CastingCall; project?: ProjectPreview; roles: number }) {
  const photo = photoOr(project?.still, useStudioPhoto(poolPhoto('casting', call.id)));
  const { t } = useT('studioDiscover');
  const where = call.remote ? (call.location ? t('Sections.orRemote', { place: call.location }) : t('Sections.remote')) : call.location;
  return (
    <li className="flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <div className="h-16 w-24 shrink-0 overflow-hidden rounded-md"><PhotoImg photo={photo} /></div>
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-1.5 break-words text-sm font-medium"><Icon name="casting" className="size-4 shrink-0 text-tungsten" />{call.title}</h3>
        <p className="break-words text-xs text-text/85">{call.roleName}{roles > 1 ? t('Sections.rolesOpen', { count: roles }) : ''}</p>
        <p className="break-words text-xs text-text/85">{[call.paid ? call.pay || t('Sections.paid') : t('Sections.unpaid'), where].filter(Boolean).join(' • ')}</p>
      </div>
      <Link to={`/casting/${call.id}`} className={clsx(arrowLink, 'shrink-0')}>{t('Sections.viewDetails')} <Icon name="arrow" className="size-3.5" /><span className="sr-only">: {call.roleName}, {call.title}</span></Link>
    </li>
  );
}

export function CastingCalls({ calls, allCalls, projects, title, className }: { calls: CastingCall[]; allCalls: CastingCall[]; projects: ProjectPreview[]; title: string; className?: string }) {
  return (
    <StudioCard aria-labelledby="discover-casting" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-casting" to="/casting">{title}</SectionTitle>
      <ul className="flex flex-col gap-3">
        {calls.map((c) => (
          <CallRow key={c.id} call={c} project={projects.find((p) => p.id === c.projectId)} roles={c.projectId ? allCalls.filter((x) => x.projectId === c.projectId).length : 1} />
        ))}
      </ul>
    </StudioCard>
  );
}

function LearningRow({ item }: { item: LearningItem }) {
  const poolId = poolPhoto('learning', item.id);
  const fallback = useStudioPhoto(poolId);
  const { t } = useT('studioDiscover');
  if (item.kind === 'workshop') {
    const e = item.event;
    return (
      <Row lead={<span className="flex h-16 w-24 shrink-0 items-center justify-center"><DateChip iso={e.startsAt} size="lg" eventId={e.id} /></span>} photo={fallback} title={e.title} line={t('Sections.workshop')} detail={<><MiniIcon name="calendar" className="size-3.5" />{whenLabel(e.startsAt)}</>}
        to={`/events/${e.id}`} action={t('Sections.details')} />
    );
  }
  if (item.kind === 'resource') {
    const r = item.resource;
    return (
      <Row photo={fallback} title={r.title} line={t('Sections.resourceLibrary', { category: RESOURCE_CATEGORIES.find((c) => c.id === r.categoryId)?.label ?? t('Sections.resource') })} detail={r.description ? <span dir="auto" className="truncate as-written">{r.description}</span> : null}
        to="/resources" action={t('Sections.openLibrary')} />
    );
  }
  const j = item.job;
  return (
    <Row photo={fallback} title={j.title} line={[j.kind === 'crew_call' ? t('Sections.crewCall') : t('Sections.paidGig'), j.department].filter(Boolean).join(' • ')}
      detail={<>{[j.rate, j.remote ? t('Sections.remote') : j.location].filter(Boolean).join(' • ')}</>} to={`/jobs/${j.id}`} action={t('Sections.viewJob')} />
  );
}

function Row({ photo, lead, title, line, detail, to, action }: { photo: ReturnType<typeof useStudioPhoto>; /** In place of the photo, e.g. an event's date tile. */ lead?: React.ReactNode; title: string; line: string; detail: React.ReactNode; to: string; action: string }) {
  return (
    <li className="flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      {lead ?? <div className="h-16 w-24 shrink-0 overflow-hidden rounded-md"><PhotoImg photo={photo} /></div>}
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-sm font-medium">{title}</h3>
        <p className="break-words text-xs text-text/85">{line}</p>
        {detail && <p className="flex min-w-0 items-center gap-1 break-words text-xs text-text/85">{detail}</p>}
      </div>
      <Link to={to} className={clsx(arrowLink, 'shrink-0')}>{action} <Icon name="arrow" className="size-3.5" /><span className="sr-only">: {title}</span></Link>
    </li>
  );
}

export function LearningOpportunities({ items, title, to, className }: { items: LearningItem[]; title: string; to: string; className?: string }) {
  return (
    <StudioCard aria-labelledby="discover-learning" className={clsx('flex flex-col gap-4 p-5', className)}>
      <SectionTitle id="discover-learning" to={to}>{title}</SectionTitle>
      <ul className="flex flex-col gap-3">{items.map((i) => <LearningRow key={i.id} item={i} />)}</ul>
    </StudioCard>
  );
}
