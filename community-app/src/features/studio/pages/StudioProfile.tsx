import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PinnedBadges } from '../../badges/PinnedBadges';
import { ProfileChapters } from '../../chapters/ProfileChapters';
import { EngagementCard } from '@/features/engagement/EngagementCard';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { getFeed, getProfilePage } from '@/core/api';
import { useCurrentAddress } from '@/features/profiles/currentAddress';
import { useViewer } from '@/core/auth/useViewer';
import { canEditMemberImages, canEditMemberProfile, isSuperAdmin } from '@/core/permissions';
import type { Member } from '@/core/types';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';
import { goldButton, outlineButton, StudioCard, StudioTabs, useStudioPhoto } from '../kit';
import { isModuleOn } from '@/core/api';
import { bannerBlendOn } from '@/core/profileBanner/blend';
import { VisitorBanner } from '../../profiles/banner/VisitorBanner';
import { ProfileBannerV2 } from '../../profiles/banner/ProfileBannerV2';
import { ConnectButton } from '@/features/connections/ConnectButton';
import { MessageButton } from '@/features/collab/MessageButton';
import { InviteFriendsButton } from '@/features/billing/InviteFriendsButton';
import clsx from 'clsx';
import { ProfilePhotos } from '@/features/profiles/photos/ProfilePhotos';
import { useProfilePhotos } from '@/features/profiles/photos/useProfilePhotos';
import { profilePhotosOn } from '@/core/profilePhotos';
import { ProfileHeader } from '../profile/ProfileHeader';
import { ProfileOverview, type ProfileTabId } from '../profile/ProfileOverview';
import { ActivityPanel, PortfolioCards, ProjectsPanel, SkillsPanel } from '../profile/ProfilePanels';
import { sectionsOf, useMemberProjects, WORK_LAYOUTS } from '../profile/profileData';
import { Trans, useT } from '@/core/i18n';

/**
 * The phone's small buttons beside the picture (iPhone.dc.html): 34px pills in the theme's line colour, each with a 44px hit
 * area. Applied to whatever buttons and links the page puts there (Invite, or Connect and Message).
 */
const PHONE_PILLS = [
  '[&_:is(button,a)]:relative [&_:is(button,a)]:inline-flex [&_:is(button,a)]:h-[34px] [&_:is(button,a)]:items-center [&_:is(button,a)]:rounded-[17px]',
  '[&_:is(button,a)]:border [&_:is(button,a)]:border-line [&_:is(button,a)]:bg-transparent [&_:is(button,a)]:px-3.5 [&_:is(button,a)]:py-0',
  '[&_:is(button,a)]:text-sm [&_:is(button,a)]:font-semibold [&_:is(button,a)]:normal-case [&_:is(button,a)]:tracking-normal [&_:is(button,a)]:text-text',
  '[&_:is(button,a):hover]:border-tungsten [&_:is(button,a):hover]:text-tungsten',
  '[&_:is(button,a)]:after:absolute [&_:is(button,a)]:after:-inset-[5px] [&_:is(button,a)]:after:content-[""]',
  'flex items-center gap-2 [&_[role=status]:empty]:hidden',
].join(' ');

/** Tab labels are studioProfile.json Page.tabs.<id>. */

/**
 * A member's profile in the Studio layout (Joey's mockup, 2026-11-15). Keeps everything the classic profile does:
 * Message, Edit profile for the member and for staff (banner, slides and picture are in Edit Profile since Joey's
 * Nov 27 ask; ?tab=admin opens them there), the members-only card for visitors, AI guides on their own page (Demo Content people keep a member profile), and deleted
 * members shown as not found. The member and staff can arrange the Overview's cards (Joey, Nov 16: "Yes, draggable").
 */
