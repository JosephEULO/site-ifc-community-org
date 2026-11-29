import clsx from 'clsx';
import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { getRole } from '@/core/taxonomy';
import { canManageInvites, getSpace, getSpaceEvents, getSpaceMembers, isModuleOn, setPageAbout, setSpaceBannerShade, setSpacePicture, DEFAULT_BANNER_SHADE, spaceMemberCount, spaceModuleOn } from '@/core/api';
import { SpaceInvitesPanel } from './SpaceInvites';
import { InviteMemberCard, SpaceTopics, useMarkSpaceRead } from './SpaceExtras';
import { canEditSpaceAbout } from '@/core/permissions';
import { HeroBanner, PAGE_BANNER_HEIGHT } from '../hero/HeroBanner';
import { EditableAbout } from '../admin/EditableAbout';
import { PageAdminPanel } from '../admin/PageAdminPanel';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { isSuperAdmin } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { eventDate, formatCount } from '@/core/format';
import { Avatar, ButtonLink, Card, DateTile, EmptyState, Icon, panelId, Pill, Reveal, RoleLine, Skeleton, tabId, TabList } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SharePrompt } from '../media/SharePrompt';
import { JoinButton } from './JoinButton';
import { DiscussionsPanel } from '../community/Discussions';
import { SpaceLive } from '../live/SpaceLive';
import { SpaceMeetings } from '../live/SpaceMeetings';
import { visibilityLabel, visibilityExplainer } from './SpacesPage';
import { pickMembers, useMembersById } from '@/core/members/useMembersById';
import { OlderPosts } from '@/features/feed/OlderPosts';
import { Trans, useT } from '@/core/i18n';
import { RoomFeaturePanel, RoomJobDepartments, RoomWelcome, roomFeatureTabs, ROOM_FEATURE_TABS, type RoomFeatureTab } from './RoomFeatures';

// The Room features' tabs (Resources, Rough Cuts, Challenges, Casting & Jobs, Live, Room Chat, Showcase) sit after
// Discussions, each shown only while its per-Room switch is on.
const allTabs = ['Activity', 'Discussions', ...ROOM_FEATURE_TABS.map((f) => f.tab), 'About', 'Members', 'Events', 'Invites', 'Admin'] as const;
type Tab = (typeof allTabs)[number];
const isFeatureTab = (tb: Tab): tb is RoomFeatureTab => ROOM_FEATURE_TABS.some((f) => f.tab === tb);

