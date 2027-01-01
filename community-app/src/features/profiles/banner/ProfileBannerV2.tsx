/**
 * The profile banner v2 (switch profile_banner_v2, off to start; owner-approved mockup, Dec 13, 2026).
 *
 *  - The banner picture with a left-to-right dark overlay (how dark: the member's choice), the picture as a rounded square
 *    with a gold border, and the green dot while they're online (only if they show it: presence never lists the others).
 *  - Their name, the featured badge and "+N badges"; their roles, each a link to everyone with that role; their city and
 *    state, each a link to that place's live chapter or else to the members from there; the meta line; their links.
 *  - Everything else in the ⋯ menu. The owner: Edit profile, Change banner…, Change picture…, Adjust banner, Adjust
 *    picture, Share profile, Copy profile link, Choose featured badge. Everyone else: Share profile and Copy profile link.
 *  - On a phone (under 640px; iPhone.dc.html, owner-approved Dec 13, 2026) it is compact, so the tabs show on the first
 *    screen: a short rounded banner, a 76px picture overlapping it with one small action and ⋯ beside it (the page's other
 *    buttons, such as the staff links, move into ⋯), the name, small badge pills, the roles on one line, place, title and
 *    year on one muted line, and the link tiles in one row that scrolls. On wider screens everything sits on the banner.
 *    Menus and pop-ups use the theme's tokens and the member's accent (--color-tungsten).
 *  - With the blended banner's switch on as well (profile_banner_blend, BANNER-001), the same pieces go to BlendedBanner.tsx.
 *  - The year is the one the Super Admin set (member_since_year, migration 0042), else the join year. The Super Admin
 *    sets it from ⋯ (Member since year…) or the member's profile editor.
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn, setMemberPicture } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { listChapters } from '@/core/chapters';
import { useOnline } from '@/core/community/onlineStore';
import { useT } from '@/core/i18n';
import { canEditMemberImages, isSuperAdmin } from '@/core/permissions';
import { getBannerExtras, lookImageStyle, saveBannerLook, type BannerBadgeId, type BannerLook } from '@/core/profileBanner';
import { bannerBlendOn, getBannerBlend } from '@/core/profileBanner/blend';
import { usePhone } from '@/core/useMediaQuery';
import { rankedRoleLabels } from '@/core/taxonomy';
import { shortRoleTitle } from '@/core/taxonomy/shortTitles';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag, DropdownRoot, useDir } from '@/design-system';
import { PictureEditorDialog } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { AdjustDialog, type AdjustPart } from './AdjustDialog';
import { BadgePills, BadgeSheet, useBadgeName } from './BannerBadges';
import { FoundingMemberBadge } from '@/features/badges/FoundingMemberBadge';
import { BannerLinks, bannerLinks } from './BannerLinks';
import { BlendedBanner, BlendedSheetMore } from './BlendedBanner';
import { MemberCardPreview } from './MemberCardPreview';
import { MemberSinceDialog } from './MemberSince';
import { placeLinks } from './place';

/** Links on the banner: hover turns them the accent color, never underlined; no inline color that would beat the hover. */
const PLAIN_LINK = 'rounded-[4px] no-underline transition-colors duration-150 hover:text-tungsten hover:no-underline focus-visible:text-tungsten focus-visible:no-underline focus-visible:outline-none';

type Open = null | 'badges' | 'choose' | 'card' | 'banner' | 'avatar' | 'since';

/** A page link that moves into ⋯ on a phone (staff Edit and Admin). */
export interface BannerMenuLink { label: string; to: string }

