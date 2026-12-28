import { useQuery } from '@tanstack/react-query';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';
import clsx from 'clsx';
import { bannerShade, canManageInvites, getFeed, getSpace, isModuleOn, setHomeImage, setHomeImageShade } from '@/core/api';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { useViewer } from '@/core/auth/useViewer';
import { isSpaceInsider, isSpaceStaffOnly, isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import type { MockStill } from '@/core/types';
import { FILM_ICON_HOVER, FilmIcon, Icon, Reveal, type FilmArt } from '@/design-system';
import { PageAdminPanel } from '../admin/PageAdminPanel';
import { PostCard } from '../feed/PostCard';
import { HeroBanner, PAGE_BANNER_HEIGHT } from '../hero/HeroBanner';
import { SharePrompt } from '../media/SharePrompt';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useSiteHeroes, useSiteImages } from '../media/useSiteImages';
import { SpaceInvitesPanel } from '../spaces/SpaceInvites';
import { howSteps, previews, testimonials } from './labContent';
import { StatusPanel } from './LabStatusPanel';

/**
 * The Indie Film Lab page in the cinematic look from Joey's mockup (2026-11-26), behind the lab_page_look switch.
 * Same behavior as the classic page: the apply flow and application status, the Admin panel for Super Admins, invite
 * links for the Lab's moderators and Super Admins, and Lab discussions for approved members only. Always dark, like
 * the mockup. The banner is the page's own (Admin, Banner and slides), falling back to Joey's Lab photo; the preview
 * cards use his Lab photos; the quote cards and the closed band still use demo stills already in the app.
 */

type IconName = ComponentProps<typeof Icon>['name'];

// Joey's own Lab photo (from his Google Drive Lab folder), shown on the right of the banner as in his mockup until a
// Super Admin sets a banner picture or slides in Admin.
const LAB_HERO = '/lab/lab-hero.webp';

// Film-style icons (Joey, 2026-11-26): a slate, a stopwatch (the old sparkle read as a loading spinner), a film reel
// and a signed agreement.
// Behind the film_icons switch; off, the cards keep their line icons.
const inside: { id: string; icon: IconName; art: FilmArt }[] = [
  { id: 'workshops', icon: 'clapper', art: 'clapper' },
  { id: 'challenges', icon: 'spark', art: 'stopwatch' },
  { id: 'roughCuts', icon: 'play', art: 'reel' },
  { id: 'resources', icon: 'resources', art: 'contract' },
];

const previewPictures: Record<(typeof previews)[number], string> = {
  challenge: '/lab/card-one-location.webp',
  workshop: '/lab/card-shoot-with-what-you-got.webp',
  screening: '/lab/card-rough-cuts.webp',
};
const quotePictures: Record<(typeof testimonials)[number], string> = {
  editor: '/demo/event-rough-cuts.webp',
  director: '/demo/event-workshop.webp',
};
const BAND_PICTURE = '/demo/event-challenge.webp';

/** A section title with the short gold rule after it. */
function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="font-display title-serif text-3xl leading-tight sm:text-[2.15rem]">
      {children}<span aria-hidden className="ms-5 inline-block h-px w-12 bg-tungsten/70 align-middle sm:w-14" />
    </h2>
  );
}

/** One button in the Admin bar that opens its panel under the bar. */
function BarToggle({ icon, label, srContext, open, controls, onClick }: { icon: IconName; label: string; srContext?: string; open: boolean; controls: string; onClick: () => void }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onClick}
      className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-text transition hover:text-tungsten motion-reduce:transition-none">
      <Icon name={icon} className="size-4 text-tungsten" />
      {label}{srContext && <span className="sr-only">: {srContext}</span>}
      <Icon name="chevron" className={clsx('size-4 text-muted transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
    </button>
  );
}

