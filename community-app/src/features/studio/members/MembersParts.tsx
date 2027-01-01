/**
 * Pieces of the Studio Members page (Joey's mockup, 2026-11-16): the stats row, member cards (grid and list),
 * People Near You and the Member Spotlight. Real members only: a picture is always the member's own.
 */
import { ConnectButton } from '@/features/connections/ConnectButton';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { CommunityStats } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { useLiveFor } from '@/core/live/status';
import type { NearbyMember } from '@/core/community';
import { removeSpotlight, saveSpotlight, saveStatsMin, setVerified, toggleSavedMember, type SpotlightPick } from '@/core/directory';
import { setFoundingMember } from '@/core/foundingMember';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { rankedRoleLabels } from '@/core/taxonomy';
import { shortRoleTitle } from '@/core/taxonomy/shortTitles';
import { FitLine } from './FitLine';
import { AVAILABILITY_LABELS, type Member, type MemberAvailability } from '@/core/types';
import { AiBadge, Icon, inputClass, QuietBoundary, showsAiTag } from '@/design-system';
import { useOnline } from '@/features/community/OnlinePresence';
import { isModuleOn } from '@/core/api';
import { MemberPhoto, MiniIcon, plainText } from '../discover/bits';
import { FoundingMemberBadge } from '@/features/badges/FoundingMemberBadge';
import { outlineButton, SectionTitle, smallOutline, StudioCard } from '../kit';
import { fmtNumber, t as tr, useT } from '@/core/i18n';

type IconName = Parameters<typeof Icon>[0]['name'];
const primaryRole = (m: Pick<Member, 'roles'>) => rankedRoleLabels(m.roles)[0]?.label;
const city = (location: string | undefined) => (location ?? '').trim();
/** 'Available for work' and the like, in the language on screen. */
export const availabilityText = (a: MemberAvailability) => tr(`studioMembers:availability.${a}`, { defaultValue: AVAILABILITY_LABELS[a] });

/** Whether the gold check shows: never beside the "AI" label, so nobody takes an AI account for a checked person (GUIDES-002). */
export const isCheckShown = (m: { verified?: boolean; isAi?: boolean; aiTagOff?: boolean }): boolean => Boolean(m.verified) && !showsAiTag(m);

/** The gold check beside a verified member's name. */
export function VerifiedCheck({ className = 'size-4' }: { className?: string }) {
  const { t } = useT('studioMembers');
  return (
    <span className="inline-flex shrink-0 text-tungsten" title={t('Parts.verified')}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={className}><path fill="currentColor" d="M12 2l2.4 1.8 3-.2 1 2.8 2.5 1.7-.8 2.9.8 2.9-2.5 1.7-1 2.8-3-.2L12 22l-2.4-1.8-3 .2-1-2.8L3.1 15.9l.8-2.9-.8-2.9 2.5-1.7 1-2.8 3 .2z" /><path d="M8 12.2l2.6 2.6L16 9.4" fill="none" stroke="#0b0b0d" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span className="sr-only">{t('Parts.verified')}</span>
    </span>
  );
}

// Stats row ----------------------------------------------------------------------------------------------------

/** Each stat's label is studioMembers.json Parts.stats.<key>. */
const STATS: { key: keyof CommunityStats; icon: IconName }[] = [
  { key: 'members', icon: 'members' },
  { key: 'states', icon: 'pin' },
  { key: 'countries', icon: 'globe' },
  { key: 'projects', icon: 'clapper' },
  { key: 'events', icon: 'calendar' },
];

/**
 * Live counts. A count below the Super Admin's number stays hidden (Joey, 2026-11-16: so a small launch doesn't look
 * empty); the Super Admin sees every count, the hidden ones marked, and can change the number here.
 */
