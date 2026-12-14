/**
 * The chapter wall (switch chapter_wall, off to start; owner, Dec 14, 2026): a chapter's page shows its Room's wall, the
 * same posts, replies, reactions, media, pinned posts, reporting and moderation as the Room's Activity tab, through the
 * same pieces (SharePrompt and RoomWall). The data service decides who gets what (cloudflare/data/src/modules/chapterWall.js):
 * the chapter's members and coordinators, and the Super Admin, read and take part; others get a short read-only preview
 * when the chapter allows guest preview, or a note to join. Off, nothing shows here and the chapter page is as before.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getSpace, isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getChapterWall, type ChapterDetail } from '@/core/chapters';
import { useT } from '@/core/i18n';
import { Card, EmptyState, Reveal, Skeleton } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SharePrompt } from '../media/SharePrompt';
import { RoomWall } from '../spaces/RoomWall';

export function ChapterWallPanel({ chapter }: { chapter: ChapterDetail }) {
  const on = isModuleOn('chapter_wall') && Boolean(chapter.spaceId);
  return on ? <WallInner chapter={chapter} /> : null;
}

function WallInner({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: wall, isLoading } = useQuery({
    queryKey: ['chapters', 'wall', chapter.id, account.id, version],
    queryFn: () => getChapterWall(viewer, chapter.id),
  });
  const slug = wall?.mode === 'full' ? wall.space?.slug : undefined;
  // The same query the Room's own page uses, so a new post from the composer shows on both.
  const { data: room, isLoading: roomLoading } = useQuery({
    queryKey: ['space', slug, account.id, version],
    queryFn: () => getSpace(viewer, slug!),
    enabled: Boolean(slug),
  });
  if (isLoading) return <Skeleton className="h-40" />;
  if (!wall || wall.mode === 'none' || !wall.space) return null;
  const space = wall.space;

  return (
    <div data-chapter-wall={wall.mode}>
    <Card as="section" aria-labelledby="chapter-wall" className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chapter-wall" className="font-display text-2xl">{t('wallTitle')}</h2>
        {wall.mode === 'full' && <Link to={`/spaces/${space.slug}`} className="text-sm text-tungsten hover:underline">{t('wallOpenRoom')}</Link>}
      </div>

      {wall.mode === 'full' && (
        roomLoading ? <Skeleton className="h-40" /> : room ? (
          <>
            {wall.canPost && room.canParticipate
              ? <SharePrompt defaultAudience={room.space.id} room={room.space} label={t('wallShareIn', { name: chapter.name })} />
              : <p role="note" className="text-sm text-muted">{t('wallReadOnly', { name: chapter.name })}</p>}
            <RoomWall space={room.space} posts={room.posts} canPin={wall.canPin} />
          </>
        ) : <p className="text-sm text-muted">{t('wallUnavailable')}</p>
      )}

      {wall.mode === 'preview' && (
        <>
          <p role="note" className="text-sm text-muted">{t('wallPreviewNote', { name: chapter.name })}</p>
          {wall.preview.length === 0
            ? <EmptyState title={t('wallEmpty')}>{t('wallEmptyBody')}</EmptyState>
            : wall.preview.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} spaceSlug={space.slug} readOnly /></Reveal>)}
        </>
      )}

      {wall.mode === 'locked' && (
        <p role="note" className="text-sm text-muted">{viewer.member ? t('wallLocked', { name: chapter.name }) : t('wallLockedVisitor', { name: chapter.name })}</p>
      )}
    </Card>
    </div>
  );
}
