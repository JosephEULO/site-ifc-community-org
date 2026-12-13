/**
 * The profile banner v2 (switch profile_banner_v2, off to start; owner-approved mockup, Dec 13, 2026).
 *
 *  - The banner picture with a left-to-right dark overlay (how dark: the member's choice), the picture as a rounded square
 *    with a gold border, and the green dot while they're online (only if they show it: presence never lists the others).
 *  - Their name, the featured badge and "+N badges"; their roles, each a link to everyone with that role; their city and
 *    state, each a link to that place's live chapter or else to the members from there; the meta line; their links.
 *  - Everything else in the ⋯ menu. The owner: Edit profile, Change banner…, Change picture…, Adjust banner, Adjust
 *    picture, Share profile, Copy profile link, Choose featured badge. Everyone else: Share profile and Copy profile link.
 *  - On a phone the banner sits on top and the picture overlaps it (Phone.dc.html); on wider screens everything sits on
 *    the banner. Menus and pop-ups use the theme's tokens and the member's accent (--color-tungsten).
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
import { canEditMemberImages } from '@/core/permissions';
import { getBannerExtras, lookImageStyle, saveBannerLook, type BannerBadgeId, type BannerLook } from '@/core/profileBanner';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag } from '@/design-system';
import { PictureEditorDialog } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { AdjustDialog, type AdjustPart } from './AdjustDialog';
import { BadgePills, BadgeSheet, useBadgeName } from './BannerBadges';
import { BannerLinks, bannerLinks } from './BannerLinks';
import { MemberCardPreview } from './MemberCardPreview';
import { placeLinks } from './place';

/** Links on the banner: hover turns them the accent color, never underlined; no inline color that would beat the hover. */
const PLAIN_LINK = 'rounded-[4px] no-underline transition-colors duration-150 hover:text-tungsten hover:no-underline focus-visible:text-tungsten focus-visible:no-underline focus-visible:outline-none';

type Open = null | 'badges' | 'choose' | 'card' | 'banner' | 'avatar';

