import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { addComment, canEditWriting, editComment, editPost, getMemberById, hasReacted, reactionCount, toggleReaction, type FeedItem } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { MAX_COMMENT_CHARS, MAX_POST_CHARS } from '@/core/profile/postSchema';
import type { Comment, Post, ReactionKey } from '@/core/types';
import { Avatar, Button, Card, Icon, MockBadge, RoleLine } from '@/design-system';
import { PostMediaView } from './PostMedia';
import { RichText, RichTextField } from '@/features/richtext';
import { richTextLength } from '@/core/richtext';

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

/**
 * Inline editing for a post or a comment, with the same rich text editor used to write it.
 * Members see Edit only on their own words; the super-admin sees it on everyone's (Joey, 2026-11-12).
 */
function EditWriting({ label, initial, maxLength, variant, size, allowEmpty = false, onSave, onCancel }: {
  label: string; initial: string; maxLength: number; variant: 'full' | 'compact'; size: 'sm' | 'md'; allowEmpty?: boolean;
  onSave: (body: string) => Promise<string | null>; onCancel: () => void;
}) {
  const [body, setBody] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form className="mt-3 flex flex-col gap-2" onSubmit={async (e) => {
      e.preventDefault();
      setSaving(true);
      const problem = await onSave(body);
      setSaving(false);
      setError(problem);
    }}>
      <RichTextField ariaLabel={label} value={body} onChange={setBody} maxLength={maxLength} variant={variant} size={size} embeds={variant === 'full'} minHeight={size === 'sm' ? '2.75rem' : '5rem'} />
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving || (!allowEmpty && !richTextLength(body))} className="px-4 py-2">{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} className="px-4 py-2">Cancel</Button>
      </div>
    </form>
  );
}

