/**
 * The blended layout of the profile banner (kit feature profile_banner_blend, off to start; owner, Dec 31, 2026:
 * "Build it, show all faces"). ProfileBannerV2 keeps the pictures, the ⋯ menu and every pop-up, and hands them here while
 * this switch is on too; off, its own layout is unchanged.
 *
 *  - One row along the bottom for everything earned: the featured badge, Founding Member, the badges they pinned and their
 *    festival laurels, with "See all" for the rest. The pills beside the name and the page's own Badges row step aside.
 *  - The city and state, then how many connections they have and some of their faces, each opening that member's profile.
 *    Signed-in members only; a member can hide theirs in Settings (the data service enforces it, not this screen).
 *  - One gold button: Connect, or Message once they're connected; Invite friends on your own. ⋯ is always right beside
 *    Share, on the same line (owner, Dec 31); on a phone Share is inside ⋯, so ⋯ stays beside the last button.
 *  - From 640px everything sits on the picture and is always dark, so gold is the brand's here whatever the theme. The
 *    layout follows the room the page gives it (container widths), not the screen, so a sidebar never squeezes it.
 *  - Under 640px: the short picture, then the theme's own colors; the roles take their short titles.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getMyBadges, getPinnedBadges } from '@/core/badges';
import type { FilmLaurel } from '@/core/collab/types';
import { showsFoundingBadge } from '@/core/foundingMember';
import { fmtDate, fmtNumber, useT } from '@/core/i18n';
import type { BannerBadges, BannerLook } from '@/core/profileBanner';
import { BANNER_FACES, NO_BLEND, type BannerBlend, type BannerFace } from '@/core/profileBanner/blend';
import type { Member } from '@/core/types';
import { AiBadge, Icon, showsAiTag, UploadedPicture, useDir } from '@/design-system';
import { FoundingMedal } from '@/features/badges/FoundingMemberBadge';
import { BadgeMark } from '@/features/badges/BadgeMark';
import { InviteFriendsButton } from '@/features/billing/InviteFriendsButton';
import { MessageButton } from '@/features/collab/MessageButton';
import { ConnectButton } from '@/features/connections/ConnectButton';
import { useConnectionStates } from '@/features/connections/useConnections';
import { Medal, useBadgeName } from './BannerBadges';
import { BannerLinks, type BannerLink } from './BannerLinks';

/** On the picture the banner is dark in every theme: the brand's gold, and the ink behind it. */
const ON_PICTURE = { '--color-tungsten': '#fcc01a', '--color-ink': '#0d0d0f', '--color-success': '#9fcf9a', '--color-muted': '#cbd0d8', '--color-line': 'rgba(243,241,236,.38)' } as CSSProperties;

const BTN = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten disabled:opacity-60';
/** 44px on the banner; 34px pills on a phone, each with a 44px hit area. */
const SIZE = { wide: 'h-11 rounded-lg px-4 text-sm', phone: 'relative h-[34px] rounded-[17px] px-[11px] text-sm after:absolute after:-inset-[5px] after:content-[""]' };
const GOLD = 'border border-tungsten bg-tungsten text-ink hover:brightness-110';
const DARK = { wide: 'border border-line bg-[rgba(13,13,15,.72)] text-white hover:border-tungsten hover:text-tungsten', phone: 'border border-line bg-transparent text-text hover:border-tungsten hover:text-tungsten' };
/** The same looks for a shared button drawn inside a wrapper (Message, Invite friends). */
const INNER = '[&_button]:inline-flex [&_button]:items-center [&_button]:justify-center [&_button]:whitespace-nowrap [&_button]:border [&_button]:font-semibold [&_button]:normal-case [&_button]:tracking-normal [&_[role=status]:empty]:hidden';
const INNER_SIZE = {
  wide: '[&_button]:h-11 [&_button]:rounded-lg [&_button]:px-4 [&_button]:py-0 [&_button]:text-sm',
  phone: '[&_button]:relative [&_button]:h-[34px] [&_button]:min-h-0 [&_button]:rounded-[17px] [&_button]:px-[11px] [&_button]:py-0 [&_button]:text-sm [&_button]:after:absolute [&_button]:after:-inset-[5px] [&_button]:after:content-[""]',
};
const INNER_GOLD = '[&_button]:border-tungsten [&_button]:bg-tungsten [&_button]:text-ink [&_button:hover]:text-ink [&_button:hover]:brightness-110';
const INNER_DARK = {
  wide: '[&_button]:border-line [&_button]:bg-[rgba(13,13,15,.72)] [&_button]:text-white [&_button:hover]:border-tungsten [&_button:hover]:text-tungsten',
  phone: '[&_button]:border-line [&_button]:bg-transparent [&_button]:text-text [&_button:hover]:border-tungsten [&_button:hover]:text-tungsten',
};

