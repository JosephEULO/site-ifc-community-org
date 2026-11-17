import { ConnectButton } from '@/features/connections/ConnectButton';
import { useQuery } from '@tanstack/react-query';
import { MyBadgesCard } from '../badges/MyBadgesCard';
import { PinnedBadges } from '../badges/PinnedBadges';
import { MemberScoreCard } from '../memberScore/MemberScoreCard';
import clsx from 'clsx';
import { useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { getFeed, getProfilePage, setMemberPicture, setMemberShowAvatar } from '@/core/api';
import { canEditMemberImages, canEditMemberProfile } from '@/core/permissions';
import { HeroBanner } from '../hero/HeroBanner';
import { PageAdminPanel } from '../admin/PageAdminPanel';
import { isSuperAdmin } from '@/core/permissions';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useViewer } from '@/core/auth/useViewer';
import { categoryText, profileCategory } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import { AmbassadorBadge } from '@/features/billing/AmbassadorBadge';
import { AiBadge, showsAiTag, Avatar, ButtonLink, Card, EmptyState, panelId, Pill, Skeleton, RoleLine, Still, tabId, TabList } from '@/design-system';
import { MessageButton } from '../collab/MessageButton';
import type { Member } from '@/core/types';
import { ProfileSections } from './ProfileSections';

const profileTabs = ['Profile', 'Admin'] as const;
type ProfileTab = (typeof profileTabs)[number];

export function ProfilePage() {
  const { t } = useT('profiles');
  const { handle = '' } = useParams();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<ProfileTab>(params.get('tab') === 'admin' ? 'Admin' : 'Profile');
  const { viewer, account } = useViewer();
  const refresh = useRefreshAfterPicture();
  // Shaped for whoever is asking: a signed-out visitor gets only the card of a members-only profile.
  const { data: page, isLoading } = useQuery({ queryKey: ['member', handle, account.id], queryFn: () => getProfilePage(viewer, handle) });
  const member = page?.member;
  const { data: feed } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer), enabled: Boolean(page?.full) });

  if (isLoading) return <Skeleton className="h-96" />;
  if (!member) return <EmptyState page title={t('memberNotFound')} action={<ButtonLink to="/members" variant="secondary">{t('browseMembers')}</ButtonLink>} />;
  // An AI guide has its own page, for members only (custom guides, 2026-11-13).
  if (member.isAi && !member.isDemo) return <Navigate to={`/guides/${member.handle}`} replace />;
  if (!page.full) return <ProfileCardView member={member} />;

  const category = profileCategory(member.roles);
  const isOwner = viewer.member?.id === member.id;
  const canEditPictures = canEditMemberImages(viewer, member);
  const owner = isOwner ? t('ProfilePage.ownerYour') : t('ProfilePage.ownerOf', { name: member.displayName });
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const posts = (feed ?? []).filter((item) => item.author.id === member.id);
  const showAvatar = member.showAvatar !== false;
  // The Admin tab (Joey, 2026-11-12): the owner, moderators and Super Admins. Everyone else sees no tabs.
  const current: ProfileTab = canEditPictures ? tab : 'Profile';
  const tabLabel: Record<ProfileTab, string> = { Profile: t('ProfilePage.tabProfile'), Admin: t('ProfilePage.tabAdmin') };

  return (
    <div className="flex flex-col gap-8">
      <Card className="overflow-hidden">
        <HeroBanner banner={member.banner} hero={member.hero} label={member.displayName} showAdminNotes={isSuperAdmin(viewer)} decorative className="h-36 sm:h-52" />
        <div className={clsx('flex flex-col gap-5 px-6 pb-6 sm:flex-row sm:items-start sm:px-8', showAvatar ? '-mt-14' : 'pt-6')}>
          {showAvatar && (
            <div data-page-picture className="flex flex-col items-start gap-2">
              <Avatar member={member} size="xl" className="ring-4 ring-surface" />
            </div>
          )}
          {/* The avatar overlaps the banner by 3.5rem; the text starts clear below it. */}
          <div className={clsx('flex-1', showAvatar && 'sm:pt-[4.5rem]')}>
            {category && (
              <p className="text-xs font-medium uppercase tracking-[0.2em]" style={{ color: `var(${category.accentVar})` }}>{categoryText(category)}</p>
            )}
            <h1 className="font-display text-3xl sm:text-4xl">{member.displayName}{showsAiTag(member) && <AiBadge className="text-xs" />}</h1>
            <RoleLine roles={member.roles} size="md" className="mt-1" />
            <p className="mt-1 text-sm text-muted">
              {[member.pronouns, member.location, t('ProfilePage.memberSince', { year: member.joinedYear })].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className={clsx('flex flex-wrap items-center gap-3 self-start', showAvatar && 'sm:pt-[4.5rem]')}>
            {member.platformRole === 'moderator' && <Pill tone="tungsten">{t('common:moderator')}</Pill>}
            <AmbassadorBadge memberId={member.id} />
            {member.openToCollaborate && <Pill tone="tungsten">{t('openToCollaborate')}</Pill>}
            {isOwner && <ButtonLink to="/me/edit" variant="secondary">{t('ProfilePage.editProfile')}</ButtonLink>}
            {!isOwner && canEditMemberProfile(viewer, member) && <ButtonLink to={`/members/${member.handle}/edit`} variant="secondary">{t('ProfilePage.editProfile')}</ButtonLink>}
            {!isOwner && <ConnectButton member={member} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-4 py-2 text-sm hover:border-tungsten hover:text-tungsten disabled:opacity-60" fallback={null} showConnected />}
            {!isOwner && <MessageButton member={member} />}
          </div>
        </div>
      </Card>

      {/* The member's own private score (Joey, Nov 17); never on anyone else's profile. */}
      {isOwner && <MemberScoreCard />}
      {/* Badges (Nov 17): pinned ones for everyone; the member's own full set, private, only to them. */}
      <PinnedBadges memberId={member.id} />
      {isOwner && <MyBadgesCard />}

      {canEditPictures && <TabList tabs={profileTabs.map((x) => tabLabel[x])} current={tabLabel[current]} onChange={(label) => setTab(profileTabs.find((x) => tabLabel[x] === label) ?? 'Profile')} label={t('ProfilePage.sectionsLabel', { name: member.displayName })} />}

      {current === 'Admin' && (
        <section role="tabpanel" id={panelId(tabLabel.Admin)} aria-labelledby={tabId(tabLabel.Admin)}>
          <PageAdminPanel
            ownerLabel={owner}
            pictureOwner={{ kind: 'profile', id: member.id }}
            banner={{ current: member.banner, onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'banner', p)) }}
            slides={{ owner: { kind: 'member', id: member.id }, banner: member.banner, onChanged: refresh }}
            picture={{ current: member.avatar, initials, shape: 'round', onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'avatar', p)) }}
            pictureToggle={{
              checked: showAvatar, label: t('ProfilePage.pictureToggle'),
              hint: t('ProfilePage.pictureToggleHint'),
              onChange: async (on) => refresh(await setMemberShowAvatar(viewer, member.id, on)),
            }}
          />
        </section>
      )}

      {current === 'Profile' && (
      <div {...(canEditPictures ? { role: 'tabpanel', id: panelId(tabLabel.Profile), 'aria-labelledby': tabId(tabLabel.Profile) } : {})}>
        <ProfileSections member={member} isOwner={isOwner} posts={posts} canArrange={canEditMemberProfile(viewer, member)} onSaved={() => void refresh({ ok: true })} startArranging={params.get('arrange') === '1'} />
      </div>
      )}
    </div>
  );
}