export function LabPageCinematic() {
  const filmIcons = isModuleOn('film_icons');
  const { t } = useT('lab');
  const { t: tAdmin } = useT('admin');
  const { viewer, account } = useViewer();
  const superAdmin = isSuperAdmin(viewer);
  const banner = useSiteImages().labPage;
  const hero = useSiteHeroes().labPage;
  const refresh = useRefreshAfterPicture();
  // Lab invite links (plan 2b): Super Admins and the Lab's moderators make links that only open the application.
  const { data: labSpace } = useQuery({ queryKey: ['space', 'lab', account.id], queryFn: () => getSpace(viewer, 'lab'), enabled: Boolean(viewer.member) });
  const canInvite = Boolean(labSpace && canManageInvites(viewer, labSpace.space));
  // Inside the Lab: its approved members, and the people who look after it (the Lab's moderators and Super Admins), who
  // never see Apply to Join (Joey, Nov 29: "I am the admin for Indie film lab section").
  const labRoom = { id: labSpace?.space.id ?? LAB_SPACE_ID, moderatorIds: labSpace?.space.moderatorIds };
  const isLabMember = isSpaceInsider(viewer, labRoom);
  const labStaff = isSpaceStaffOnly(viewer, labRoom);
  // Lab posts only reach the people inside it. On the live site the Lab's id is its own (not the preview's "space-lab"),
  // so the feed and the share box use the id the Lab page loaded.
  const labId = labRoom.id;
  const { data: labPosts } = useQuery({ queryKey: ['feed', labId, account.id], queryFn: () => getFeed(viewer, labId), enabled: isLabMember && Boolean(labSpace) });
  const [panel, setPanel] = useState<'admin' | 'invites' | null>(null);
  const adminId = useId();
  const invitesId = useId();
  const toggle = (p: 'admin' | 'invites') => setPanel((cur) => (cur === p ? null : p));
  // No picture or slides set in Admin yet: the mockup's own photo sits on the right, the title on plain dark on the left.
  const useMockupPhoto = !banner.src && !(hero?.slides?.length);
  const shownBanner: MockStill = useMockupPhoto ? { ...banner, from: '#0b0b0d', to: '#0b0b0d', alt: t('LabLook.bannerAlt') } : banner;

  return (
    <div data-theme="dark" className="flex flex-col gap-10 bg-ink text-text">
      {/* i18n-ignore: "Indie Film Lab" is a name, the same in every language */}
      <HeroBanner banner={shownBanner} shade={bannerShade(banner)} hero={hero} label="Indie Film Lab" showAdminNotes={superAdmin}
        className="w-full">
        {useMockupPhoto && (
          <img src={LAB_HERO} alt="" decoding="async" className="absolute inset-y-0 end-0 h-full w-full object-cover object-[70%_center] opacity-60 sm:w-[62%] sm:opacity-100" />
        )}
        {useMockupPhoto
          ? <div aria-hidden className="lab-hero-fade pointer-events-none absolute inset-0" />
          : <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-black/5 rtl:bg-gradient-to-l" />}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/4 bg-gradient-to-t from-ink to-transparent" />
        <div className={clsx('relative z-10 flex flex-col justify-center gap-4 px-6 py-10 sm:px-14 sm:py-12', PAGE_BANNER_HEIGHT)}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-tungsten">
            {t('LabPage.eyebrow')}<span aria-hidden className="ms-4 inline-block h-px w-12 bg-tungsten/70 align-middle" />
          </p>
          {/* i18n-ignore: the Lab's name */}
          <h1 className="font-display title-serif text-6xl leading-[0.95] sm:text-7xl">Indie Film <em className="text-tungsten">Lab</em></h1>
          <p className="max-w-md font-display title-serif text-lg leading-snug text-text/90 sm:text-xl">{t('LabPage.intro')}</p>
          <div className="mt-3 flex flex-col">
            <StatusPanel status={viewer.labApplication} signedIn={Boolean(viewer.member)} staff={labStaff} look="cinematic" />
          </div>
        </div>
      </HeroBanner>

      {(superAdmin || canInvite) && (
        <div className="-mt-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface/70 px-4 py-2.5">
            {superAdmin && (
              <BarToggle icon="admin" label={tAdmin('PageAdminPanel.title')} srContext={t('LabLook.adminContext')} open={panel === 'admin'} controls={adminId} onClick={() => toggle('admin')} />
            )}
            {superAdmin && canInvite && <span aria-hidden className="h-5 w-px bg-line" />}
            {canInvite && (
              <BarToggle icon="link" label={t('LabLook.inviteLinks')} open={panel === 'invites'} controls={invitesId} onClick={() => toggle('invites')} />
            )}
            {canInvite && <p className="text-xs text-muted">{t('LabLook.inviteNote')}</p>}
          </div>
          {/* The page's Admin section (Joey, 2026-11-12): Super Admins only. */}
          {superAdmin && (
            <div id={adminId} hidden={panel !== 'admin'}>
              {panel === 'admin' && (
                <PageAdminPanel
                  ownerLabel="the Indie Film Lab page’s"
                  pictureOwner={{ kind: 'site', id: 'lab_banner' }}
                  banner={{ current: banner, shade: bannerShade(banner), onSave: async (p) => refresh(await setHomeImage(viewer, 'labPage', p)), onSaveShade: async (s) => refresh(await setHomeImageShade(viewer, 'labPage', s)) }}
                  slides={{ owner: { kind: 'site', slot: 'labPage' }, banner, bannerShade: bannerShade(banner), pageHasTitle: true, onChanged: refresh }}
                />
              )}
            </div>
          )}
          {canInvite && labSpace && (
            <section id={invitesId} hidden={panel !== 'invites'} aria-label={t('LabPage.inviteLinks')}>
              {panel === 'invites' && <SpaceInvitesPanel space={labSpace.space} />}
            </section>
          )}
        </div>
      )}

      <section aria-labelledby="lab-inside" className="flex flex-col gap-6">
        <SectionTitle id="lab-inside">{t('LabLook.insideTitle')}</SectionTitle>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {inside.map((x, i) => (
            <li key={x.id}>
              <Reveal index={i} className="h-full">
                <div className={`group flex h-full items-start ${filmIcons ? 'gap-4' : 'gap-3'} rounded-xl border border-line bg-surface/80 p-4 transition hover:border-tungsten/40 motion-reduce:transition-none`}>
                  {filmIcons
                    ? <FilmIcon name={x.art} className={`size-14 shrink-0 ${FILM_ICON_HOVER}`} />
                    : <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-tungsten/25 bg-tungsten-soft text-tungsten"><Icon name={x.icon} /></span>}
                  <div className="min-w-0">
                    <h3 className="font-display title-serif text-xl font-semibold leading-tight">{t(`LabPage.inside.${x.id}.title`)}</h3>
                    <p className="mt-1 text-sm text-text/75">{t(`LabPage.inside.${x.id}.body`)}</p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="lab-previews" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <SectionTitle id="lab-previews">{t('LabLook.previewsTitle')}</SectionTitle>
          <p className="text-xs text-muted">{t('LabPage.previewsNote')}</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {previews.map((p) => (
            <li key={p}>
              <article className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface/80">
                <div className="relative aspect-[16/7] overflow-hidden bg-surface-2">
                  <img src={previewPictures[p]} alt="" decoding="async" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                  <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/20" />
                  <span className="absolute start-3 top-3 rounded border border-tungsten/60 bg-black/70 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{t(`LabPage.previews.${p}.kind`)}</span>
                </div>
                <div className="flex flex-1 items-end gap-3 px-4 pb-4 pt-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display title-serif text-xl font-semibold leading-tight">{t(`LabPage.previews.${p}.title`)}</h3>
                    <p className="mt-1 text-sm text-text/75">{t(`LabPage.previews.${p}.body`)}</p>
                  </div>
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full border border-tungsten/60 text-tungsten"><Icon name="arrow" className="size-4" /></span>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-10 lg:grid-cols-2 lg:gap-0">
        <div className="lg:pe-10">
          <SectionTitle id="lab-how">{t('LabLook.howTitle')}</SectionTitle>
          <ol aria-labelledby="lab-how" className="mt-6 flex flex-col">
            {howSteps.map((step, i) => (
              <li key={step} className="relative flex gap-5 pb-6 last:pb-0">
                {i < howSteps.length - 1 && <span aria-hidden className="absolute start-5 top-10 bottom-0 w-px -translate-x-1/2 bg-tungsten/40 rtl:translate-x-1/2" />}
                <span className="relative grid size-10 shrink-0 place-items-center rounded-full border border-tungsten bg-ink font-display title-serif text-lg text-tungsten [font-variant-numeric:lining-nums]">{i + 1}</span>
                <span className="min-w-0 pt-1">
                  <span className="block font-display title-serif text-xl font-semibold leading-tight">{t(`LabPage.how.${step}.title`)}</span>
                  <span className="mt-0.5 block text-sm text-text/75">{t(`LabPage.how.${step}.body`)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="lg:border-s lg:border-line lg:ps-10">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="lab-quotes" className="font-display title-serif text-3xl sm:text-[2.15rem]">{t('LabPage.fromMembers')}</h2>
          </div>
          <ul aria-labelledby="lab-quotes" className="mt-6 flex flex-col gap-4">
            {testimonials.map((q) => (
              <li key={q} className="relative overflow-hidden rounded-xl border border-line bg-surface">
                <img src={quotePictures[q]} alt="" decoding="async" loading="lazy" className="absolute inset-y-0 end-0 hidden h-full w-1/2 object-cover opacity-70 sm:block" />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-surface via-surface/85 to-surface/10 rtl:bg-gradient-to-l" />
                <figure className="relative p-5 sm:pe-28">
                  <blockquote className="font-display title-serif text-xl italic leading-snug sm:text-[1.4rem]">{t(`LabPage.testimonials.${q}.quote`)}</blockquote>
                  <figcaption className="mt-3 text-[11px] font-medium uppercase tracking-[0.2em] text-muted">{t(`LabPage.testimonials.${q}.who`)}</figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {isLabMember ? (
        <section aria-labelledby="lab-feed" className="flex flex-col gap-5">
          <SectionTitle id="lab-feed">{t('LabPage.discussions')}</SectionTitle>
          <SharePrompt defaultAudience={labId} room={labSpace?.space} label={t('LabPage.share')} />
          {labPosts?.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
        </section>
      ) : (
        <section aria-labelledby="lab-feed" className="relative overflow-hidden rounded-xl border border-tungsten/40 bg-surface">
          <img src={BAND_PICTURE} alt="" decoding="async" loading="lazy" className="absolute inset-y-0 end-0 hidden h-full w-1/2 object-cover opacity-60 md:block" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-surface via-surface/90 to-surface/20 rtl:bg-gradient-to-l" />
          <div className="group relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:gap-6 sm:p-8">
            {/* Members only, film-style: brass stanchions and a velvet rope (Joey, 2026-11-26). */}
            {filmIcons
              ? <FilmIcon name="velvetRope" className={`size-16 shrink-0 ${FILM_ICON_HOVER}`} />
              : <span className="grid size-12 shrink-0 place-items-center rounded-lg border border-tungsten/30 bg-tungsten-soft text-tungsten"><Icon name="lock" /></span>}
            <span aria-hidden className="hidden h-12 w-px bg-tungsten/40 sm:block" />
            <div className="min-w-0 max-w-md">
              <h2 id="lab-feed" className="font-display title-serif text-3xl sm:text-[2.15rem]">{t('LabPage.discussions')}</h2>
              <p className="mt-1 text-sm text-text/80">{t('LabPage.closed')}</p>
            </div>
            {/* Only people outside the Lab see this band, so "Go to Discussions" opens the application (or their application's status). */}
            <Link to="/lab/apply" className="inline-flex items-center gap-2 self-start rounded-lg border border-tungsten px-4 py-2.5 text-sm font-semibold text-tungsten transition hover:bg-tungsten hover:text-ink motion-reduce:transition-none sm:self-center">
              {t('LabLook.goToDiscussions')}<Icon name="arrow" className="size-4" />
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