export interface BlendedBannerProps {
  member: Member;
  isOwner: boolean;
  phone: boolean;
  /** From ProfileBannerV2: the pieces both layouts share. */
  avatarFace: ReactNode; bannerImage: ReactNode; roles: ReactNode; place: ReactNode; menu: ReactNode; tags?: ReactNode;
  meta: string; online: boolean; look?: BannerLook; links: readonly BannerLink[]; badges: BannerBadges; blend?: BannerBlend;
  onMemberCard: () => void; onBadges: () => void; onShare: () => void;
}

export function BlendedBanner(p: BlendedBannerProps) {
  const { t } = useT('profiles');
  const rtl = useDir() === 'rtl';
  const { member, phone, online } = p;
  const name = <>{member.displayName}{showsAiTag(member) && <AiBadge className="ms-2 align-middle text-xs" />}</>;
  const strip = <AwardsRow {...p} />;
  const connections = <Connections {...p} />;
  const dot = (className: string) => online && (
    <span role="img" aria-label={t('BannerV2.onlineNow')} title={t('BannerV2.onlineNow')} className={clsx('absolute -bottom-1 -end-1 block rounded-full border-ink bg-success', className)} />
  );
  const frame = (className: string) => (
    <div className={clsx('relative grid size-full place-items-center overflow-hidden border-[3px] border-[#EAB308] bg-ink', className)}
      style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
      {p.avatarFace}
    </div>
  );
  const showAvatar = member.showAvatar !== false;

  if (phone) {
    return (
      <div data-blend="phone">
        <div className="relative h-[120px] overflow-hidden rounded-[14px] bg-[#0d0d0f]">
          {p.bannerImage}
          <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(11,11,13,.45) 0%, rgba(11,11,13,0) 50%), linear-gradient(180deg, rgba(13,13,15,0) 45%, rgba(13,13,15,.75) 100%)' }} />
          <Crumb className="start-2.5 top-2 text-[13px] text-white" />
        </div>
        <div className={clsx('flex items-end justify-between gap-3 px-0.5', showAvatar ? '-mt-9' : 'mt-3 justify-end')}>
          {showAvatar && <div className="relative size-[76px] shrink-0" data-page-picture>{frame('rounded-[16px]')}{dot('size-4 border-[3px]')}</div>}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 pb-0.5" data-banner-actions><Actions {...p} /></div>
        </div>
        <h1 className="mt-2.5 break-words font-display text-[30px] font-semibold leading-[1.05]">{name}</h1>
        {p.roles && <p className="mt-1.5 truncate text-[15px] font-medium text-tungsten [&_a:hover]:text-text" data-banner-roles>{p.roles}</p>}
        {p.place && <p className="mt-1 flex items-center gap-1 text-[13px] leading-[1.4]"><Icon name="pin" className="size-3.5 shrink-0" />{p.place}</p>}
        <p className="mt-0.5 text-[13px] leading-[1.4] text-muted" data-banner-meta>{p.meta}</p>
        {p.tags && <div className="mt-2 flex flex-wrap gap-2 empty:hidden">{p.tags}</div>}
        {connections}
        <BannerLinks links={p.links} onMemberCard={p.onMemberCard} className="mt-3" compact />
        {strip}
      </div>
    );
  }

  return (
    <div className="@container" data-blend="wide">
      <div className="relative overflow-hidden rounded-[14px] bg-[#0d0d0f] text-white" style={ON_PICTURE}>
        {p.bannerImage}
        {/* How dark the side the words start on is stays the member's choice (Adjust banner), left or, read right to left, right; the fade under the badge row doesn't change. */}
        <div aria-hidden data-banner-overlay className="absolute inset-0 bg-[linear-gradient(var(--from-start),rgba(2,6,23,.9)_0%,rgba(2,6,23,.76)_55%,rgba(2,6,23,.38)_100%)] @min-[1000px]:bg-[linear-gradient(var(--from-start),rgba(2,6,23,.88)_0%,rgba(2,6,23,.7)_45%,rgba(2,6,23,.15)_100%)]"
          style={{ opacity: (p.look?.banner.overlay ?? 100) / 100, '--from-start': rtl ? '270deg' : '90deg' } as CSSProperties} />
        <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(13,13,15,0) 30%, rgba(13,13,15,.62) 74%, rgba(13,13,15,.9) 100%)' }} />
        <Crumb className="start-7 top-[18px] text-sm text-[#E2E8F0]" name={member.displayName} />

        <div className="relative flex min-h-[252px] flex-col justify-end gap-4 px-7 pb-6 pt-[60px] @min-[1000px]:flex-row @min-[1000px]:items-end @min-[1000px]:gap-6">
          <div className="flex min-w-0 flex-1 items-end gap-6">
            {showAvatar && <div className="relative size-[148px] shrink-0" data-page-picture>{frame('rounded-[20px]')}{dot('size-[26px] border-4')}</div>}
            <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
              <h1 className="break-words font-display text-[46px] font-semibold leading-[1.05]">{name}</h1>
              {p.roles && <p className="text-[17px] font-medium text-tungsten [&_a:hover]:text-white" data-banner-roles>{p.roles}</p>}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-[#E2E8F0]">
                {p.place && <span className="inline-flex items-center gap-1.5"><Icon name="pin" className="size-4 shrink-0" />{p.place}</span>}
                {connections}
              </div>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-sm text-muted">
                <span data-banner-meta>{p.meta}</span>
                {online && <span className="inline-flex items-center gap-1.5 font-semibold text-success"><span aria-hidden className="size-2 rounded-full bg-success" />{t('BannerV2.onlineNow')}</span>}
                {p.tags}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 @min-[1000px]:max-w-[480px] @min-[1000px]:flex-col-reverse @min-[1000px]:flex-nowrap @min-[1000px]:items-end @min-[1000px]:gap-3.5">
            <div className="flex flex-wrap items-center gap-2.5" data-banner-actions><Actions {...p} /></div>
            <BannerLinks links={p.links} onMemberCard={p.onMemberCard} className="@min-[1000px]:max-w-[380px] [&_:is(a,button)]:border [&_:is(a,button)]:border-white/20 [&_:is(a,button)]:bg-[rgba(13,13,15,.72)] [&_:is(a,button):is(:hover,:focus-visible)]:bg-[var(--brand)]" />
          </div>
        </div>
        {strip}
      </div>
    </div>
  );
}

