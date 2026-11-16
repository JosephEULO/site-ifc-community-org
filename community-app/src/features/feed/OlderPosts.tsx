import { useState } from 'react';
import { FEED_PAGE, getOlderPosts, type FeedItem } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { PostCard } from './PostCard';

/**
 * "Show older posts" under a feed (code check M7). A feed's first page holds the newest posts (pinned ones first);
 * each press brings the next page, until there are no more. Use it with `key` set to the feed's identity, so a new
 * first page starts over.
 */
export function OlderPosts({ firstPage, spaceId, spaceSlug }: { firstPage: FeedItem[]; spaceId?: string; spaceSlug?: string }) {
  const { viewer } = useViewer();
  const [pages, setPages] = useState<FeedItem[][]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = [...firstPage, ...pages.flat()].filter((i) => !i.post.pinned);
  const oldest = shown.at(-1)?.post.createdAt;
  const lastPage = pages.at(-1) ?? firstPage;
  const more = Boolean(oldest) && lastPage.length >= FEED_PAGE;
  const seen = new Set(firstPage.map((i) => i.post.id));
  const extra = pages.flat().filter((i) => !seen.has(i.post.id));

  const load = async () => {
    if (!oldest) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = await getOlderPosts(viewer, spaceId, oldest);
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
      {extra.map((item) => <PostCard key={item.post.id} item={item} spaceSlug={spaceSlug ?? item.space?.slug} />)}
      {more && (
        <div className="flex flex-col items-center gap-2 py-2">
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={busy}>{busy ? 'Loading…' : 'Show older posts'}</Button>
          {failed && <p role="alert" className="text-sm text-muted">Older posts couldn’t be loaded. Try again.</p>}
        </div>
      )}
    </>
  );
}
