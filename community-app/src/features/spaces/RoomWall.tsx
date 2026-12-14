import { EmptyState, Reveal } from '@/design-system';
import type { FeedItem } from '@/core/api';
import { useT } from '@/core/i18n';
import { PostCard } from '../feed/PostCard';
import { OlderPosts } from '../feed/OlderPosts';

/**
 * A Room's wall: its posts, newest first with pinned ones leading, each with its reactions, replies, media, reporting and
 * moderation (PostCard), then "Show older posts". The one wall a Room's Activity tab and a chapter's page both show
 * (switch chapter_wall), so a chapter wall is the Room's own wall, not a copy of it.
 */
export function RoomWall({ space, posts, canPin }: {
  space: { id: string; slug: string };
  posts: FeedItem[];
  /** Pinning for a chapter lead on their chapter's wall; site moderators pin anywhere already. */
  canPin?: boolean;
}) {
  const { t } = useT('spaces');
  return (
    <>
      {posts.length === 0 && <EmptyState title={t('SpacePage.quietTitle')}>{t('SpacePage.quietBody')}</EmptyState>}
      {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard spaceSlug={space.slug} item={item} canPin={canPin} /></Reveal>)}
      <OlderPosts key={posts.at(-1)?.post.id ?? 'none'} firstPage={posts} spaceId={space.id} spaceSlug={space.slug} canPin={canPin} />
    </>
  );
}