function Crumb({ className, name }: { className: string; name?: string }) {
  const { t } = useT('profiles');
  return (
    <nav aria-label={t('BannerV2.breadcrumb')} className={clsx('absolute z-10', className)}>
      <Link to="/members" className="inline-flex min-h-8 items-center rounded-[4px] no-underline hover:text-[#fcc01a] hover:no-underline focus-visible:text-[#fcc01a]">‹ {t('BannerV2.members')}</Link>{name && ` / ${name}`}
    </nav>
  );
}

/**
 * One gold button: Connect, or Message once they're connected (or where they can't connect). Your own: Invite friends.
 * Share and ⋯ are one piece that never breaks, so a crowded row moves both to the next line, never ⋯ alone.
 */
function Actions({ member, isOwner, phone, onShare, menu }: BlendedBannerProps) {
  const { t } = useT('mod_profile_banner_blend');
  const { on, me, states } = useConnectionStates();
  const at = phone ? 'phone' : 'wide';
  const inner = (gold: boolean) => clsx('inline-flex', INNER, INNER_SIZE[at], gold ? INNER_GOLD : INNER_DARK[at]);
  const state = states[member.id]?.state ?? 'none';
  const canConnect = on && Boolean(me) && !(member.isAi && !member.isDemo);
  // On a phone Share is in ⋯, so two buttons and ⋯ fit beside the picture on the narrowest screen.
  const share = !phone && (
    <button type="button" data-banner-share onClick={onShare} aria-label={t('banner.shareLabel', { name: member.displayName })} className={clsx(BTN, SIZE.wide, DARK.wide)}>
      <Icon name="send" className="size-4" />{t('banner.share')}
    </button>
  );
  const invite = <span className={inner(true)}><InviteFriendsButton /></span>;
  const connect = <ConnectButton member={member} className={clsx(BTN, SIZE[at], state === 'sent' ? DARK[at] : GOLD)} fallback={null} showConnected />;
  const message = <span className={clsx(inner(!canConnect || state === 'connected'), 'empty:hidden')}><MessageButton member={member} /></span>;
  const pair = (last: ReactNode) => <span className={clsx('flex min-w-0 items-center', phone ? 'gap-1.5' : 'gap-2.5')} data-banner-pair>{last}{menu}</span>;
  if (phone) return isOwner ? pair(invite) : <>{connect}{pair(message)}</>;
  return isOwner ? <>{invite}{pair(share)}</> : <>{connect}{message}{pair(share)}</>;
}