export function StudioProfile() {
  const { handle = '' } = useParams();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<ProfileTabId>('overview');
  const { viewer, account } = useViewer();
  const { t } = useT('studioProfile');
  // Shaped for whoever is asking: a signed-out visitor gets only the card of a members-only profile.
  const { data: page, isLoading } = useQuery({ queryKey: ['member', handle, account.id], queryFn: () => getProfilePage(viewer, handle) });
  const member = page?.member;
  const movedTo = useCurrentAddress(member);
  const full = Boolean(page?.full);
  const { data: feed } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer), enabled: full });
  const { data: projects = [] } = useMemberProjects(full && member && (!member.isAi || member.isDemo) ? member : undefined);
  const cover = useStudioPhoto('profile-cover');
  const { photos } = useProfilePhotos(full ? member?.id : undefined);

  if (isLoading) return <Skeleton className="h-96" />;
  if (!member) return <EmptyState page title={t('Page.notFound')} action={<ButtonLink to="/members" variant="secondary">{t('Page.browse')}</ButtonLink>} />;
  // An old handle's link moves on to the member's current one (FOUNDER-001).
  if (movedTo) return <Navigate to={movedTo} replace state={{ moved: true }} />;
  // An AI guide has its own page, for members only (custom guides, 2026-11-13).
  if (member.isAi && !member.isDemo) return <Navigate to={`/guides/${member.handle}`} replace />;
  if (!full) return <VisitorCard member={member} />;

  const isOwner = viewer.member?.id === member.id;
  const canAdmin = canEditMemberImages(viewer, member);
  const canEdit = canEditMemberProfile(viewer, member);
  const editTo = !canEdit ? undefined : isOwner ? '/me/edit' : `/members/${member.handle}/edit`;
  // Banner and picture moved to Edit Profile (Joey, Nov 27): old links to the Admin tab land there.
  const picturesTo = canAdmin ? `${isOwner ? '/me/edit' : `/members/${member.handle}/edit`}#pictures-h` : undefined;
  if (params.get('tab') === 'admin' && picturesTo) return <Navigate to={picturesTo} replace />;
  const posts = (feed ?? []).filter((item) => item.author.id === member.id);
  const work = sectionsOf(member, WORK_LAYOUTS, isOwner);
  const credits = sectionsOf(member, ['credits'], isOwner);

  // Photos (profile_photos, off to start) sit in Reels & Work, so that tab shows for them too.
  const hasPhotos = photos.length > 0 || (isOwner && profilePhotosOn());

  // A tab shows when it has something, or to the owner so they can fill it.
  const shown: ProfileTabId[] = [
    'overview',
    ...(projects.length || isOwner ? ['projects' as const] : []),
    ...(work.filled.length || hasPhotos || (isOwner && work.sections.length) ? ['work' as const] : []),
    ...(credits.filled.length || (isOwner && credits.sections.length) ? ['credits' as const] : []),
    'skills',
    ...(posts.length || isOwner ? ['activity' as const] : []),
  ];
  const current = shown.includes(tab) ? tab : 'overview';
  // The new banner (profile_banner_v2) also brings the phone layout: compact SparkScore, and its link row stands in for
  // the Overview's Links card on a phone.
  const bannerV2 = isModuleOn('profile_banner_v2');
  const panel = (id: ProfileTabId) => ({ role: 'tabpanel', 'aria-label': t(`Page.tabs.${id}`) }) as const;

  return (
    <div className="flex flex-col gap-5">
      {/* The new banner (switch profile_banner_v2, off to start). Off: the Studio header, unchanged. */}
      {bannerV2 ? (
        <ProfileBannerV2 member={member} isOwner={isOwner} fallbackBanner={cover.src}
          // On a phone: one small action (Invite, or Connect and Message) beside the picture; the staff links go into ⋯.
          compactActions={(
            <span className={PHONE_PILLS}>
              {isOwner && <InviteFriendsButton />}
              {!isOwner && <ConnectButton member={member} className="" fallback={null} showConnected />}
              {!isOwner && <MessageButton member={member} />}
            </span>
          )}
          menuLinks={[
            ...(!isOwner && editTo ? [{ label: t('Header.edit'), to: editTo }] : []),
            ...(!isOwner && picturesTo ? [{ label: t('Header.admin'), to: picturesTo }] : []),
          ]}
          actions={(
          <>
            {isOwner && <InviteFriendsButton />}
            {!isOwner && editTo && <Link to={editTo} className={outlineButton}>{t('Header.edit')}</Link>}
            {!isOwner && picturesTo && <Link to={picturesTo} className={outlineButton}>{t('Header.admin')}</Link>}
            {!isOwner && <ConnectButton member={member} className={clsx(outlineButton, 'px-5 py-2.5')} fallback={null} showConnected />}
            {!isOwner && (
              <span className="[&>button]:rounded-lg [&>button]:border-0 [&>button]:bg-tungsten [&>button]:px-6 [&>button]:py-2.5 [&>button]:text-sm [&>button]:font-semibold [&>button]:text-ink [&>button:hover]:text-ink">
                <MessageButton member={member} />
              </span>
            )}
          </>
        )} />
      ) : (
        <ProfileHeader
          member={member}
          isOwner={isOwner}
          canEditProfile={canEdit}
          picturesTo={picturesTo}
          superAdmin={isSuperAdmin(viewer)}
        />
      )}

      {/* One row that scrolls sideways on a phone, so the tabs stay on the first screen. */}
      <StudioTabs tabs={shown.map((id) => ({ id, label: t(`Page.tabs.${id}`) }))} current={current} onChange={setTab} label={t('Page.tabsLabel', { name: member.displayName })} scrollOnPhone />

      {current === 'overview' && <div {...panel('overview')}>{!isOwner && <EngagementCard memberId={member.id} className="mb-5" />}{!bannerBlendOn() && <PinnedBadges memberId={member.id} className="mb-5" />}<ProfileChapters memberId={member.id} isOwner={isOwner} className="mb-5" /><ProfileOverview member={member} isOwner={isOwner} editTo={editTo} projects={projects} onTab={setTab} canArrange={canEdit} hideLinksOnPhone={bannerV2} startArranging={params.get('arrange') === '1'} /><ProfilePhotos member={member} isOwner={isOwner} view="preview" onSeeAll={() => setTab('work')} className="mt-5" /></div>}
      {current === 'projects' && <div {...panel('projects')}><ProjectsPanel projects={projects} isOwner={isOwner} /></div>}
      {current === 'work' && (
        <div {...panel('work')}>
          {(work.sections.length > 0 || !hasPhotos) && <PortfolioCards member={member} sections={work.sections} emptyText={<p className="text-sm text-text/85">{t('Page.noWork')}</p>} />}
          <ProfilePhotos member={member} isOwner={isOwner} view="all" className={clsx(work.sections.length > 0 && 'mt-5')} />
        </div>
      )}
      {current === 'credits' && (
        <div {...panel('credits')} className="flex flex-col gap-3">
          <PortfolioCards member={member} sections={credits.sections} emptyText={<p className="text-sm text-text/85">{t('Page.noCredits')}</p>} />
          {isOwner && <p className="text-xs text-text/85"><Trans t={t} i18nKey="Page.tmdbImport" components={{ a: <Link to="/me/edit" className="text-tungsten hover:underline" /> }} /></p>}
        </div>
      )}
      {current === 'skills' && <div {...panel('skills')}><SkillsPanel member={member} isOwner={isOwner} editTo={editTo} /></div>}
      {current === 'activity' && <div {...panel('activity')}><ActivityPanel posts={posts} isOwner={isOwner} /></div>}
    </div>
  );
}

/**
 * What a signed-out visitor sees of a members-only profile (Joey, 2026-11-12): name, picture and roles, and a way
 * in. Nothing else of the profile ever reached this page.
 */
function VisitorCard({ member }: { member: Member }) {
  const { t } = useT('studioProfile');
  const cover = useStudioPhoto('profile-cover');
  return (
    <div className="flex flex-col gap-5">
      {bannerBlendOn()
        ? <VisitorBanner member={member} fallbackBanner={cover.src} />
        : <ProfileHeader member={member} isOwner={false} canEditProfile={false} superAdmin={false} cardOnly />}
      <StudioCard as="section" aria-labelledby="sign-in-title" className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <h2 id="sign-in-title" className="font-display text-3xl">{t('Visitor.title')}</h2>
        <p className="max-w-xl text-text/85">{t('Visitor.body', { name: member.displayName.split(' ')[0] })}</p>
        <div className="flex flex-wrap gap-3">
          <Link to="/sign-in" className={goldButton}>{t('Visitor.signIn')}</Link>
          <Link to="/join" className={outlineButton}>{t('Visitor.join')}</Link>
        </div>
      </StudioCard>
    </div>
  );
}