export function ProfileBannerV2({ member, isOwner, actions, compactActions, menuLinks = [], fallbackBanner, tags }: {
  member: Member;
  isOwner: boolean;
  /** The page's own buttons (Invite, Connect, Message, staff Edit), drawn beside the ⋯ menu. */
  actions?: React.ReactNode;
  /** On a phone: the small buttons beside the picture instead (Invite, or Connect and Message), 34px tall. */
  compactActions?: React.ReactNode;
  /** On a phone: page links that go into ⋯ instead of the button row (staff Edit, Admin). */
  menuLinks?: readonly BannerMenuLink[];
  /** A picture for members with no banner yet (the Studio layout's cover photo); otherwise the plain backdrop. */
  fallbackBanner?: string;
  /** The blended banner only: the page's small labels (Moderator, Open to collaborate); its buttons are its own. */
  tags?: React.ReactNode;
}) {
  const { t } = useT('profiles');
  const rtl = useDir() === 'rtl';
  const { t: tb } = useT('mod_profile_banner_blend');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const refresh = useRefreshAfterPicture();
  const badgeName = useBadgeName();
  const { data: extras } = useQuery({ queryKey: ['banner-extras', member.id, version, member.bannerLook, member.bannerBadges, member.memberSinceYear], queryFn: () => getBannerExtras(viewer, member) });
  const phone = usePhone();
  const blend = bannerBlendOn();
  // Under ['connections'], so connecting or accepting refreshes the count and the faces too.
  const { data: blendData } = useQuery({ queryKey: ['connections', 'banner', member.id, account.id, version], queryFn: () => getBannerBlend(viewer, member.id), enabled: blend });
  const superAdmin = isSuperAdmin(viewer);
  const chaptersOn = isModuleOn('chapters');
  const { data: chapters } = useQuery({ queryKey: ['chapters', 'banner', version], queryFn: () => listChapters(viewer), enabled: chaptersOn && Boolean(member.location), staleTime: 60_000 });
  const online = useOnline((s) => s.ids.has(member.id));
  const [open, setOpen] = useState<Open>(null);
  const [adjust, setAdjust] = useState<AdjustPart | null>(null);
  /** While Adjust is open, the banner draws the sliders' values. */
  const [preview, setPreview] = useState<BannerLook | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState('');

  const look = preview ?? extras?.look;
  const badges = extras?.badges ?? { featured: null, all: [] };
  const roles = rankedRoleLabels(member.roles);
  const places = placeLinks(member.location, chaptersOn ? chapters ?? [] : []);
  const links = bannerLinks(member.links);
  // "<title> · since <year>" when they gave a title, otherwise "Member since <year>". The year: the Super Admin's, else the join year.
  const sinceYear = (extras && 'memberSinceYear' in extras ? extras.memberSinceYear : undefined) ?? member.memberSinceYear ?? member.joinedYear;
  const meta = member.title?.trim() ? t('BannerV2.titleSince', { title: member.title.trim(), year: sinceYear }) : t('BannerV2.since', { year: sinceYear });
  const showAvatar = member.showAvatar !== false;
  const canEditPictures = isOwner && canEditMemberImages(viewer, member);
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const profileUrl = `${window.location.origin}/members/${encodeURIComponent(member.handle)}`;

  async function save(patch: Parameters<typeof saveBannerLook>[2]): Promise<boolean> {
    setBusy(true); setErrors([]);
    const r = await saveBannerLook(viewer, member.id, patch);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return false; }
    await refresh(r);
    return true;
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(profileUrl); setNote(t('BannerV2.linkCopied')); } catch { setNote(t('BannerV2.copyFailed', { url: profileUrl })); }
  }
  async function share() {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: member.displayName, url: profileUrl }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; }
    }
    await copyLink();
  }
  const startAdjust = (part: AdjustPart) => { setErrors([]); setAdjust(part); };

  const avatarFace = (
    <>
      <span aria-hidden className={clsx('font-display text-white/90', phone ? 'text-2xl' : 'text-4xl')}>{initials}</span>
      {member.avatar.src && <img src={member.avatar.src} alt={member.displayName} data-avatar-image className="absolute inset-0 size-full" style={look ? lookImageStyle(look.picture) : { objectFit: 'cover' }} />}
    </>
  );
  const bannerImage = (member.banner.src || fallbackBanner) && (
    <img src={member.banner.src || fallbackBanner} alt="" data-banner-image className="absolute inset-0 size-full"
      style={member.banner.src && look ? lookImageStyle(look.banner) : { objectFit: 'cover' }} />
  );
  const roleLinks = roles.map((r, i) => (
    <span key={r.role.id}>
      {i > 0 && <span aria-hidden className={phone ? 'text-muted' : blend ? 'text-white/60' : 'text-[#94A3B8]'}> • </span>}
      <Link to={`/members?role=${encodeURIComponent(r.role.id)}`} className={PLAIN_LINK} title={t('BannerV2.everyoneRole', { role: r.label })}>{blend && phone ? shortRoleTitle(r.label) ?? r.label : r.label}</Link>
    </span>
  ));
  const placeEl = places.length > 0 && (
    <span data-banner-place>
      {places.map((p, i) => (
        <span key={p.text}>
          {i > 0 && ', '}
          <Link to={p.to} className={PLAIN_LINK} title={p.chapter ? t('BannerV2.chapterOf', { chapter: p.chapter }) : t('BannerV2.everyoneFrom', { place: p.text })}>{p.text}</Link>
        </span>
      ))}
    </span>
  );
  const menu = (
    <DropdownRoot modal={false}>
      <Dropdown.Trigger aria-label={t('BannerV2.more')} className={clsx(
        'grid shrink-0 place-items-center rounded-full bg-transparent leading-none hover:border-tungsten hover:text-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten',
        phone ? 'relative size-[34px] border border-line text-base after:absolute after:-inset-[5px] after:content-[""]' : clsx('size-11 border-[1.5px] text-lg', blend ? 'border-line !bg-[rgba(13,13,15,.72)]' : 'border-current'))}>
        <span aria-hidden>⋯</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} aria-label={t('BannerV2.options')}
          className="z-50 flex w-[220px] flex-col rounded-xl border border-line bg-surface p-1.5 text-sm text-text shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
          {isOwner && (
            <>
              <MenuItem asChild><Link to="/me/edit">{t('BannerV2.editProfile')}</Link></MenuItem>
              {canEditPictures && <MenuItem onSelect={() => setOpen('banner')}>{t('BannerV2.changeBanner')}</MenuItem>}
              {canEditPictures && <MenuItem onSelect={() => setOpen('avatar')}>{t('BannerV2.changePicture')}</MenuItem>}
              <MenuItem onSelect={() => startAdjust('banner')}>{t('BannerV2.adjustBanner')}</MenuItem>
              <MenuItem onSelect={() => startAdjust('picture')}>{t('BannerV2.adjustPicture')}</MenuItem>
            </>
          )}
          {/* On a phone, and on the blended banner, the page's staff links (Edit, Admin) live here instead of the button row. */}
          {(phone || blend) && menuLinks.map((l) => <MenuItem key={l.to} asChild><Link to={l.to}>{l.label}</Link></MenuItem>)}
          {/* SA-001: the Super Admin adjusts any member's banner and picture (the server logs it). */}
          {!isOwner && superAdmin && (
            <>
              <MenuItem onSelect={() => startAdjust('banner')}>{t('BannerV2.adjustBanner')}</MenuItem>
              <MenuItem onSelect={() => startAdjust('picture')}>{t('BannerV2.adjustPicture')}</MenuItem>
            </>
          )}
          <MenuItem onSelect={() => void share()}>{t('BannerV2.share')}</MenuItem>
          <MenuItem onSelect={() => void copyLink()}>{t('BannerV2.copyLink')}</MenuItem>
          {isOwner && <MenuItem onSelect={() => setOpen('choose')}>{t('BannerV2.chooseFeatured')}</MenuItem>}
          {superAdmin && <MenuItem onSelect={() => setOpen('since')}>{t('BannerV2.memberSince.menu')}</MenuItem>}
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
  const dialogs = (
    <>
      <p role="status" className="sr-only">{note}</p>
      {note && <p className={blend ? 'px-1 pt-2 text-sm text-muted' : 'px-5 pb-2 text-sm text-muted sm:absolute sm:bottom-2 sm:end-7 sm:p-0 sm:text-white/80'} aria-hidden>{note}</p>}

      {(open === 'badges' || open === 'choose') && (
        <BadgeSheet memberId={member.id} memberName={member.displayName} badges={badges} isOwner={isOwner} choosing={open === 'choose'}
          onChoose={(id: BannerBadgeId) => save({ featuredBadge: id })} onClose={() => { setOpen(null); setErrors([]); }} busy={busy} errors={errors}
          {...(blend ? { summary: tb('sheet.summary', { name: member.displayName.split(' ')[0] }), more: <BlendedSheetMore member={member} laurels={blendData?.laurels ?? []} /> } : {})} />
      )}
      {open === 'card' && look && (
        <MemberCardPreview member={member} look={look} roles={roles.map((r) => r.label).join(' • ')} meta={meta}
          featured={badges.featured ? badgeName(badges.featured) : null} onClose={() => setOpen(null)} />
      )}
      {open === 'since' && (
        <MemberSinceDialog member={member} current={(extras && 'memberSinceYear' in extras ? extras.memberSinceYear : undefined) ?? member.memberSinceYear} onClose={() => setOpen(null)} />
      )}
      {(open === 'banner' || open === 'avatar') && (
        <PictureEditorDialog
          slot={open} ownerLabel={t('PicturesSection.ownerYour')} current={open === 'banner' ? member.banner : member.avatar} initials={initials}
          owner={{ kind: 'profile', id: member.id }}
          onSave={async (p) => {
            const r = await refresh(await setMemberPicture(viewer, member.id, open, p));
            // A new image: the crop dialog opens by itself, so it can be framed right away.
            if (r.ok && p) setAdjust(open === 'banner' ? 'banner' : 'picture');
            return r;
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {adjust && look && (
        <AdjustDialog part={adjust} look={look} busy={busy} errors={errors}
          onPreview={setPreview}
          onCancel={() => { setPreview(null); setAdjust(null); setErrors([]); }}
          onDone={async (next) => {
            if (await save({ [adjust]: next[adjust] })) { setAdjust(null); setPreview(null); }
          }} />
      )}
    </>
  );

  if (blend) {
    return (
      <section aria-label={t('BannerV2.label', { name: member.displayName })} className="relative text-text" data-profile-banner="v2" data-compact={phone || undefined}>
        <BlendedBanner member={member} isOwner={isOwner} phone={phone} avatarFace={avatarFace} bannerImage={bannerImage} roles={roles.length > 0 && roleLinks} place={placeEl}
          menu={menu} tags={tags} meta={meta} online={online} look={look} links={links} badges={badges} blend={blendData}
          onMemberCard={() => setOpen('card')} onBadges={() => setOpen('badges')} onShare={() => void share()} />
        {dialogs}
      </section>
    );
  }

  if (phone) {
    // The phone layout (iPhone.dc.html): compact, so the tabs show on the first screen. The page already has its side inset.
    return (
      <section aria-label={t('BannerV2.label', { name: member.displayName })} className="relative text-text" data-profile-banner="v2" data-compact>
        <div className="relative h-[120px] overflow-hidden rounded-[14px] bg-[#1E293B]">
          {bannerImage}
          <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(11,11,13,0.45) 0%, rgba(11,11,13,0) 50%)' }} />
          <nav aria-label={t('BannerV2.breadcrumb')} className="absolute start-2.5 top-2 z-10 text-[13px] text-white">
            <Link to="/members" className={clsx(PLAIN_LINK, 'inline-flex min-h-8 items-center')}>‹ {t('BannerV2.members')}</Link>
          </nav>
        </div>

        <div className={clsx('flex items-end justify-between gap-3 px-0.5', showAvatar ? '-mt-9' : 'mt-3 justify-end')}>
          {showAvatar && (
            <div className="relative size-[76px] shrink-0" data-page-picture>
              <div className="relative grid size-full place-items-center overflow-hidden rounded-[16px] border-[3px] border-[#EAB308] bg-ink"
                style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
                {avatarFace}
              </div>
              {/* Online: the dot on the picture only; no "Online now" line on a phone. */}
              {online && <span role="img" aria-label={t('BannerV2.onlineNow')} title={t('BannerV2.onlineNow')} className="absolute -bottom-1 -end-1 block size-4 rounded-full border-[3px] border-ink bg-success" />}
            </div>
          )}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 pb-0.5" data-banner-actions>
            {compactActions}
            {menu}
          </div>
        </div>

        <h1 className="mt-2.5 break-words font-display text-[30px] font-semibold leading-[1.05]">
          {member.displayName}{showsAiTag(member) && <AiBadge className="align-middle text-xs" />}
        </h1>
        <FoundingMemberBadge member={member} className="mt-2 self-start" />
        {badges.featured && <div className="mt-2"><BadgePills badges={badges} onOpen={() => setOpen('badges')} compact /></div>}
        {roles.length > 0 && <p className="mt-2 truncate text-[15px]" data-banner-roles>{roleLinks}</p>}
        <p className="mt-1 text-[13px] leading-[1.4] text-muted">
          {placeEl}{placeEl && <span aria-hidden> · </span>}<span data-banner-meta>{meta}</span>
        </p>
        <BannerLinks links={links} onMemberCard={() => setOpen('card')} className="mt-3" compact />
        {/* A page without phone buttons (the classic profile) keeps its own row, below. */}
        {compactActions === undefined && actions && <div className="mt-4 flex flex-wrap items-center gap-2.5">{actions}</div>}
        {dialogs}
      </section>
    );
  }

  return (
    <section aria-label={t('BannerV2.label', { name: member.displayName })} className="relative text-text sm:text-white" data-profile-banner="v2">
      {/* The banner picture: a strip on top on a phone, the whole banner on wider screens. */}
      <div className="absolute inset-x-0 top-0 h-[200px] overflow-hidden bg-[#1E293B] sm:bottom-0 sm:h-auto sm:rounded-[14px]">
        {bannerImage}
        <div aria-hidden className="absolute inset-0 hidden sm:block"
          style={{ background: `linear-gradient(${rtl ? 270 : 90}deg, rgba(2,6,23,0.88) 0%, rgba(2,6,23,0.7) 45%, rgba(2,6,23,0.15) 100%)`, opacity: (look?.banner.overlay ?? 100) / 100 }} data-banner-overlay />
        <div aria-hidden className="absolute inset-0 sm:hidden" style={{ background: 'linear-gradient(180deg, transparent 40%, var(--color-ink) 100%)' }} />
      </div>
      <nav aria-label={t('BannerV2.breadcrumb')} className="absolute start-5 top-3.5 z-10 text-sm text-white sm:start-7 sm:top-[18px] sm:text-[#E2E8F0]">
        <Link to="/members" className={PLAIN_LINK}>‹ {t('BannerV2.members')}</Link><span className="hidden sm:inline"> / {member.displayName}</span>
      </nav>

      <div className="relative flex flex-col gap-2.5 px-5 pb-6 pt-[136px] sm:min-h-[272px] sm:flex-row sm:items-end sm:gap-6 sm:px-7 sm:pb-[22px] sm:pt-[60px]">
        {showAvatar && (
          <div className="relative size-28 shrink-0 sm:size-[148px]" data-page-picture>
            <div className="relative grid size-full place-items-center overflow-hidden rounded-[18px] border-[3px] border-[#EAB308] sm:rounded-[20px]"
              style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
              {avatarFace}
            </div>
            {online && <span role="img" aria-label={t('BannerV2.onlineNow')} title={t('BannerV2.onlineNow')} className="absolute -bottom-1 -end-1 block size-[26px] rounded-full border-4 border-ink bg-success" />}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-1.5 sm:self-stretch sm:justify-end">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            <h1 className="mt-1 font-display text-[38px] font-semibold leading-[1.05] sm:mt-0 sm:text-[46px]">
              {member.displayName}{showsAiTag(member) && <AiBadge className="align-middle text-xs" />}
            </h1>
            <BadgePills badges={badges} onOpen={() => setOpen('badges')} />
            <FoundingMemberBadge member={member} />
          </div>
          {roles.length > 0 && <p className="text-[15px] sm:text-base" data-banner-roles>{roleLinks}</p>}
          <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-sm text-muted sm:text-[#E2E8F0]">
            {placeEl}
            <span data-banner-meta>{meta}</span>
            {online && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-success">
                <span aria-hidden className="size-2 rounded-full bg-success" />{t('BannerV2.onlineNow')}
              </span>
            )}
          </div>
          <BannerLinks links={links} onMemberCard={() => setOpen('card')} className="mt-0.5" />
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-2.5 sm:mt-0 sm:flex-nowrap sm:pb-0.5">
          {actions}
          {menu}
        </div>
      </div>
      {dialogs}
    </section>
  );
}

function MenuItem({ children, onSelect, asChild }: { children: React.ReactNode; onSelect?: () => void; asChild?: boolean }) {
  return (
    <Dropdown.Item asChild={asChild} onSelect={onSelect}
      className={clsx('flex min-h-[42px] cursor-pointer select-none items-center rounded-lg px-3 text-start text-text no-underline outline-none',
        'data-[highlighted]:bg-surface-2 data-[highlighted]:text-tungsten')}>
      {children}
    </Dropdown.Item>
  );
}
