import { useQuery } from '@tanstack/react-query';
import { RichText } from '@/features/richtext';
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
import { getCategory, profileCategory, rankedRoleLabels } from '@/core/taxonomy';
import { AmbassadorBadge } from '@/features/billing/AmbassadorBadge';
import { AiBadge, showsAiTag, Avatar, ButtonLink, Card, EmptyState, panelId, Pill, Reveal, Skeleton, RoleLine, Still, tabId, TabList } from '@/design-system';
import { PortfolioView } from './portfolio/PortfolioView';
import { PostCard } from '../feed/PostCard';
import { MessageButton } from '../collab/MessageButton';
import type { Member } from '@/core/types';
import { linkLabel } from '@/core/profile/links';

const profileTabs = ['Profile', 'Admin'] as const;
type ProfileTab = (typeof profileTabs)[number];

export function ProfilePage() {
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
  if (!member) return <EmptyState page title="Member not found" action={<ButtonLink to="/members" variant="secondary">Browse members</ButtonLink>} />;
  // An AI guide has its own page, for members only (custom guides, 2026-11-13).
  if (member.isAi) return <Navigate to={`/guides/${member.handle}`} replace />;
  if (!page.full) return <ProfileCardView member={member} />;

  const ranked = rankedRoleLabels(member.roles);
  const category = profileCategory(member.roles);
  const isOwner = viewer.member?.id === member.id;
  const canEditPictures = canEditMemberImages(viewer, member);
  const owner = isOwner ? 'your' : `${member.displayName}’s`;
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  const posts = (feed ?? []).filter((item) => item.author.id === member.id);
  const slotNames = ['Primary', 'Secondary', 'Third'];
  const showAvatar = member.showAvatar !== false;
  // The Admin tab (Joey, 2026-11-12): the owner, moderators and Super Admins. Everyone else sees no tabs.
  const current: ProfileTab = canEditPictures ? tab : 'Profile';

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
              <p className="text-xs font-medium uppercase tracking-[0.2em]" style={{ color: `var(${category.accentVar})` }}>{category.label}</p>
            )}
            <h1 className="font-display text-3xl sm:text-4xl">{member.displayName}{showsAiTag(member) && <AiBadge className="text-xs" />}</h1>
            <RoleLine roles={member.roles} size="md" className="mt-1" />
            <p className="mt-1 text-sm text-muted">
              {[member.pronouns, member.location, `Member since ${member.joinedYear}`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className={clsx('flex flex-wrap items-center gap-3 self-start', showAvatar && 'sm:pt-[4.5rem]')}>
            {member.platformRole === 'moderator' && <Pill tone="tungsten">Moderator</Pill>}
            <AmbassadorBadge memberId={member.id} />
            {member.openToCollaborate && <Pill tone="tungsten">Open to collaborate</Pill>}
            {isOwner && <ButtonLink to="/me/edit" variant="secondary">Edit profile</ButtonLink>}
            {!isOwner && canEditMemberProfile(viewer, member) && <ButtonLink to={`/members/${member.handle}/edit`} variant="secondary">Edit profile</ButtonLink>}
            {!isOwner && <MessageButton member={member} />}
          </div>
        </div>
      </Card>

      {canEditPictures && <TabList tabs={profileTabs} current={current} onChange={setTab} label={`${member.displayName}’s profile sections`} />}

      {current === 'Admin' && (
        <section role="tabpanel" id={panelId('Admin')} aria-labelledby={tabId('Admin')}>
          <PageAdminPanel
            ownerLabel={owner}
            pictureOwner={{ kind: 'profile', id: member.id }}
            banner={{ current: member.banner, onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'banner', p)) }}
            slides={{ owner: { kind: 'member', id: member.id }, banner: member.banner, onChanged: refresh }}
            picture={{ current: member.avatar, initials, shape: 'round', onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'avatar', p)) }}
            pictureToggle={{
              checked: showAvatar, label: 'Show the profile picture over the banner',
              hint: 'On by default. Off: the banner shows without the round profile picture.',
              onChange: async (on) => refresh(await setMemberShowAvatar(viewer, member.id, on)),
            }}
          />
        </section>
      )}

      {current === 'Profile' && (
      <div {...(canEditPictures ? { role: 'tabpanel', id: panelId('Profile'), 'aria-labelledby': tabId('Profile') } : {})} className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="flex flex-col gap-5" aria-label="About this member">
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">Roles</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {ranked.map(({ role, label }, i) => {
                const cat = getCategory(role.categoryId);
                return (
                  <li key={role.id} className="flex items-center justify-between gap-3">
                    <span>
                      <span className={i === 0 ? 'text-lg font-semibold text-tungsten' : 'text-sm'}>{label}</span>
                      <span className="block text-xs text-muted">{cat?.label}</span>
                    </span>
                    <span className="text-[11px] uppercase tracking-wider text-muted">{slotNames[i]}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">About</h2>
            <RichText text={member.bio} size="sm" className="mt-2 text-text/90" />
            {member.fictional && <p className="mt-3 text-xs text-muted">Fictional demo profile.</p>}
          </Card>
          {(member.links?.length ?? 0) > 0 && (
            <Card as="section" aria-labelledby="links" className="p-5">
              <h2 id="links" className="font-display text-3xl">Links</h2>
              <ul className="mt-3 flex flex-col gap-2">
                {member.links!.map((l, i) => (
                  <li key={`${l.kind}-${i}`} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="label-caps text-muted">{linkLabel(l.kind)}</span>
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="min-w-0 truncate text-tungsten hover:underline">
                      {l.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>

        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="portfolio">
            <h2 id="portfolio" className="mb-4 font-display text-3xl">Portfolio</h2>
            <PortfolioView member={member} isOwner={isOwner} />
          </section>

          <section aria-labelledby="posts" className="flex flex-col gap-5">
            <h2 id="posts" className="font-display text-3xl">Recent posts</h2>
            {posts.length === 0 && <EmptyState title="Nothing shared here yet" />}
            {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </section>
        </div>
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
  const category = profileCategory(member.roles);
  return (
    <div className="flex flex-col gap-8">
      <Card className="overflow-hidden">
        <Still still={member.banner} decorative className="h-36 sm:h-52" />
        <div className="-mt-14 flex flex-col gap-5 px-6 pb-6 sm:flex-row sm:items-start sm:px-8">
          <Avatar member={member} size="xl" className="ring-4 ring-surface" />
          <div className="flex-1 sm:pt-[4.5rem]">
            {category && <p className="text-xs font-medium uppercase tracking-[0.2em]" style={{ color: `var(${category.accentVar})` }}>{category.label}</p>}
            <h1 className="font-display text-3xl sm:text-4xl">{member.displayName}</h1>
            <RoleLine roles={member.roles} size="md" className="mt-1" />
            <p className="mt-1 text-sm text-muted">@{member.handle}</p>
          </div>
          {member.platformRole === 'moderator' && <div className="self-start sm:pt-[4.5rem]"><Pill tone="tungsten">Moderator</Pill></div>}
        </div>
      </Card>
      <Card as="section" className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <h2 className="font-display text-3xl">Sign in to see the full profile</h2>
        <p className="max-w-xl text-muted">{member.displayName.split(' ')[0]} shares their profile with Collective members: their bio, portfolio and posts. Membership is free.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/sign-in">Sign in</ButtonLink>
          <ButtonLink to="/join" variant="secondary">Join the Collective, free</ButtonLink>
        </div>
      </Card>
    </div>
  );
}
