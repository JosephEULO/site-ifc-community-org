/**
 * The Studio Lounge (Joey's Lounge mockup, 2026-11-15): photo header, conversation tabs, the "Start a conversation"
 * card, the Lounge's posts, and a right column of who's online, highlights, upcoming activities and the Lab.
 * Everything the classic Lounge page does is kept: posting, discussions, live rooms and meetings, moderation (on each
 * post), joining, and the About, Members, Events, Invites and Admin sections (behind "More").
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { canManageInvites, getSpace, isModuleOn, spaceMemberCount, spaceModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { listDiscussionCategories, listDiscussions } from '@/core/community';
import { formatCount } from '@/core/format';
import { canEditSpaceAbout, isSuperAdmin } from '@/core/permissions';
import type { Space } from '@/core/types';
import { ButtonLink, EmptyState, Icon, Reveal, Skeleton } from '@/design-system';
import { DiscussionsPanel } from '@/features/community/Discussions';
import { PostCard } from '@/features/feed/PostCard';
import { SpaceLive } from '@/features/live/SpaceLive';
import { SpaceMeetings } from '@/features/live/SpaceMeetings';
import { JoinButton } from '@/features/spaces/JoinButton';
import { visibilityLabel } from '@/features/spaces/SpacesPage';
import { useChatDock } from '@/features/support/ChatDock';
import type { FeedItem } from '@/core/api/mockApi';
import { outlineButton, PhotoImg, photoOr, StudioPhotoEdit, StudioTabs, useStudioPhoto } from '../kit';
import { LoungeComposer } from './LoungeComposer';
import { LoungeAbout, LoungeAdmin, LoungeEvents, LoungeInvites, LoungeMembers } from './LoungeMorePanels';
import { LoungeSide } from './LoungeSide';
import { OlderPosts } from '@/features/feed/OlderPosts';

type MoreView = 'about' | 'members' | 'events' | 'invites' | 'admin';
type View = 'activity' | 'discussions' | 'questions' | `cat:${string}` | MoreView;
const MORE_LABELS: Record<MoreView, string> = { about: 'About', members: 'Members', events: 'Events', invites: 'Invites', admin: 'Admin' };

const INTRO = 'The heart of the Indie Film Collective. Share ideas, get feedback, find collaborators, and keep the conversation going.';

/** The header over a photo: the Lounge's own banner when an admin has given it one, otherwise Joey's Lounge photo. */
function LoungeHeader({ space }: { space: Space }) {
  const { viewer } = useViewer();
  const photo = photoOr(space.cover, useStudioPhoto('lounge-header'));
  const vis = visibilityLabel[space.visibility];
  return (
    <header className="studio-photo-header relative isolate overflow-hidden rounded-xl border border-line">
      <div className="absolute inset-0 -z-10"><PhotoImg photo={photo} /></div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/60 to-transparent" />
      <div className="flex min-h-[150px] flex-col justify-center gap-2 p-6 sm:p-8">
        <h1 className="flex items-center gap-3 font-display text-4xl leading-tight sm:text-5xl">
          <Icon name="lounge" className="size-9 shrink-0 text-tungsten" />The Lounge
        </h1>
        <p className="max-w-xl text-[15px] leading-relaxed text-text/85">{INTRO}</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <JoinButton space={space} compact />
          {viewer.member && (
            <button type="button" onClick={() => useChatDock.getState().openTab('lounge')} className={`${outlineButton} px-4 py-2`}>
              <Icon name="messages" className="size-4" />Lounge chat
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 text-xs text-text/85"><Icon name={vis.icon} className="size-3.5" />{vis.text} · {formatCount(spaceMemberCount(space))} members</span>
        </div>
      </div>
      <StudioPhotoEdit id="lounge-header" label="Lounge page header" className="absolute right-3 top-3" />
    </header>
  );
}

function PostList({ posts, slug, empty }: { posts: FeedItem[]; slug: string; empty: React.ReactNode }) {
  if (!posts.length) return <>{empty}</>;
  return <>{posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard spaceSlug={slug} item={item} /></Reveal>)}</>;
}

/** Posts filed under one of the Lounge's discussion categories (a moderator adds these on the Discussions tab). */
function CategoryPosts({ space, categoryId, posts }: { space: Space; categoryId: string; posts: FeedItem[] }) {
  const { viewer, account } = useViewer();
  const { data: threads, isLoading } = useQuery({ queryKey: ['discussions', space.id, categoryId, account.id], queryFn: () => listDiscussions(viewer, space.id, categoryId) });
  if (isLoading) return <Skeleton className="h-40" />;
  const ids = new Set((threads ?? []).map((t) => t.postId));
  return <PostList posts={posts.filter((p) => ids.has(p.post.id))} slug={space.slug} empty={<EmptyState title="Nothing here yet">Start a discussion in this category from the Discussions tab.</EmptyState>} />;
}

export function LoungePage({ slug }: { slug: string }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const [viewState, setViewState] = useState<View>('activity');
  const [editingAbout, setEditingAbout] = useState(false);
  // Keep showing the Lounge while it refreshes after an edit (an open dialog on the page stays open).
  const { data, isLoading } = useQuery({ queryKey: ['space', slug, account.id, version], queryFn: () => getSpace(viewer, slug), placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === slug && prevQuery?.queryKey[2] === account.id ? prev : undefined) });
  const space = data?.space;
  const activityOn = space ? spaceModuleOn(space, 'activity') : false;
  const canSeePosts = Boolean(space && data && activityOn && (data.canParticipate || space.visibility === 'public' || viewer.spaceIds.includes(space.id)));
  const discussionsOn = Boolean(space && spaceModuleOn(space, 'discussions') && canSeePosts);
  const { data: categories = [] } = useQuery({ queryKey: ['discussion-categories', space?.id], queryFn: () => listDiscussionCategories(space!.id), enabled: discussionsOn });

  if (isLoading) return <Skeleton className="h-80" />;
  if (!data || !space) {
    return (
      <EmptyState page title="This Space isn't available" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>
        It may be private, or it may not exist. Private Spaces are only visible to their members.
      </EmptyState>
    );
  }
  const { canParticipate, posts } = data;
  const canAdmin = canEditSpaceAbout(viewer, space);

  // The mockup's tabs, where something real backs them: all posts, discussions, questions, and each discussion category.
  const mainTabs: { id: View; label: string }[] = [
    { id: 'activity', label: 'Activity' },
    ...(discussionsOn ? [{ id: 'discussions' as View, label: 'Discussions' }] : []),
    ...(canSeePosts ? [{ id: 'questions' as View, label: 'Questions' }] : []),
    ...(discussionsOn ? categories.map((c) => ({ id: `cat:${c.id}` as View, label: c.name })) : []),
  ];
  // The classic page's other sections, with the same rules for who sees them.
  const moreViews = (Object.keys(MORE_LABELS) as MoreView[]).filter((v) =>
    v === 'members' ? spaceModuleOn(space, 'members_list') || isSuperAdmin(viewer)
    : v === 'events' ? isModuleOn('events') && spaceModuleOn(space, 'events')
    : v === 'invites' ? canManageInvites(viewer, space)
    : v === 'admin' ? canAdmin
    : true);
  const all = [...mainTabs.map((t) => t.id), ...moreViews];
  // Links like /spaces/lounge?tab=members (from a role line) open that section.
  const tabParam = params.get('tab') as View | null;
  const wanted = tabParam && all.includes(tabParam) ? tabParam : viewState;
  const current: View = all.includes(wanted) ? wanted : 'activity';
  const setView = (v: View) => { setViewState(v); if (params.get('tab')) setParams((p) => { p.delete('tab'); if (v !== 'members') p.delete('role'); return p; }, { replace: true }); };
  const isMore = (moreViews as View[]).includes(current);
  const tabs = isMore ? [...mainTabs, { id: current, label: MORE_LABELS[current as MoreView] }] : mainTabs;
  const currentLabel = tabs.find((t) => t.id === current)?.label ?? 'Activity';

  const membersOnly = activityOn && !canSeePosts && (
    <EmptyState title="Members only">{viewer.member ? 'Join this Space to read and share posts.' : 'Join the Collective for free to see what members are sharing here.'}</EmptyState>
  );

  return (
    <div className="studio-lounge grid gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="flex min-w-0 flex-col gap-5">
        <LoungeHeader space={space} />

        <div className="flex items-end gap-2">
          <StudioTabs tabs={tabs} current={current} onChange={setView} label="Lounge sections" className="min-w-0 flex-1" />
          {moreViews.length > 0 && (
            <Dropdown.Root>
              <Dropdown.Trigger aria-label="More Lounge sections" className="mb-1 inline-flex shrink-0 items-center gap-1 rounded-md px-3 py-2 text-sm text-text hover:bg-surface-2 hover:text-tungsten">
                More<Icon name="chevron" className="size-4" />
              </Dropdown.Trigger>
              <Dropdown.Portal>
                <Dropdown.Content align="end" sideOffset={6} className="z-50 w-48 rounded-lg border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
                  {moreViews.map((v) => (
                    <Dropdown.Item key={v} onSelect={() => setView(v)} className="cursor-pointer rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten">{MORE_LABELS[v]}</Dropdown.Item>
                  ))}
                </Dropdown.Content>
              </Dropdown.Portal>
            </Dropdown.Root>
          )}
        </div>

        <section role="tabpanel" aria-label={currentLabel} className="flex flex-col gap-5">
          {(current === 'activity' || current === 'questions') && (
            <>
              {current === 'activity' && <SpaceLive spaceId={space.id} spaceName={space.name} />}
              {current === 'activity' && <SpaceMeetings spaceId={space.id} spaceName={space.name} />}
              {canParticipate && <LoungeComposer spaceId={space.id} />}
              {!activityOn && <EmptyState title="Activity is paused">Posting in this Space is switched off for now. Nothing has been deleted.</EmptyState>}
              {membersOnly}
              {canSeePosts && current === 'activity' && <PostList posts={posts} slug={space.slug} empty={<EmptyState title="Quiet in here for now">Be the first to start a conversation.</EmptyState>} />}
              {canSeePosts && current === 'activity' && <OlderPosts key={posts.at(-1)?.post.id ?? 'none'} firstPage={posts} spaceId={space.id} spaceSlug={space.slug} />}
              {canSeePosts && current === 'questions' && (
                <PostList posts={posts.filter((p) => p.post.kind === 'question')} slug={space.slug} empty={<EmptyState title="No questions yet">Ask one: choose “Question” in the composer.</EmptyState>} />
              )}
            </>
          )}
          {current === 'discussions' && <DiscussionsPanel space={space} canParticipate={canParticipate} />}
          {current.startsWith('cat:') && <CategoryPosts space={space} categoryId={current.slice(4)} posts={posts} />}
          {current === 'about' && <LoungeAbout space={space} canAdmin={canAdmin} editing={editingAbout} onEditingChange={setEditingAbout} />}
          {current === 'members' && <LoungeMembers space={space} />}
          {current === 'events' && <LoungeEvents space={space} />}
          {current === 'invites' && <LoungeInvites space={space} />}
          {current === 'admin' && <LoungeAdmin space={space} onEditAbout={() => { setEditingAbout(true); setView('about'); }} />}
        </section>
      </div>

      <LoungeSide />
    </div>
  );
}