/** "24 connections" and their faces. Nothing when there are none, or this reader may not see them. */
function Connections({ member, isOwner, phone, blend = NO_BLEND, place }: BlendedBannerProps) {
  const { t } = useT('mod_profile_banner_blend');
  const c = blend.connections;
  if (!c || c.count === 0) return null;
  const count = <><b className={phone ? 'font-bold text-text' : 'font-bold text-white'}>{fmtNumber(c.count)}</b> {t('banner.connections', { count: c.count })}</>;
  const Wrap = phone ? 'p' : 'span';
  const faces = c.faces.slice(0, phone ? BANNER_FACES.phone : BANNER_FACES.wide);
  return (
    <div className={clsx('flex flex-wrap items-center gap-x-2 gap-y-1', phone && 'mt-2 text-[13px]')} data-banner-connections>
      {!phone && place && <span aria-hidden className="opacity-60">·</span>}
      <Wrap className="whitespace-nowrap">{isOwner ? <Link to="/connections" className="no-underline hover:text-tungsten">{count}</Link> : count}</Wrap>
      {faces.length > 0 && (
        <ul aria-label={t('banner.faces', { name: member.displayName })} className="flex items-center">
          {faces.map((f) => <li key={f.id} className="-ms-[7px] first:ms-0"><Face face={f} /></li>)}
        </ul>
      )}
      {isOwner && blend.showConnections === false && <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="lock" className="size-3" />{t('banner.hiddenToOthers')}</span>}
    </div>
  );
}

