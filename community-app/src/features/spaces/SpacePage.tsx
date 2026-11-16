import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { getRole } from '@/core/taxonomy';
import { canManageInvites, getSpace, getSpaceEvents, getSpaceMembers, isModuleOn, setPageAbout, setPageShowAvatar, setSpaceBannerShade, setSpacePicture, DEFAULT_BANNER_SHADE, spaceMemberCount, spaceIcon, spaceModuleOn } from '@/core/api';
import { SpaceInvitesPanel } from './SpaceInvites';
import { InviteMemberCard, SpaceTopics, useMarkSpaceRead } from './SpaceExtras';
import { canEditSpaceAbout } from '@/core/permissions';
import { HeroBanner } from '../hero/HeroBanner';
import { EditableAbout } from '../admin/EditableAbout';
import { PageAdminPanel } from '../admin/PageAdminPanel';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { isSuperAdmin } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { eventDate, formatCount } from '@/core/format';
import { Avatar, ButtonLink, Card, EmptyState, Icon, panelId, Pill, Reveal, RoleLine, Skeleton, tabId, TabList } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SharePrompt } from '../media/SharePrompt';
import { JoinButton } from './JoinButton';
import { DiscussionsPanel } from '../community/Discussions';
import { SpaceLive } from '../live/SpaceLive';
import { SpaceMeetings } from '../live/SpaceMeetings';
import { visibilityLabel, visibilityExplainer } from './SpacesPage';
import { pickMembers, useMembersById } from '@/core/members/useMembersById';
import { OlderPosts } from '@/features/feed/OlderPosts';

const allTabs = ['Activity', 'Discussions', 'About', 'Members', 'Events', 'Invites', 'Admin'] as const;
type Tab = (typeof allTabs)[number];