/**
 * What a signed-out visitor sees of a members-only profile (Joey, 2026-11-12): name, picture and
 * roles, and a way in. Nothing else of the profile ever reached this page.
 */
function ProfileCardView({ member }: { member: Member }) {
  const { t } = useT('profiles');
  const category = profileCategory(member.roles);
  return (
    <div className="flex flex-col gap-8">
      <Card className="overflow-hidden">
        <Still still={member.banner} decorative className="h-36 sm:h-52" />
        <div className="-mt-14 flex flex-col gap-5 px-6 pb-6 sm:flex-row sm:items-start sm:px-8">
          <Avatar member={member} size="xl" className="ring-4 ring-surface" />
          <div className="flex-1 sm:pt-[4.5rem]">
            {category && <p className="text-xs font-medium uppercase tracking-[0.2em]" style={{ color: `var(${category.accentVar})` }}>{categoryText(category)}</p>}
            <h1 className="font-display text-3xl sm:text-4xl">{member.displayName}</h1>
            <RoleLine roles={member.roles} size="md" className="mt-1" />
            <p className="mt-1 text-sm text-muted">@{member.handle}</p>
          </div>
          {member.platformRole === 'moderator' && <div className="self-start sm:pt-[4.5rem]"><Pill tone="tungsten">{t('common:moderator')}</Pill></div>}
        </div>
      </Card>
      <Card as="section" className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <h2 className="font-display text-3xl">{t('ProfileCardView.signInTitle')}</h2>
        <p className="max-w-xl text-muted">{t('ProfileCardView.shares', { name: member.displayName.split(' ')[0] })}</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/sign-in">{t('signIn')}</ButtonLink>
          <ButtonLink to="/join" variant="secondary">{t('ProfileCardView.joinFree')}</ButtonLink>
        </div>
      </Card>
    </div>
  );
}