export function ProfileBannerV2({ member, isOwner, actions, fallbackBanner }: {
  member: Member;
  isOwner: boolean;
  /** The page's own buttons (Invite, Connect, Message, staff Edit), drawn beside the ⋯ menu. */
  actions?: React.ReactNode;
  /** A picture for members with no banner yet (the Studio layout's cover photo); otherwise the plain backdrop. */
  fallbackBanner?: string;
}) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const refresh = useRefreshAfterPicture();
  const badgeName = useBadgeName();
  const { data: extras } = useQuery({ queryKey: ['banner-extras', member.id, version, member.bannerLook, member.bannerBadges], queryFn: () => getBannerExtras(viewer, member) });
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
  // "<title> · since <year>" when they gave a title, otherwise "Member since <year>".
  const meta = member.title?.trim() ? t('BannerV2.titleSince', { title: member.title.trim(), year: member.joinedYear }) : t('BannerV2.since', { year: member.joinedYear });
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

  return (
    <section aria-label={t('BannerV2.label', { name: member.displayName })} className="relative text-text sm:text-white" data-profile-banner="v2">
      {/* The banner picture: a strip on top on a phone, the whole banner on wider screens. */}
      <div className="absolute inset-x-0 top-0 h-[200px] overflow-hidden bg-[#1E293B] sm:bottom-0 sm:h-auto sm:rounded-[14px]">
        {(member.banner.src || fallbackBanner) && (
          <img src={member.banner.src || fallbackBanner} alt="" data-banner-image className="absolute inset-0 size-full"
            style={member.banner.src && look ? lookImageStyle(look.banner) : { objectFit: 'cover' }} />
        )}
        <div aria-hidden className="absolute inset-0 hidden sm:block"
          style={{ background: 'linear-gradient(90deg, rgba(2,6,23,0.88) 0%, rgba(2,6,23,0.7) 45%, rgba(2,6,23,0.15) 100%)', opacity: (look?.banner.overlay ?? 100) / 100 }} data-banner-overlay />
        <div aria-hidden className="absolute inset-0 sm:hidden" style={{ background: 'linear-gradient(180deg, transparent 40%, var(--color-ink) 100%)' }} />
      </div>
      <nav aria-label={t('BannerV2.breadcrumb')} className="absolute left-5 top-3.5 z-10 text-sm text-white sm:left-7 sm:top-[18px] sm:text-[#E2E8F0]">
        <Link to="/members" className={PLAIN_LINK}>‹ {t('BannerV2.members')}</Link><span className="hidden sm:inline"> / {member.displayName}</span>
      </nav>

      <div className="relative flex flex-col gap-2.5 px-5 pb-6 pt-[136px] sm:min-h-[272px] sm:flex-row sm:items-end sm:gap-6 sm:px-7 sm:pb-[22px] sm:pt-[60px]">
        {showAvatar && (
          <div className="relative size-28 shrink-0 sm:size-[148px]" data-page-picture>
            <div className="relative grid size-full place-items-center overflow-hidden rounded-[18px] border-[3px] border-[#EAB308] sm:rounded-[20px]"
              style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
              <span aria-hidden className="font-display text-4xl text-white/90">{initials}</span>
              {member.avatar.src && <img src={member.avatar.src} alt={member.displayName} data-avatar-image className="absolute inset-0 size-full" style={look ? lookImageStyle(look.picture) : { objectFit: 'cover' }} />}
            </div>
            {online && <span role="img" aria-label={t('BannerV2.onlineNow')} title={t('BannerV2.onlineNow')} className="absolute -bottom-1 -right-1 block size-[26px] rounded-full border-4 border-ink bg-success" />}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-1.5 sm:self-stretch sm:justify-end">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            <h1 className="mt-1 font-display text-[38px] font-semibold leading-[1.05] sm:mt-0 sm:text-[46px]">
              {member.displayName}{showsAiTag(member) && <AiBadge className="ms-2 align-middle text-xs" />}
            </h1>
            <BadgePills badges={badges} onOpen={() => setOpen('badges')} />
          </div>
          {roles.length > 0 && (
            <p className="text-[15px] sm:text-base" data-banner-roles>
              {roles.map((r, i) => (
                <span key={r.role.id}>
                  {i > 0 && <span aria-hidden className="text-[#94A3B8]"> • </span>}
                  <Link to={`/members?role=${encodeURIComponent(r.role.id)}`} className={PLAIN_LINK} title={t('BannerV2.everyoneRole', { role: r.label })}>{r.label}</Link>
                </span>
              ))}
            </p>
          )}
          <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-sm text-muted sm:text-[#E2E8F0]">
            {places.length > 0 && (
              <span data-banner-place>
                {places.map((p, i) => (
                  <span key={p.text}>
                    {i > 0 && ', '}
                    <Link to={p.to} className={PLAIN_LINK} title={p.chapter ? t('BannerV2.chapterOf', { chapter: p.chapter }) : t('BannerV2.everyoneFrom', { place: p.text })}>{p.text}</Link>
                  </span>
                ))}
              </span>
            )}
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
          <Dropdown.Root modal={false}>
            <Dropdown.Trigger aria-label={t('BannerV2.more')} className="grid size-11 shrink-0 place-items-center rounded-full border-[1.5px] border-current bg-transparent text-lg leading-none hover:border-tungsten hover:text-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">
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
                <MenuItem onSelect={() => void share()}>{t('BannerV2.share')}</MenuItem>
                <MenuItem onSelect={() => void copyLink()}>{t('BannerV2.copyLink')}</MenuItem>
                {isOwner && <MenuItem onSelect={() => setOpen('choose')}>{t('BannerV2.chooseFeatured')}</MenuItem>}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
        </div>
      </div>
      <p role="status" className="sr-only">{note}</p>
      {note && <p className="px-5 pb-2 text-sm text-muted sm:absolute sm:bottom-2 sm:right-7 sm:p-0 sm:text-white/80" aria-hidden>{note}</p>}

      {(open === 'badges' || open === 'choose') && (
        <BadgeSheet memberId={member.id} memberName={member.displayName} badges={badges} isOwner={isOwner} choosing={open === 'choose'}
          onChoose={(id: BannerBadgeId) => save({ featuredBadge: id })} onClose={() => { setOpen(null); setErrors([]); }} busy={busy} errors={errors} />
      )}
      {open === 'card' && look && (
        <MemberCardPreview member={member} look={look} roles={roles.map((r) => r.label).join(' • ')} meta={meta}
          featured={badges.featured ? badgeName(badges.featured) : null} onClose={() => setOpen(null)} />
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