export function SpacePage() {
  const { slug = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const refresh = useRefreshAfterPicture();
  const [params, setParams] = useSearchParams();
  const tabParam = allTabs.find((t) => t.toLowerCase() === params.get('tab'));
  const [tabState, setTabState] = useState<Tab>(tabParam ?? 'Activity');
  const tab = tabParam ?? tabState;
  const [editingAbout, setEditingAbout] = useState(false);
  const setTab = (t: Tab) => { setTabState(t); if (params.get('tab')) setParams((p) => { p.delete('tab'); p.delete('role'); return p; }, { replace: true }); };
  const roleParam = params.get('role');
  const roleFilter = roleParam ? (() => { const r = getRole(roleParam); return r ? { id: r.id, label: r.label } : null; })() : null;
  // Keep showing this Space while it refreshes after an edit (an open dialog on the page stays open).
  const { data, isLoading } = useQuery({ queryKey: ['space', slug, account.id, version], queryFn: () => getSpace(viewer, slug), placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === slug && prevQuery?.queryKey[2] === account.id ? prev : undefined) });
  const spaceId = data?.space.id;
  const { data: members } = useQuery({ queryKey: ['space-members', spaceId, account.id, version], placeholderData: keepAcrossVersions(['space-members', spaceId, account.id, version]), queryFn: () => getSpaceMembers(viewer, spaceId!), enabled: Boolean(spaceId) });
  const { data: events } = useQuery({ queryKey: ['space-events', spaceId, version], placeholderData: keepAcrossVersions(['space-events', spaceId, version]), queryFn: () => getSpaceEvents(spaceId!), enabled: Boolean(spaceId) });
  useMarkSpaceRead(data?.space);
  const people = useMembersById(data?.space.moderatorIds ?? []);

  if (slug === 'lab') return <Navigate to="/lab" replace />;
  if (isLoading) return <Skeleton className="h-80" />;
  if (!data) {
    return (
      <EmptyState page title="This Space isn't available" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>
        It may be private, or it may not exist. Private Spaces are only visible to their members.
      </EmptyState>
    );
  }

  const { space, canParticipate, posts } = data;
  const vis = visibilityLabel[space.visibility];
  const activityOn = spaceModuleOn(space, 'activity');
  const canSeePosts = activityOn && (canParticipate || space.visibility === 'public' || viewer.spaceIds.includes(space.id));
  // Tabs the super-admin switched off disappear (their data is kept).
  const tabs = allTabs.filter((t) =>
    t === 'Members' ? spaceModuleOn(space, 'members_list') || isSuperAdmin(viewer)
    : t === 'Events' ? isModuleOn('events') && spaceModuleOn(space, 'events')
    // Discussions (milestone 8): titled threads, for whoever can see the Space's posts.
    : t === 'Discussions' ? spaceModuleOn(space, 'discussions') && canSeePosts
    // Invite links: the Space's moderators and Super Admins (plan, section 2b).
    : t === 'Invites' ? canManageInvites(viewer, space)
    // The Admin tab (Joey, 2026-11-12): the Space's moderators, community moderators and Super Admins.
    : t === 'Admin' ? canEditSpaceAbout(viewer, space)
    : true);
  const current: Tab = tabs.includes(tab) ? tab : 'Activity';
  const canAdmin = canEditSpaceAbout(viewer, space);
  const showAvatar = space.showAvatar !== false;
  const ownerLabel = `${space.name}’s`;
  const bannerShade = space.cover.shade ?? DEFAULT_BANNER_SHADE;
  const icon = spaceIcon(space);
  const shownMembers = (members ?? []).filter((m) => !roleFilter || m.roles.some((r) => r.roleId === roleFilter.id));
  const moderators = pickMembers(people, space.moderatorIds ?? []);

  return (
    <div className="flex flex-col gap-8">
      <HeroBanner banner={space.cover} shade={space.cover.shade ?? DEFAULT_BANNER_SHADE} hero={space.hero} label={space.name} showAdminNotes={isSuperAdmin(viewer)} className="min-h-[260px] w-full border border-line sm:letterbox sm:min-h-0">
        <div className="absolute inset-0 flex flex-col justify-end gap-3 p-6 sm:p-10">
          <div className="flex flex-wrap items-center gap-3">
            {showAvatar && <span data-page-picture className="contents"><Avatar member={{ displayName: space.name, avatar: icon }} liveAs={{ type: 'space', id: space.id }} size="lg" shape="square" className="shadow-xl shadow-black/40 ring-2 ring-white/70" /></span>}
            <Pill><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
          </div>
          <h1 className="font-display text-4xl leading-[1.02] sm:text-6xl">{space.name}</h1>
          <p className="max-w-xl text-text/85">{space.tagline}</p>
          <div className="flex flex-wrap items-center gap-4">
            <JoinButton space={space} />
            <span className="text-xs text-text/70">{formatCount(spaceMemberCount(space))} members</span>
          </div>
        </div>
      </HeroBanner>

      <TabList tabs={tabs} current={current} onChange={setTab} label={`${space.name} sections`} />

      <section role="tabpanel" id={panelId(current)} aria-labelledby={tabId(current)} className="flex flex-col gap-5">
        {current === 'Activity' && (
          <>
            <SpaceLive spaceId={space.id} spaceName={space.name} />
            <SpaceMeetings spaceId={space.id} spaceName={space.name} />
            {canParticipate && <SharePrompt defaultAudience={space.id} label={`Share in ${space.name}…`} />}
            {!activityOn && <EmptyState title="Activity is paused">Posting in this Space is switched off for now. Nothing has been deleted.</EmptyState>}
            {activityOn && !canSeePosts && (
              <EmptyState title="Members only">
                {viewer.member ? 'Join this Space to read and share posts.' : 'Join the Collective for free to see what members are sharing here.'}
              </EmptyState>
            )}
            {canSeePosts && posts.length === 0 && <EmptyState title="Quiet in here for now">Be the first to share something.</EmptyState>}
            {canSeePosts && posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard spaceSlug={space.slug} item={item} /></Reveal>)}
            {canSeePosts && <OlderPosts key={posts.at(-1)?.post.id ?? 'none'} firstPage={posts} spaceId={space.id} spaceSlug={space.slug} />}
          </>
        )}

        {current === 'Discussions' && <DiscussionsPanel space={space} canParticipate={canParticipate} />}

        {current === 'About' && (
          <Card className="grid gap-6 p-6 md:grid-cols-2">
            <EditableAbout
              kind="space" name={space.name} text={space.description} canEdit={canAdmin}
              editing={editingAbout} onEditingChange={setEditingAbout}
              onSave={async (text) => refresh(await setPageAbout(viewer, { kind: 'space', id: space.id }, text))}
              heading={<h2 className="font-display text-3xl">About this Space</h2>}
            />
            <div className="flex flex-col gap-4 text-sm">
              <div>
                <p className="label-caps text-tungsten">Who can join</p>
                <p className="mt-1 text-text/85">{visibilityExplainer[space.visibility]}</p>
              </div>
              {space.visibility !== 'application' && <SpaceTopics space={space} canEdit={canAdmin} />}
              {moderators.length > 0 && (
                <div>
                  <p className="label-caps text-tungsten">Moderators</p>
                  <p className="mt-1 text-text/85">
                    {moderators.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link to={`/members/${m.handle}`} className="underline-offset-4 hover:text-tungsten hover:underline">{m.displayName}</Link></span>)}
                  </p>
                </div>
              )}
              <div>
                <p className="label-caps text-tungsten">House rules</p>
                <ul className="mt-1 list-disc pl-5 text-text/85">
                  <li>Give feedback that is honest, specific and kind.</li>
                  <li>Only share footage, likeness and contact details you have permission to share.</li>
                  <li>Credit your collaborators.</li>
                </ul>
              </div>
            </div>
          </Card>
        )}

        {current === 'Members' && (
          members ? (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {roleFilter && (
                <li className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2 xl:col-span-3">
                  <span>Showing everyone here who is a <strong className="text-text">{roleFilter.label}</strong> ({shownMembers.length})</span>
                  <button type="button" onClick={() => setParams((p) => { p.delete('role'); return p; }, { replace: true })} className="label-caps text-tungsten hover:underline">Show everyone</button>
                </li>
              )}
              {shownMembers.map((m) => (
                <li key={m.id} className="relative flex items-center gap-3 border border-line bg-surface p-3 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
                  <Avatar member={m} size="row" />
                  <span className="min-w-0">
                    <Link to={`/members/${m.handle}`} className="block truncate font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{m.displayName}</Link>
                    <RoleLine roles={m.roles} size="sm" spaceSlug={space.slug} className="relative z-10 w-fit max-w-full" />
                  </span>
                </li>
              ))}
              {shownMembers.length === 0 && <li className="text-sm text-muted">No demo members yet.</li>}
            </ul>
          ) : (
            <EmptyState title="Member list is private">Only members of this Space can see who else is here.</EmptyState>
          )
        )}

        {current === 'Invites' && (
          <div className="flex flex-col gap-5">
            {space.visibility !== 'application' && <InviteMemberCard space={space} />}
            <SpaceInvitesPanel space={space} />
          </div>
        )}

        {current === 'Admin' && (
          <PageAdminPanel
            ownerLabel={ownerLabel}
            pictureOwner={{ kind: 'space', id: space.id }}
            banner={{ current: space.cover, shade: bannerShade, onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'banner', p)), onSaveShade: async (v) => refresh(await setSpaceBannerShade(viewer, space.id, v)) }}
            slides={{ owner: { kind: 'space', id: space.id }, banner: space.cover, bannerShade, pageHasTitle: true, onChanged: refresh }}
            picture={{ current: icon, initials: space.name.slice(0, 2), onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'avatar', p)) }}
            pictureToggle={{
              checked: showAvatar, label: 'Show the Space picture over the banner',
              hint: 'On by default. Off: the banner shows without the square Space picture.',
              onChange: async (on) => refresh(await setPageShowAvatar(viewer, { kind: 'space', id: space.id }, on)),
            }}
            about={{ onEdit: () => { setEditingAbout(true); setTab('About'); } }}
          />
        )}

        {current === 'Events' && (
          events && events.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {events.map((e) => {
                const d = eventDate(e.startsAt);
                return (
                  <li key={e.id} className="flex gap-4 border border-line bg-surface p-4">
                    <span className="grid w-14 shrink-0 place-items-center border border-line py-1 text-center leading-tight">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{d.month}</span>
                      <span className="font-display text-2xl">{d.day}</span>
                    </span>
                    <span>
                      <span className="block font-display text-xl">{e.title}</span>
                      <span className="block text-xs text-muted">{e.kind} · {d.full} · {e.location}</span>
                      <span className="mt-1 block text-sm text-text/85">{e.summary}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="No events scheduled">Events for this Space will show up here.</EmptyState>
          )
        )}
      </section>
    </div>
  );
}