export function PostCard({ item, spaceSlug }: { item: FeedItem; spaceSlug?: string }) {
  const { author, space } = item;
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  // Local copy so reactions and comments update instantly; the mock API is the source of truth.
  const [post, setPost] = useState<Post>(item.post);
  const [showComments, setShowComments] = useState(false);
  const [draft, setDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentId = useId();
  const me = viewer.member?.id;
  const [editing, setEditing] = useState<null | 'post' | string>(null);
  const savePost = async (body: string) => {
    const result = await editPost(viewer, post.id, body);
    if (!result.ok) return result.errors[0] ?? 'Something went wrong.';
    setPost(result.value);
    setEditing(null);
    queryClient.invalidateQueries({ queryKey: ['feed'] });
    return null;
  };
  const saveComment = (c: Comment) => async (body: string) => {
    const result = await editComment(viewer, post.id, c.id, body);
    if (!result.ok) return result.errors[0] ?? 'Something went wrong.';
    setPost((p) => ({ ...p, comments: p.comments.map((x) => (x.id === c.id ? result.value : x)) }));
    setEditing(null);
    return null;
  };

  const react = useMutation({
    mutationFn: (key: ReactionKey) => toggleReaction(viewer, post.id, key),
    onSuccess: (result) => { if (result.ok) setPost(result.value); },
  });

  const comment = useMutation({
    mutationFn: (body: string) => addComment(viewer, post.id, body),
    onSuccess: (result) => {
      if (!result.ok) return setCommentError(result.errors[0] ?? 'Something went wrong.');
      setPost((p) => ({ ...p, comments: [...p.comments, result.value] }));
      setDraft('');
      setCommentError(null);
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  return (
    <Card as="article" className="p-5 sm:p-6">
      <header className="flex items-start gap-3">
        <Link to={`/members/${author.handle}`} aria-hidden="true" tabIndex={-1} className="shrink-0 rounded-full"><Avatar member={author} /></Link>
        <div className="min-w-0 flex-1">
          <Link to={`/members/${author.handle}`} className="font-medium hover:underline">{author.displayName}</Link>
          <RoleLine roles={author.roles} size="sm" spaceSlug={spaceSlug} />
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <time dateTime={post.createdAt}>{timeAgo(post.createdAt)}</time>
            {space && <>·<Link to={space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`} className="hover:text-text">{space.name}</Link></>}
            ·<VisibilityTag item={item} />
            {post.demoCreated && <MockBadge className="ml-1">Demo post</MockBadge>}
          </p>
        </div>
        {canEditWriting(viewer, post.authorId) && editing !== 'post' && (
          <button type="button" onClick={() => setEditing('post')} aria-label={me === post.authorId ? 'Edit your post' : `Edit ${author.displayName}'s post`}
            className="shrink-0 px-2 py-1 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-text">Edit</button>
        )}
      </header>

      {editing === 'post'
        ? <EditWriting label="Edit post" initial={post.body} allowEmpty={Boolean(post.media)} maxLength={MAX_POST_CHARS} variant="full" size="md" onSave={savePost} onCancel={() => setEditing(null)} />
        : post.body && <RichText text={post.body} className="mt-4 text-text/95" />}
      {post.media && <PostMediaView media={post.media} />}

      <footer className="mt-4 flex flex-wrap items-center gap-1 border-t border-line pt-3">
        {(Object.keys(reactionMeta) as ReactionKey[]).map((key) => {
          const active = hasReacted(post, key, me);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              disabled={!me || react.isPending}
              title={me ? reactionMeta[key].label : 'Join to react'}
              onClick={() => react.mutate(key)}
              className={clsx('inline-flex items-center gap-1.5 px-3 py-1.5 text-sm transition disabled:cursor-default', active ? 'font-semibold text-tungsten enabled:hover:bg-surface-2' : 'text-muted enabled:hover:bg-surface-2 enabled:hover:text-text')}
            >
              <Icon name={reactionMeta[key].icon} className="size-4" />
              <span className="tabular-nums">{reactionCount(post, key)}</span>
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
          <m.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <ul className="flex flex-col gap-3 pt-3">
              {post.comments.length === 0 && <li className="text-sm text-muted">No comments yet. Start the conversation.</li>}
              {post.comments.map((c) => {
                const who = getMemberById(c.authorId);
                return (
                  <li key={c.id} className="flex gap-3">
                    {who && <Avatar member={who} size="sm" />}
                    <div className={clsx('min-w-0 bg-surface-2 px-4 py-2.5 text-sm', editing === c.id && 'flex-1')}>
                      <p className="flex items-baseline gap-1 font-medium">
                        <span>{who ? <Link to={`/members/${who.handle}`} className="hover:underline">{who.displayName}</Link> : 'Member'} <span className="ml-1 text-xs font-normal text-muted">{timeAgo(c.createdAt)}</span></span>
                        {canEditWriting(viewer, c.authorId) && editing !== c.id && (
                          <button type="button" onClick={() => setEditing(c.id)} aria-label={me === c.authorId ? 'Edit your comment' : `Edit ${who?.displayName ?? 'this member'}'s comment`}
                            className="ml-auto pl-3 text-xs font-normal text-muted hover:text-text hover:underline">Edit</button>
                        )}
                      </p>
                      {who && <RoleLine roles={who.roles} size="sm" spaceSlug={spaceSlug} />}
                      {editing === c.id
                        ? <EditWriting label="Edit comment" initial={c.body} maxLength={MAX_COMMENT_CHARS} variant="compact" size="sm" onSave={saveComment(c)} onCancel={() => setEditing(null)} />
                        : <RichText text={c.body} size="sm" className="mt-0.5 text-text/90" />}
                    </div>
                  </li>
                );
              })}
            </ul>
            {viewer.member ? (
              <form
                className="mt-3 flex items-start gap-3"
                onSubmit={(e) => { e.preventDefault(); comment.mutate(draft); }}
              >
                <Avatar member={viewer.member} size="sm" />
                <div className="flex-1">
                  <label id={commentId} className="sr-only">Write a comment</label>
                  <RichTextField
                    labelId={commentId}
                    value={draft}
                    onChange={setDraft}
                    maxLength={MAX_COMMENT_CHARS}
                    placeholder="Add respectful, useful feedback…"
                    variant="compact"
                    size="sm"
                    minHeight="2.75rem"
                  />
                  {commentError && <p role="alert" className="mt-1 text-xs text-danger">{commentError}</p>}
                </div>
                <Button type="submit" disabled={!richTextLength(draft) || comment.isPending} className="px-4 py-2.5">Post</Button>
              </form>
            ) : (
              <p className="mt-3 text-sm text-muted"><Link to="/join" className="text-tungsten hover:underline">Join the Collective</Link> to comment and react.</p>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
