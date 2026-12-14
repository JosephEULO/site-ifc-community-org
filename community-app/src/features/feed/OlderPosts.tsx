import { useState } from 'react';
import { FEED_PAGE, getOlderPosts, rowCount, type FeedCursor, type FeedItem, type OlderPostsPage } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { PostCard } from './PostCard';
import { useT } from '@/core/i18n';

/**
 * "Show older posts" under a feed (code check M7). A feed's first page holds the newest posts (pinned ones first);
 * each press brings the next page, until there are no more. Pages follow (time, id), so posts sharing a timestamp
 * aren't skipped, and "more" is decided from the rows the database sent. Use it with `key` set to the feed's
 * identity, so a new first page starts over.
 */
export function OlderPosts({ firstPage, spaceId, spaceSlug, canPin }: { firstPage: FeedItem[]; spaceId?: string; spaceSlug?: string; /** Passed to each PostCard (a chapter lead on their chapter's wall). */ canPin?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('feed');
  const [pages, setPages] = useState<OlderPostsPage[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lastOfFirst = firstPage.filter((i) => !i.post.pinned).at(-1)?.post;
  const lastPage = pages.at(-1);
  const cursor: FeedCursor | null = lastPage ? lastPage.next : lastOfFirst ? { at: lastOfFirst.createdAt, id: lastOfFirst.id } : null;
  const more = Boolean(cursor) && (lastPage ? lastPage.more : rowCount(firstPage) >= FEED_PAGE);
  const seen = new Set(firstPage.map((i) => i.post.id));
  const extra = pages.flatMap((p) => p.items).filter((i) => !seen.has(i.post.id));

  const load = async () => {
    if (!cursor) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = await getOlderPosts(viewer, spaceId, cursor);
      setPages((p) => [...p, next]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (!more && extra.length === 0) return null;
  return (
    <>
      {extra.map((item) => <PostCard key={item.post.id} item={item} spaceSlug={spaceSlug ?? item.space?.slug} canPin={canPin} />)}
      {more && (
        <div className="flex flex-col items-center gap-2 py-2">
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={busy}>{busy ? t('common:loading') : t('OlderPosts.show')}</Button>
          {failed && <p role="alert" className="text-sm text-muted">{t('OlderPosts.failed')}</p>}
        </div>
      )}
    </>
  );
}