export function StatsRow({ stats }: { stats: CommunityStats }) {
  const { viewer } = useViewer();
  const admin = isSuperAdmin(viewer);
  const { t } = useT('studioMembers');
  const min = stats.statsMin ?? 50;
  const shown = STATS.filter((s) => typeof stats[s.key] === 'number' && (admin || (stats[s.key] as number) >= min));
  const [editing, setEditing] = useState(false);
  if (!shown.length) return null;
  return (
    <StudioCard as="div" className="flex flex-col gap-3 px-4 py-4 sm:px-6">
      {/* Joey's mockup (Nov 16): bold Inter numbers above the label (Cormorant's old-style figures made 31 read "3I"),
          even columns with thin dividers. Real counts, with thousands separators. */}
      <dl className="grid grid-cols-2 gap-y-4 sm:flex sm:items-stretch">
        {shown.map((s) => {
          const n = stats[s.key] as number;
          const hidden = n < min;
          return (
            <div key={s.key} title={admin && hidden ? t('Parts.hiddenTitle') : undefined}
              className={clsx('flex min-w-0 items-center gap-2.5 px-2 sm:flex-1 sm:justify-center sm:border-s sm:border-line sm:first:border-s-0', admin && hidden && 'opacity-55')}>
              <Icon name={s.icon} className="size-7 shrink-0 text-tungsten [stroke-width:1.4]" />
              <div className="flex min-w-0 flex-col">
                <dt className="order-2 break-words text-sm text-text/85">{t(`Parts.stats.${s.key}`)}{admin && hidden && <span className="sr-only">{t('Parts.hiddenSr')}</span>}</dt>
                <dd className="order-1 text-[1.35rem] font-bold leading-tight tabular-nums">{fmtNumber(n)}</dd>
              </div>
            </div>
          );
        })}
      </dl>
      {admin && (editing ? <StatsMinForm current={min} onDone={() => setEditing(false)} /> : (
        <button type="button" onClick={() => setEditing(true)} className="self-start text-start text-xs font-medium text-tungsten hover:underline">
          {min > 1 ? `${t('Parts.countsHidden', { min: fmtNumber(min) })}${shown.some((s) => (stats[s.key] as number) < min) ? t('Parts.dimmed') : ''}` : t('Parts.allShown')} · {t('Parts.change')}
        </button>
      ))}
    </StudioCard>
  );
}

function StatsMinForm({ current, onDone }: { current: number; onDone: () => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [value, setValue] = useState(String(current));
  const { t } = useT('studioMembers');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => saveStatsMin(viewer, Number(value)),
    onSuccess: async (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('Parts.failed'));
      await qc.invalidateQueries({ queryKey: ['community-stats'] });
      onDone();
    },
  });
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label className="flex flex-col gap-1 text-xs text-text/85">{t('Parts.hideUnder')}
        <input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} className={clsx(inputClass, 'w-28 py-1.5')} />
      </label>
      <button type="submit" className={smallOutline} disabled={save.isPending}>{t('Parts.save')}</button>
      <button type="button" className="text-xs text-text/85 hover:underline" onClick={onDone}>{t('Parts.cancel')}</button>
      {error && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
    </form>
  );
}

// Member cards -------------------------------------------------------------------------------------------------

function SaveButton({ member, saved }: { member: Member; saved: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: () => toggleSavedMember(viewer, member.id),
    onSuccess: (r) => { if (r.ok) void qc.invalidateQueries({ queryKey: ['saved-members'] }); },
  });
  const { t } = useT('studioMembers');
  if (!viewer.member || viewer.member.id === member.id) return null;
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={t('Parts.saveMember', { name: member.displayName })}
      disabled={toggle.isPending}
      onClick={() => toggle.mutate()}
      className="grid size-8 place-items-center rounded-md bg-ink/70 text-tungsten transition hover:bg-ink"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round"><path d="M6 3h12v18l-6-4.5L6 21z" /></svg>
    </button>
  );
}

