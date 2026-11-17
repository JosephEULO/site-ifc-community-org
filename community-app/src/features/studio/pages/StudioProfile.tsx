import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { MyBadgesCard } from '../../badges/MyBadgesCard';
import { PinnedBadges } from '../../badges/PinnedBadges';
import { MemberScoreCard } from '../../memberScore/MemberScoreCard';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { getFeed, getProfilePage, setMemberPicture, setMemberShowAvatar } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canEditMemberImages, canEditMemberProfile, isSuperAdmin } from '@/core/permissions';
import type { Member } from '@/core/types';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';
import { PageAdminPanel } from '@/features/admin/PageAdminPanel';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { goldButton, outlineButton, StudioCard, StudioTabs } from '../kit';
import { ProfileHeader } from '../profile/ProfileHeader';
import { ProfileOverview, type ProfileTabId } from '../profile/ProfileOverview';
import { ActivityPanel, PortfolioCards, ProjectsPanel, SkillsPanel } from '../profile/ProfilePanels';
import { sectionsOf, useMemberProjects, WORK_LAYOUTS } from '../profile/profileData';
import { Trans, useT } from '@/core/i18n';

/** Tab labels are studioProfile.json Page.tabs.<id>. */

/**
 * A member's profile in the Studio layout (Joey's mockup, 2026-11-15). Keeps everything the classic profile does:
 * Message, Edit profile for the member and for staff, the Admin tab (banner, slides and picture) for the member,
 * moderators and the Super Admin, the members-only card for visitors, AI guides on their own page (Demo Content people keep a member profile), and deleted
 * members shown as not found. The member and staff can arrange the Overview's cards (Joey, Nov 16: "Yes, draggable").
 */
export function StudioProfile() {
  const { handle = '' } = useParams();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<ProfileTabId>(params.get('tab') === 'admin' ? 'admin' : 'overview');
  const { viewer, account } = useViewer();
  const refresh = useRefreshAfterPicture();
  const { t } = useT('studioProfile');
  // Shaped for whoever is asking: a signed-out visitor gets only the card of a members-only profile.
  const { data: page, isLoading } = useQuery({ queryKey: ['member', handle, account.id], queryFn: () => getProfilePage(viewer, handle) });
  const member = page?.member;
  const full = Boolean(page?.full);
  const { data: feed } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer), enabled: full });
  const { data: projects = [] } = useMemberProjects(full && member && (!member.isAi || member.isDemo) ? member : undefined);

  if (isLoading) return <Skeleton className="h-96" />;
  if (!member) return <EmptyState page title={t('Page.notFound')} action={<ButtonLink to="/members" variant="secondary">{t('Page.browse')}</ButtonLink>} />;
  // An AI guide has its own page, for members only (custom guides, 2026-11-13).
  if (member.isAi && !member.isDemo) return <Navigate to={`/guides/${member.handle}`} replace />;
  if (!full) return <VisitorCard member={member} />;

  const isOwner = viewer.member?.id === member.id;
  const canAdmin = canEditMemberImages(viewer, member);
  const canEdit = canEditMemberProfile(viewer, member);
  const editTo = !canEdit ? undefined : isOwner ? '/me/edit' : `/members/${member.handle}/edit`;
  const posts = (feed ?? []).filter((item) => item.author.id === member.id);
  const work = sectionsOf(member, WORK_LAYOUTS, isOwner);
  const credits = sectionsOf(member, ['credits'], isOwner);
  const owner = isOwner ? t('Page.your') : t('Page.theirs', { name: member.displayName });
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');

  // A tab shows when it has something, or to the owner so they can fill it.
  const shown: ProfileTabId[] = [
    'overview',
    ...(projects.length || isOwner ? ['projects' as const] : []),
    ...(work.filled.length || (isOwner && work.sections.length) ? ['work' as const] : []),
    ...(credits.filled.length || (isOwner && credits.sections.length) ? ['credits' as const] : []),
    'skills',
    ...(posts.length || isOwner ? ['activity' as const] : []),
    ...(canAdmin ? ['admin' as const] : []),
  ];
  const current = shown.includes(tab) ? tab : 'overview';
  const panel = (id: ProfileTabId) => ({ role: 'tabpanel', 'aria-label': t(`Page.tabs.${id}`) }) as const;

  return (
    <div className="flex flex-col gap-5">
      <ProfileHeader
        member={member}
        isOwner={isOwner}
        canEditProfile={canEdit}
        canAdmin={canAdmin}
        superAdmin={isSuperAdmin(viewer)}
        onAdmin={() => setTab('admin')}
      />

      <StudioTabs tabs={shown.map((id) => ({ id, label: t(`Page.tabs.${id}`) }))} current={current} onChange={setTab} label={t('Page.tabsLabel', { name: member.displayName })} />

      {current === 'overview' && <div {...panel('overview')}>{isOwner && <MemberScoreCard className="mb-5" />}<PinnedBadges memberId={member.id} className="mb-5" />{isOwner && <MyBadgesCard className="mb-5" />}<ProfileOverview member={member} isOwner={isOwner} editTo={editTo} projects={projects} onTab={setTab} canArrange={canEdit} startArranging={params.get('arrange') === '1'} /></div>}
      {current === 'projects' && <div {...panel('projects')}><ProjectsPanel projects={projects} isOwner={isOwner} /></div>}
      {current === 'work' && (
        <div {...panel('work')}>
          <PortfolioCards member={member} sections={work.sections} emptyText={<p className="text-sm text-text/85">{t('Page.noWork')}</p>} />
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
      {current === 'admin' && canAdmin && (
        <div {...panel('admin')}>
          <PageAdminPanel
            ownerLabel={owner}
            pictureOwner={{ kind: 'profile', id: member.id }}
            banner={{ current: member.banner, onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'banner', p)) }}
            slides={{ owner: { kind: 'member', id: member.id }, banner: member.banner, onChanged: refresh }}
            picture={{ current: member.avatar, initials, shape: 'round', onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'avatar', p)) }}
            pictureToggle={{
              checked: member.showAvatar !== false, label: t('Page.showPicture'),
              hint: t('Page.showPictureHint'),
              onChange: async (on) => refresh(await setMemberShowAvatar(viewer, member.id, on)),
            }}
          />
          {isSuperAdmin(viewer) && <p className="mt-3 text-xs text-text/85">{t('Page.coverNote')}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * What a signed-out visitor sees of a members-only profile (Joey, 2026-11-12): name, picture and roles, and a way
 * in. Nothing else of the profile ever reached this page.
 */
function VisitorCard({ member }: { member: Member }) {
  const { t } = useT('studioProfile');
  return (
    <div className="flex flex-col gap-5">
      <ProfileHeader member={member} isOwner={false} canEditProfile={false} canAdmin={false} superAdmin={false} onAdmin={() => {}} cardOnly />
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