function Face({ face }: { face: BannerFace }) {
  const initials = face.displayName.split(' ').map((w) => w[0]).slice(0, 2).join('');
  return (
    <Link to={`/members/${face.handle}`} title={face.displayName} aria-label={face.displayName}
      className="relative block size-[26px] rounded-[7px] border-2 border-ink no-underline after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] hover:z-10 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">
      <span aria-hidden className="absolute inset-0 grid place-items-center overflow-hidden rounded-[5px] text-[9px] font-semibold text-white/90" style={{ background: `linear-gradient(140deg, ${face.avatar.from}, ${face.avatar.to})` }}>
        {initials}<UploadedPicture still={face.avatar} />
      </span>
    </Link>
  );
}

/** A laurel: the award between two wreath branches, in the banner's gold. Wording stays text, so it is read and translated. */
function Branch({ flip }: { flip?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 20 56" className={clsx('h-10 w-[15px] shrink-0 text-tungsten', flip && '-scale-x-100')} fill="currentColor">
      <path d="M15 54C6 46 3 36 4 26 5 16 9 8 15 2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {[8, 15, 22, 29, 36, 43].map((y, i) => <ellipse key={y} cx={i < 3 ? 9 + i : 6 + (i - 3) * 0.6} cy={y} rx="4.2" ry="2" transform={`rotate(${-35 + i * 6} ${i < 3 ? 9 + i : 6} ${y})`} />)}
    </svg>
  );
}
export function BannerLaurel({ laurel }: { laurel: FilmLaurel }) {
  const where = [laurel.festival, laurel.year].filter(Boolean).join(' ');
  return (
    <span className="inline-flex items-center gap-1" data-laurel>
      <Branch />
      <span className="flex max-w-44 flex-col items-center text-center leading-[1.25]">
        {laurel.award && <span className="max-w-full truncate text-[13px] font-semibold text-tungsten" title={laurel.award}>{laurel.award}</span>}
        <span className={clsx('max-w-full truncate text-xs font-medium', !laurel.award && 'text-tungsten')} title={where}>{where}</span>
      </span>
      <Branch flip />
    </span>
  );
}

