import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { getMemberById, type FeedItem } from '@/core/api/mockApi';
import { timeAgo } from '@/core/format';
import { Avatar, Card, Icon, Pill, RoleLine, Still } from '@/design-system';

type ReactionKey = 'applause' | 'insight' | 'heart';
const reactionMeta: Record<ReactionKey, { label: string; icon: 'applause' | 'insight' | 'heart' }> = {
  applause: { label: 'Applause', icon: 'applause' },
  insight: { label: 'Insightful', icon: 'insight' },
  heart: { label: 'Love', icon: 'heart' },
};

function VisibilityTag({ item }: { item: FeedItem }) {
  const v = item.post.visibility;
  if (v.kind === 'public') return <span className="inline-flex items-center gap-1"><Icon name="globe" className="size-3.5" />Public</span>;
  if (v.kind === 'members') return <span className="inline-flex items-center gap-1"><Icon name="users" className="size-3.5" />Members</span>;
  return <span className="inline-flex items-center gap-1"><Icon name="lock" className="size-3.5" />{item.space?.name ?? 'Space'} only</span>;
}

function Media({ item }: { item: FeedItem }) {
  const media = item.post.media;
  const [notice, setNotice] = useState(false);
  if (!media) return null;

  if (media.kind === 'video') {
    return (
      <div className="relative mt-4 overflow-hidden rounded-[var(--radius-card)]">
        <Still still={media.still} className="aspect-video w-full" />
        <button
          type="button"
          onClick={() => setNotice(true)}
          className="group absolute inset-0 grid place-items-center"
          aria-label={`Play video: ${media.still.alt}`}
        >
          <span className="grid size-16 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/30 backdrop-blur transition duration-300 group-hover:scale-105 group-hover:bg-black/60">
            <Icon name="play" className="ml-1 size-6" />
          </span>
        </button>
        <div className="pointer-events-none absolute bottom-3 left-3 flex gap-2 text-xs">
          <span className="rounded bg-black/60 px-1.5 py-0.5 tabular-nums text-white">0:{String(media.durationSec).padStart(2, '0')}</span>
          {media.captions && <span className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-white"><Icon name="cc" className="size-3.5" />Captions</span>}
        </div>
        <AnimatePresence>
          {notice && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 grid place-items-center bg-black/75 p-6 text-center"
              role="status"
            >
              <div>
                <p className="font-display text-2xl text-white">Mock video</p>
                <p className="mt-1 text-sm text-white/70">Real playback arrives once uploads are connected. This frame is a placeholder still.</p>
                <button type="button" onClick={() => setNotice(false)} className="mt-4 text-sm text-tungsten underline underline-offset-4">Close</button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  if (media.kind === 'image') {
    return <Still still={media.still} className="mt-4 aspect-[4/3] w-full rounded-[var(--radius-card)] sm:aspect-[16/10]" />;
  }

  return (
    <div className="mt-4 flex overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface-2">
      <Still still={media.still} className="w-32 shrink-0 sm:w-44" />
      <div className="p-4">
        <p className="label-caps text-tungsten">Project update</p>
        <p className="mt-1 font-display text-2xl">{media.projectTitle}</p>
        <Pill tone="tungsten" className="mt-2">{media.stage}</Pill>
      </div>
    </div>
  );
}

export function PostCard({ item }: { item: FeedItem }) {
  const { post, author, space } = item;
  const [mine, setMine] = useState<Record<ReactionKey, boolean>>({ applause: false, insight: false, heart: false });
  const [showComments, setShowComments] = useState(false);

  return (
    <Card as="article" className="p-5 sm:p-6">
      <header className="flex items-start gap-3">
        <Link to={`/members/${author.handle}`} className="shrink-0 rounded-full"><Avatar member={author} /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Link to={`/members/${author.handle}`} className="font-medium hover:underline">{author.displayName}</Link>
            <RoleLine roles={author.roles} size="sm" showAll={false} />
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <time dateTime={post.createdAt}>{timeAgo(post.createdAt)}</time>
            {space && <>·<Link to={space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`} className="hover:text-text">{space.name}</Link></>}
            ·<VisibilityTag item={item} />
          </p>
        </div>
      </header>

      <p className="mt-4 leading-relaxed text-text/95">{post.body}</p>
      <Media item={item} />

      <footer className="mt-4 flex flex-wrap items-center gap-1 border-t border-line pt-3">
        {(Object.keys(reactionMeta) as ReactionKey[]).map((key) => {
          const active = mine[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setMine((m) => ({ ...m, [key]: !m[key] }))}
              className={clsx('inline-flex items-center gap-1.5 px-3 py-1.5 text-sm transition', active ? 'bg-tungsten-soft text-tungsten' : 'text-muted hover:bg-surface-2 hover:text-text')}
            >
              <Icon name={reactionMeta[key].icon} className="size-4" />
              <span className="tabular-nums">{post.reactions[key] + (active ? 1 : 0)}</span>
              <span className="sr-only">{reactionMeta[key].label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={showComments}
          onClick={() => setShowComments((s) => !s)}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-muted transition hover:bg-surface-2 hover:text-text"
        >
          <Icon name="comment" className="size-4" />
          {post.comments.length} {post.comments.length === 1 ? 'comment' : 'comments'}
        </button>
      </footer>

      <AnimatePresence initial={false}>
        {showComments && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            {post.comments.length === 0 && <li className="pt-3 text-sm text-muted">No comments yet. Commenting arrives in milestone 3.</li>}
            {post.comments.map((c) => {
              const who = getMemberById(c.authorId);
              return (
                <li key={c.id} className="flex gap-3 pt-3">
                  {who && <Avatar member={who} size="sm" />}
                  <div className="rounded-[var(--radius-card)] bg-surface-2 px-4 py-2.5 text-sm">
                    <p className="font-medium">{who?.displayName}</p>
                    <p className="mt-0.5 text-text/90">{c.body}</p>
                  </div>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </Card>
  );
}