export function SpacePage() {
  const { slug = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('spaces');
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
      <EmptyState page title={t('SpacePage.unavailableTitle')} action={<ButtonLink to="/spaces" variant="secondary">{t('SpacePage.browse')}</ButtonLink>}>
        {t('SpacePage.unavailableBody')}
      </EmptyState>
    );
  }

  const { space, canParticipate, posts } = data;
  const vis = visibilityLabel[space.visibility];
  const activityOn = spaceModuleOn(space, 'activity');
  const canSeePosts = activityOn && (canParticipate || space.visibility === 'public' || viewer.spaceIds.includes(space.id));
  // Tabs the super-admin switched off disappear (their data is kept).
  const featureTabs = roomFeatureTabs(space);
  const liveTab = featureTabs.includes('Live');
  const tabs = allTabs.filter((tb) =>
    isFeatureTab(tb) ? featureTabs.includes(tb) :
    tb === 'Members' ? spaceModuleOn(space, 'members_list') || isSuperAdmin(viewer)
    : tb === 'Events' ? isModuleOn('events') && spaceModuleOn(space, 'events')
    // Discussions (milestone 8): titled threads, for whoever can see the Space's posts.
    : tb === 'Discussions' ? spaceModuleOn(space, 'discussions') && canSeePosts
    // Invite links: the Space's moderators and Super Admins (plan, section 2b).
    : tb === 'Invites' ? canManageInvites(viewer, space)
    // The Admin tab (Joey, 2026-11-12): the Space's moderators, community moderators and Super Admins.
    : tb === 'Admin' ? canEditSpaceAbout(viewer, space)
    : true);
  const current: Tab = tabs.includes(tab) ? tab : 'Activity';
  // The tab bar shows each tab's name in the language on screen; the tab ids stay English. (TabList shows what it's
  // given, so it gets the names and they're mapped back; tabId() turns spaces in a name into dashes so the ids stay valid.)
  const tabName = (tb: Tab) => t(`SpacePage.tabs.${tb}`);
  const tabByName = (name: string) => tabs.find((tb) => tabName(tb) === name) ?? 'Activity';
  const currentName = tabName(current);
  const canAdmin = canEditSpaceAbout(viewer, space);
  const ownerLabel = t('SpacePage.ownerLabel', { space: space.name });
  const bannerShade = space.cover.shade ?? DEFAULT_BANNER_SHADE;
  const shownMembers = (members ?? []).filter((m) => !roleFilter || m.roles.some((r) => r.roleId === roleFilter.id));
  const moderators = pickMembers(people, space.moderatorIds ?? []);

  return (
    <div className="flex flex-col gap-8">
      <HeroBanner banner={space.cover} shade={space.cover.shade ?? DEFAULT_BANNER_SHADE} hero={space.hero} label={space.name} showAdminNotes={isSuperAdmin(viewer)} className="w-full border border-line">
        {/* Same height as the Indie Film Lab banner (Joey, 2026-11-29). */}
        <div className={clsx('relative z-10 flex flex-col justify-end gap-3 p-6 sm:p-10', PAGE_BANNER_HEIGHT)}>
          <div className="flex flex-wrap items-center gap-3">
            {/* No Room picture over the banner: a Room's picture is its banner (Joey, 2026-11-28: "Have the room avatar
                photo off by default in the room its self", "These are permant changes I want"). */}
            <Pill><Icon name={vis.icon} className="size-3.5" />{vis.text}</Pill>
          </div>
          <h1 className="font-display text-4xl leading-[1.02] sm:text-6xl">{space.name}</h1>
          <p className="max-w-xl text-text/85">{space.tagline}</p>
          <div className="flex flex-wrap items-center gap-4">
            <JoinButton space={space} />
            <span className="text-xs text-text/70">{t('SpacesPage.members', { count: spaceMemberCount(space), n: formatCount(spaceMemberCount(space)) })}</span>
          </div>
        </div>
      </HeroBanner>

      <TabList tabs={tabs.map(tabName)} current={currentName} onChange={(name) => setTab(tabByName(name))} label={t('SpacePage.sections', { space: space.name })} />

      <section role="tabpanel" id={panelId(currentName)} aria-labelledby={tabId(currentName)} className="flex flex-col gap-5">
        {current === 'Activity' && (
          <>
            <RoomWelcome space={space} />
            {/* With the Room's Live tab on, Live sessions and meetups move there. */}
            {!liveTab && <SpaceLive spaceId={space.id} spaceName={space.name} />}
            {!liveTab && <SpaceMeetings spaceId={space.id} spaceName={space.name} />}
            {canParticipate && <SharePrompt defaultAudience={space.id} label={t('SpacePage.shareIn', { space: space.name })} />}
            {!activityOn && <EmptyState title={t('SpacePage.pausedTitle')}>{t('SpacePage.pausedBody')}</EmptyState>}
            {activityOn && !canSeePosts && (
              <EmptyState title={t('SpacePage.membersOnlyTitle')}>
                {viewer.member ? t('SpacePage.membersOnlyMember') : t('SpacePage.membersOnlyVisitor')}
              </EmptyState>
            )}
            {canSeePosts && posts.length === 0 && <EmptyState title={t('SpacePage.quietTitle')}>{t('SpacePage.quietBody')}</EmptyState>}
            {canSeePosts && posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard spaceSlug={space.slug} item={item} /></Reveal>)}
            {canSeePosts && <OlderPosts key={posts.at(-1)?.post.id ?? 'none'} firstPage={posts} spaceId={space.id} spaceSlug={space.slug} />}
          </>
        )}

        {current === 'Discussions' && <DiscussionsPanel space={space} canParticipate={canParticipate} />}

        {isFeatureTab(current) && <RoomFeaturePanel tab={current} space={space} />}

        {current === 'About' && (
          <Card className="grid gap-6 p-6 md:grid-cols-2">
            <EditableAbout
              kind="space" name={space.name} text={space.description} canEdit={canAdmin}
              editing={editingAbout} onEditingChange={setEditingAbout}
              onSave={async (text) => refresh(await setPageAbout(viewer, { kind: 'space', id: space.id }, text))}
              heading={<h2 className="font-display text-3xl">{t('SpacePage.aboutHeading')}</h2>}
            />
            <div className="flex flex-col gap-4 text-sm">
              <div>
                <p className="label-caps text-tungsten">{t('SpacePage.whoCanJoin')}</p>
                <p className="mt-1 text-text/85">{visibilityExplainer[space.visibility]}</p>
              </div>
              {space.visibility !== 'application' && <SpaceTopics space={space} canEdit={canAdmin} />}
              {moderators.length > 0 && (
                <div>
                  <p className="label-caps text-tungsten">{t('SpacePage.moderators')}</p>
                  <p className="mt-1 text-text/85">
                    {moderators.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link to={`/members/${m.handle}`} className="underline-offset-4 hover:text-tungsten hover:underline">{m.displayName}</Link></span>)}
                  </p>
                </div>
              )}
              <div>
                <p className="label-caps text-tungsten">{t('SpacePage.houseRules')}</p>
                <ul className="mt-1 list-disc ps-5 text-text/85">
                  <li>{t('SpacePage.rule1')}</li>
                  <li>{t('SpacePage.rule2')}</li>
                  <li>{t('SpacePage.rule3')}</li>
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
                  <span><Trans t={t} i18nKey="SpacePage.roleFilter" values={{ role: roleFilter.label, count: shownMembers.length }} components={{ b: <strong className="text-text" /> }} /></span>
                  <button type="button" onClick={() => setParams((p) => { p.delete('role'); return p; }, { replace: true })} className="label-caps text-tungsten hover:underline">{t('SpacePage.showEveryone')}</button>
                </li>
              )}
              {shownMembers.map((m) => (
                <li key={m.id} className="relative flex items-center gap-3 border border-line bg-surface p-3 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
                  <Avatar member={m} size="row" />
                  <span className="min-w-0">
                    <Link to={`/members/${m.handle}`} className="block break-words font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{m.displayName}</Link>
                    <RoleLine roles={m.roles} size="sm" spaceSlug={space.slug} className="relative z-10 w-fit max-w-full" />
                  </span>
                </li>
              ))}
              {shownMembers.length === 0 && <li className="text-sm text-muted">{t('SpacePage.noMembers')}</li>}
            </ul>
          ) : (
            <EmptyState title={t('SpacePage.listPrivateTitle')}>{t('SpacePage.listPrivateBody')}</EmptyState>
          )
        )}

        {current === 'Invites' && (
          <div className="flex flex-col gap-5">
            {space.visibility !== 'application' && <InviteMemberCard space={space} />}
            <SpaceInvitesPanel space={space} />
          </div>
        )}

        {current === 'Admin' && spaceModuleOn(space, 'casting_jobs') && <RoomJobDepartments space={space} />}
        {current === 'Admin' && (
          <PageAdminPanel
            ownerLabel={ownerLabel}
            pictureOwner={{ kind: 'space', id: space.id }}
            banner={{ current: space.cover, shade: bannerShade, onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'banner', p)), onSaveShade: async (v) => refresh(await setSpaceBannerShade(viewer, space.id, v)) }}
            slides={{ owner: { kind: 'space', id: space.id }, banner: space.cover, bannerShade, pageHasTitle: true, onChanged: refresh }}
            about={{ onEdit: () => { setEditingAbout(true); setTab('About'); } }}
          >
            <p data-banner-picture-note className="text-xs text-muted">{t('SpacePage.bannerPictureNote')}</p>
          </PageAdminPanel>
        )}

        {current === 'Events' && (
          events && events.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {events.map((e) => {
                const d = eventDate(e.startsAt);
                return (
                  <li key={e.id} className="flex gap-4 border border-line bg-surface p-4">
                    {isModuleOn('event_cards') ? <DateTile iso={e.startsAt} size="lg" eventId={e.id} /> : (
                    <span className="grid w-14 shrink-0 place-items-center border border-line py-1 text-center leading-tight">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{d.month}</span>
                      <span className="font-display text-2xl">{d.day}</span>
                    </span>)}
                    <span>
                      <span className="block font-display text-xl">{e.title}</span>
                      <span className="block text-xs text-muted">{t(`feed:eventKinds.${e.kind}`, { defaultValue: e.kind })} · {d.full} · {e.location}</span>
                      <span className="mt-1 block text-sm text-text/85">{e.summary}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title={t('SpacePage.noEventsTitle')}>{t('SpacePage.noEventsBody')}</EmptyState>
          )
        )}
      </section>
    </div>
  );
}