/** Badges, Founding Member and laurels in one row; how many fit follows the banner's own width, "See all" has the rest. */
function AwardsRow({ member, isOwner, phone, badges, blend = NO_BLEND, onBadges }: BlendedBannerProps) {
  const { t } = useT('mod_profile_banner_blend');
  const { t: tb } = useT('badges');
  const { viewer } = useViewer();
  const badgeName = useBadgeName();
  const badgesOn = isModuleOn('badges');
  const { data: pinned } = useQuery({ queryKey: ['pinned-badges', member.id], queryFn: () => getPinnedBadges(member.id), enabled: badgesOn, staleTime: 60_000 });
  const founding = showsFoundingBadge(member);
  const total = badges.all.length + Number(founding) + blend.laurels.length;
  // Your own banner with nothing on it yet: the first badge to go for, or a reminder to pin one you have.
  const { data: mine } = useQuery({ queryKey: ['my-badges', viewer.member?.id], queryFn: () => getMyBadges(viewer), enabled: badgesOn && isOwner && total === 0, staleTime: 60_000 });
  const row = phone
    ? 'mt-3.5 flex items-center gap-3 border-t border-tungsten/40 pt-2.5'
    : 'relative flex min-h-[73px] items-center justify-between gap-5 border-t border-tungsten/40 bg-[rgba(13,13,15,.55)] px-7 py-3';
  const text = 'flex flex-col whitespace-nowrap leading-[1.3]';
  const strong = clsx('text-sm font-semibold', phone ? 'text-text' : 'text-white');
  const small = 'text-xs text-tungsten';

  if (total === 0) {
    const first = mine?.find((b) => b.id === 'profile_ready');
    if (!isOwner || !mine || !first) return null;
    const none = !mine.some((b) => b.earnedAt);
    return (
      <div className={row} data-banner-awards="first">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={none ? 'opacity-50 grayscale' : undefined}><BadgeMark id="profile_ready" className="size-9 sm:size-[42px]" /></span>
          <p className="flex min-w-0 flex-col leading-[1.3]">
            <span className={strong}>{none ? t('banner.firstBadge', { badge: tb('names.profile_ready') }) : t('banner.pinTitle')}</span>
            <span className="text-xs text-muted">{none ? tb('how.profile_ready') : t('banner.pinHint')}</span>
          </p>
        </div>
      </div>
    );
  }

  const earned = new Map((pinned ?? []).map((b) => [b.id as string, b.earnedAt]));
  const items: { key: string; node: ReactNode }[] = [];
  const badge = (id: (typeof badges.all)[number], featured: boolean) => {
    const at = earned.get(id);
    const sub = featured ? t('banner.featured') : at ? t('banner.earned', { date: fmtDate(at, { month: 'short', year: 'numeric' }) }) : null;
    items.push({ key: id, node: <><Medal id={id} size="row" /><span className={text}><span className={strong}>{badgeName(id)}</span>{sub && <span className={small}>{sub}</span>}</span></> });
  };
  if (badges.featured) badge(badges.featured, true);
  if (founding) items.push({ key: 'founding', node: <span data-testid="founding-member-badge" className="inline-flex items-center gap-2.5" title={tb('founding.about')}><FoundingMedal className="size-9 shrink-0 sm:size-[42px]" /><span className={text}><span className={strong}>{tb('founding.label')}</span><span className={small}>{t('banner.joinedBefore')}</span></span></span> });
  for (const id of badges.all) if (id !== badges.featured) badge(id, false);

  return (
    <div className={row} data-banner-awards="">
      <ul aria-label={t('banner.awards')} tabIndex={phone ? 0 : undefined} className={clsx('flex min-w-0 flex-1 items-center', phone ? 'gap-5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : 'gap-[26px] overflow-hidden')}>
        {(phone ? items : items.slice(0, 3)).map((i, n) => <li key={i.key} className={clsx('shrink-0 items-center gap-2.5', !phone && n === 2 ? 'hidden @min-[860px]:flex' : 'flex')}>{i.node}</li>)}
        {(phone ? blend.laurels : blend.laurels.slice(0, 2)).map((l, n) => (
          <li key={`${l.award}|${l.festival}|${l.year}`} className={clsx('shrink-0', !phone && n === 1 && items.length > 1 && 'hidden @min-[1000px]:block')}><BannerLaurel laurel={l} /></li>
        ))}
      </ul>
      <button type="button" onClick={onBadges} aria-haspopup="dialog" aria-label={total > 1 ? t('banner.seeAllLabel', { count: total }) : undefined}
        className="min-h-11 shrink-0 text-sm font-semibold text-tungsten underline underline-offset-4 hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">
        {total > 1 ? t('banner.seeAll', { count: total }) : t('banner.details')}
      </button>
    </div>
  );
}

/** What the badge pop-up adds under the badges: Founding Member and every laurel. */
export function BlendedSheetMore({ member, laurels }: { member: Member; laurels: readonly FilmLaurel[] }) {
  const { t } = useT('mod_profile_banner_blend');
  const { t: tb } = useT('badges');
  const founding = showsFoundingBadge(member);
  return (
    <>
      {founding && (
        <div className="flex items-center gap-3.5 rounded-[18px] border border-line bg-surface-2 p-4">
          <FoundingMedal className="size-14 shrink-0" />
          <div><h3 className="text-lg font-bold">{tb('founding.label')}</h3><p className="text-sm text-muted">{tb('founding.about')}</p></div>
        </div>
      )}
      {laurels.length > 0 && (
        <section aria-label={t('sheet.laurels')} className="flex flex-col gap-3">
          <h3 className="text-xl font-bold">{t('sheet.laurels')}</h3>
          <ul className="flex flex-wrap gap-x-6 gap-y-4">
            {laurels.map((l) => <li key={`${l.award}|${l.festival}|${l.year}`}><BannerLaurel laurel={l} /></li>)}
          </ul>
        </section>
      )}
    </>
  );
}