/** Staff only: give or take the verified check, and put a member in the spotlight. */
function StaffMenu({ member, inSpotlight }: { member: Member; inSpotlight: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('studioMembers');
  const after = async (r: { ok: boolean; errors?: string[] }) => {
    if (!r.ok) return setError(r.errors?.[0] ?? t('Parts.failed'));
    setError(null);
    await qc.invalidateQueries();
  };
  const verify = useMutation({ mutationFn: () => setVerified(viewer, member.id, !member.verified), onSuccess: after });
  const spot = useMutation({ mutationFn: () => (inSpotlight ? removeSpotlight(viewer, member.id) : saveSpotlight(viewer, member.id, '')), onSuccess: after });
  // The Founding Member badge (founding_member_badge): the Super Admin grants or revokes it by hand; the change is audited.
  const { t: tb } = useT('badges');
  const founding = useMutation({ mutationFn: () => setFoundingMember(viewer, member.id, member.foundingMember ? 'revoked' : 'granted'), onSuccess: after });
  const canSetFounding = isSuperAdmin(viewer) && isModuleOn('founding_member_badge') && !member.cardOnly;
  if (!canModerate(viewer) || member.isAi) return null;
  return (
    <details className="w-full text-xs">
      <summary className="cursor-pointer text-text/85 hover:text-text">{t('Parts.staff')}<span className="sr-only">: {member.displayName}</span></summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={smallOutline} disabled={verify.isPending} onClick={() => verify.mutate()}>
          {member.verified ? t('Parts.removeCheck') : t('Parts.verify')}<span className="sr-only">: {member.displayName}</span>
        </button>
        <button type="button" className={smallOutline} disabled={spot.isPending} onClick={() => spot.mutate()}>
          {inSpotlight ? t('Parts.unspotlight') : t('Parts.spotlight')}<span className="sr-only">: {member.displayName}</span>
        </button>
        {canSetFounding && (
          <button type="button" className={smallOutline} disabled={founding.isPending} onClick={() => founding.mutate()}>
            {member.foundingMember ? tb('founding.revoke') : tb('founding.grant')}<span className="sr-only">: {member.displayName}</span>
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </details>
  );
}

function SkillPills({ member, align = 'center' }: { member: Member; align?: 'center' | 'start' }) {
  const { t } = useT('studioMembers');
  const pills = (member.skills?.length ? member.skills : rankedRoleLabels(member.roles).slice(1).map((r) => r.label)).slice(0, 3);
  if (!pills.length) return null;
  return (
    <ul className={clsx('flex flex-wrap gap-1.5', align === 'center' ? 'justify-center' : 'justify-start')} aria-label={t('Parts.skillsOf', { name: member.displayName })}>
      {pills.map((p) => <li key={p} className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs">{p}</li>)}
    </ul>
  );
}

function OnlinePill({ id }: { id: string }) {
  const online = useOnline((s) => s.ids.has(id));
  const { t } = useT('studioMembers');
  if (!online) return null;
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/75 px-2 py-0.5 text-xs font-medium text-text"><span aria-hidden className="size-2 rounded-full bg-success" />{t('Parts.online')}</span>;
}

type MemberCardProps = {
  member: Member; saved: boolean; inSpotlight: boolean; layout: 'grid' | 'list';
  /** Where the role opens instead of the directory: a Room's own member list filtered to that role (Room Members tab). */
  roleTo?: (roleId: string) => string;
  /** Extra lines under the card's button, for the page it sits on: a connection's Decline, a Room reel, staff tools. */
  footer?: ReactNode;
};

/** One member card; a crash in one card leaves the rest of the directory working (code check H2). */
export function MemberCard(props: MemberCardProps) {
  return <QuietBoundary name="MemberCard"><MemberCardInner {...props} /></QuietBoundary>;
}

/**
 * A live member's LIVE badge, bigger on the Members cards (Joey, Nov 16: "make the Live Badge bigger"), and a link to
 * their stream (Joey: "Yes, add that"): a tap on it opens the stream, with a tap area 44px high, and the keyboard and
 * screen readers reach it too. The photo keeps the red outline and leaves the badge to this.
 */
function WatchLiveBadge({ member, sessionId, title, className }: { member: Member; sessionId: string; title: string; className: string }) {
  const { t } = useT('studioMembers');
  return (
    <Link to={`/live/${sessionId}`} className={clsx('absolute z-[3] inline-flex h-11 items-center rounded-lg px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white', className)}>
      <span aria-hidden className="live-badge" style={{ position: 'static', transform: 'none', fontSize: '15px', padding: '0.32em 0.65em' }}>
        <span className="live-badge-dot" />{t('ui:LiveBadge.live')}
      </span>
      <span className="sr-only">{t('WatchLiveBadge.watch', { name: member.displayName, title })}</span>
    </Link>
  );
}

function MemberCardInner({ member, saved, inSpotlight, layout, roleTo, footer }: MemberCardProps) {
  // While the member is live their card gets the LIVE red outline (Joey, Nov 16: "Members cards ... that are live
  // should get a red outline").
  const live = useLiveFor({ type: 'member', id: member.id });
  const liveRing = live ? 'border-[var(--live-red)] ring-1 ring-[var(--live-red)]' : 'border-line';
  const primary = rankedRoleLabels(member.roles)[0];
  const role = primary?.label;
  const { t } = useT('studioMembers');
  // Primary role on one line, city on the next (Joey, Nov 27), each kept to its line: see FitLine.
  const where = city(member.location);
  // Role and city as links to everyone with that role or from there (Joey, Nov 28; switch member_card_links, off at first).
  const links = isModuleOn('member_card_links');
  // Inside a Room the role always opens that Room's list filtered to it, as the Room's member rows did before cards.
  const roleHref = primary && roleTo ? roleTo(primary.role.id) : links && primary ? `/members?role=${encodeURIComponent(primary.role.id)}` : undefined;
  const roleLine = role ? (
    <FitLine text={role} short={shortRoleTitle(role)} className="text-sm text-text/85"
      to={roleHref} label={roleTo ? t('ui:RoleLine.everyoneInSpace', { role }) : roleHref ? t('Parts.everyoneRole', { role }) : undefined} />
  ) : null;
  const cityLine = where ? (
    <FitLine text={where} className="text-sm text-text/85"
      to={links ? `/members?location=${encodeURIComponent(where)}` : undefined} label={links ? t('Parts.everyoneFrom', { place: where }) : undefined} />
  ) : null;
  // Connect replaces View profile while Connections is on (Builder 2, 2026-11-16).
  const profile = (
    <ConnectButton member={member} className={clsx(smallOutline, 'px-4')} fallback={(
      <Link to={`/members/${member.handle}`} className={clsx(smallOutline, 'px-4')}>
        {t('Parts.viewProfile')}<span className="sr-only">: {member.displayName}</span>
      </Link>
    )} />
  );
  if (layout === 'list') {
    return (
      // The row wraps instead of squeezing: the text column keeps at least 12rem (it used to collapse to one
      // letter wide when the staff menu took the full row), and the staff menu sits on its own line below.
      <li className={clsx('flex flex-col gap-2 rounded-xl border bg-surface p-3', liveRing)} data-testid="member-list-row" data-live={live ? '' : undefined}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="relative shrink-0">
            <MemberPhoto member={member} to={`/members/${member.handle}`} className="size-16 shrink-0 rounded-[22%]" initialsClass="text-xl" ownBadge />
            {live && <WatchLiveBadge member={member} sessionId={live.id} title={live.title} className="-bottom-5 left-1/2 -translate-x-1/2" />}
          </span>
          <div className="min-w-[12rem] flex-1 basis-56" data-testid="member-list-text">
            <h3 className="flex items-center gap-1.5 text-lg font-medium leading-tight"><span className="min-w-0 break-words">{member.displayName}{showsAiTag(member) && <AiBadge />}</span>{isCheckShown(member) && <VerifiedCheck />}<FoundingMemberBadge member={member} variant="mark" /></h3>
            {roleLine}
            {cityLine}
            <div className="mt-1 flex flex-wrap items-center gap-2"><OnlinePill id={member.id} />{member.availability && <span className="text-xs text-success">{availabilityText(member.availability)}</span>}</div>
            <div className="mt-2 hidden md:block"><SkillPills member={member} align="start" /></div>
          </div>
          <div className="ms-auto flex flex-wrap items-center gap-2">{profile}<SaveButton member={member} saved={saved} /></div>
        </div>
        {footer && <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm" data-testid="member-card-footer">{footer}</div>}
        <StaffMenu member={member} inSpotlight={inSpotlight} />
      </li>
    );
  }
  return (
    <li className={clsx('flex flex-col overflow-hidden rounded-xl border bg-surface', liveRing)} data-live={live ? '' : undefined}>
      <div className="relative">
        <MemberPhoto member={member} to={`/members/${member.handle}`} className="aspect-[4/3] w-full" liveInside ownBadge dot={false} />
        {live && <WatchLiveBadge member={member} sessionId={live.id} title={live.title} className="bottom-0 end-1.5" />}
        <span className="absolute bottom-2 start-2"><OnlinePill id={member.id} /></span>
        <span className="absolute end-2 top-2"><SaveButton member={member} saved={saved} /></span>
      </div>
      <div className="flex flex-1 flex-col items-center gap-1.5 p-3 text-center">
        <h3 className="flex max-w-full items-center gap-1.5 text-lg font-medium leading-tight"><span className="min-w-0 break-words">{member.displayName}{showsAiTag(member) && <AiBadge />}</span>{isCheckShown(member) && <VerifiedCheck />}<FoundingMemberBadge member={member} variant="mark" /></h3>
        {(role || where) && (
          <div className="flex w-full flex-col items-center leading-snug">
            {roleLine}
            {cityLine}
          </div>
        )}
        {member.availability && <p className="text-xs text-success">{availabilityText(member.availability)}</p>}
        <SkillPills member={member} />
        <div className="mt-auto pt-2">{profile}</div>
        {footer && <div className="flex w-full flex-col items-center gap-1.5 border-t border-line pt-2 text-sm" data-testid="member-card-footer">{footer}</div>}
        <StaffMenu member={member} inSpotlight={inSpotlight} />
      </div>
    </li>
  );
}

/**
 * Placeholder cards while the directory first loads, in the shape of the cards that follow (photo, name, role line,
 * button), so the page doesn't show a big blank box (Joey, 2026-11-28). List rows keep the rounded-square photo.
 */
export function MemberCardSkeletons({ layout, count = 8 }: { layout: 'grid' | 'list'; count?: number }) {
  const { t } = useT('studioMembers');
  const bar = 'animate-pulse rounded bg-surface-2';
  return (
    <div role="status" aria-busy="true" data-testid="member-card-skeletons">
      <span className="sr-only">{t('common:loading')}</span>
      <ul aria-hidden className={layout === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4' : 'flex flex-col gap-3'}>
        {Array.from({ length: count }, (_, i) => layout === 'list' ? (
          <li key={i} className="flex items-center gap-4 rounded-xl border border-line bg-surface p-3">
            <span className={clsx(bar, 'size-16 shrink-0 rounded-[22%]')} />
            <span className="flex flex-1 flex-col gap-2"><span className={clsx(bar, 'h-4 w-40')} /><span className={clsx(bar, 'h-3 w-28')} /></span>
            <span className={clsx(bar, 'h-9 w-28 rounded-lg')} />
          </li>
        ) : (
          <li key={i} className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface">
            <span className={clsx(bar, 'aspect-[4/3] w-full rounded-none')} />
            <span className="flex flex-col items-center gap-2 p-3"><span className={clsx(bar, 'h-4 w-32')} /><span className={clsx(bar, 'h-3 w-24')} /><span className={clsx(bar, 'mt-2 h-9 w-28 rounded-lg')} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// People Near You ----------------------------------------------------------------------------------------------

export function PeopleNearYou({ people, myCity }: { people: NearbyMember[]; myCity: string }) {
  const mine = myCity.split(',')[0]?.trim().toLowerCase();
  const { t } = useT('studioMembers');
  return (
    <StudioCard aria-labelledby="members-near" className="flex flex-col gap-4 p-5">
      <SectionTitle id="members-near">{t('Parts.near')}</SectionTitle>
      {/* As many across as fit, so names wrap whole rather than being cut (Joey: nothing cut off). */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-3">
        {people.slice(0, 4).map((m) => {
          const same = m.location.split(',')[0]?.trim().toLowerCase() === mine;
          return (
            <li key={m.id} className="flex flex-col items-center gap-1 text-center">
              <Link to={`/members/${m.handle}`} className="flex w-full flex-col items-center gap-1 hover:text-tungsten">
                <MemberPhoto member={m} className="aspect-square w-full rounded-[22%]" initialsClass="text-lg" />
                <span className="w-full break-words text-xs font-medium">{m.displayName}</span>
              </Link>
              <span className="inline-flex max-w-full items-center gap-1 break-words rounded-md border border-tungsten/70 px-1.5 py-0.5 text-[11px] text-tungsten">
                <MiniIcon name="pin" className="size-3" />{same ? t('Parts.sameCity') : m.location.split(',')[0]}
              </span>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

// Member Spotlight ---------------------------------------------------------------------------------------------

export function MemberSpotlight({ picks, members }: { picks: SpotlightPick[]; members: Member[] }) {
  const shown = picks.map((p) => ({ pick: p, member: members.find((m) => m.id === p.memberId) })).filter((x): x is { pick: SpotlightPick; member: Member } => Boolean(x.member));
  const [index, setIndex] = useState(0);
  const { t } = useT('studioMembers');
  if (!shown.length) return null;
  const current = shown[index % shown.length]!;
  const m = current.member;
  const line = current.pick.blurb || plainText(m.bio);
  return (
    <StudioCard aria-labelledby="members-spotlight" className="flex flex-col gap-4 p-5">
      <h2 id="members-spotlight" className="flex items-center gap-2 font-display text-[1.6rem] leading-tight">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 text-tungsten" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></svg>
        {t('Parts.spotlightTitle')}
      </h2>
      <div className="flex gap-4" aria-live="polite">
        <MemberPhoto member={m} to={`/members/${m.handle}`} className="aspect-[4/5] w-28 shrink-0 self-start rounded-lg" initialsClass="text-3xl" dot="inside" />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="flex items-center gap-1.5 text-lg font-medium leading-tight"><span className="min-w-0 break-words">{m.displayName}{showsAiTag(m) && <AiBadge />}</span>{isCheckShown(m) && <VerifiedCheck />}<FoundingMemberBadge member={m} variant="mark" /></h3>
          {primaryRole(m) && <p className="text-sm text-text/85">{primaryRole(m)}</p>}
          {/* About 4 lines; View profile has the rest (Joey, 2026-11-16: the long bios stretched this card). */}
          {line && <p className="line-clamp-4 break-words text-sm text-text/85">{line}</p>}
          {/* View profile stays here because the bio is cut short; Connect sits beside it (Builder 2). */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Link to={`/members/${m.handle}`} className={clsx(outlineButton, 'px-4 py-1.5')}>{t('Parts.viewProfile')} <Icon name="arrow" className="size-4" /><span className="sr-only">: {m.displayName}</span></Link>
            <ConnectButton member={m} className={clsx(outlineButton, 'px-4 py-1.5')} fallback={null} />
          </div>
        </div>
      </div>
      {shown.length > 1 && (
        <div role="group" aria-label={t('Parts.spotlightMembers')} className="flex justify-center gap-2">
          {shown.map((s, i) => (
            <button key={s.member.id} type="button" aria-pressed={i === index % shown.length} aria-label={t('Parts.show', { name: s.member.displayName })} onClick={() => setIndex(i)}
              className={clsx('size-2.5 rounded-full transition', i === index % shown.length ? 'bg-tungsten' : 'bg-line hover:bg-text/60')} />
          ))}
        </div>
      )}
    </StudioCard>
  );
}

