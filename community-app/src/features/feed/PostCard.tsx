import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useLayout } from '@/core/layout';
import { rankedRoleLabels } from '@/core/taxonomy';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { addComment, canEditWriting, removePostVideo, restorePostVideo, editComment, editPost, isTaggedIn, removeMyTag, setCommentHidden, setPostHidden, setPostPinned, taggedHandles, visibleComments, hasReacted, reactionCount, toggleReaction, type FeedItem } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, canModerateInSpace, isSuperAdmin } from '@/core/permissions';
import { TrashConfirm } from '@/features/admin/MoveToTrash';
import { timeAgo } from '@/core/format';
import { MAX_COMMENT_CHARS, MAX_POST_CHARS } from '@/core/profile/postSchema';
import type { Comment, Post, ReactionKey } from '@/core/types';
import { AiBadge, showsAiTag, Avatar, Button, Card, Icon, MockBadge, QuietBoundary, RoleLine, memberHref } from '@/design-system';
import { PostMediaView } from './PostMedia';
import { DeleteVideoDialog, ReplaceVideoDialog } from './VideoDialogs';
import { RichText, RichTextField } from '@/features/richtext';
import { richTextLength } from '@/core/richtext';
import { AnswerControls, PollView, SaveButton } from '../community/PostExtras';
import { ReportDialog } from '@/features/moderation/ReportDialog';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useMembersById } from '@/core/members/useMembersById';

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

const menuItem = 'flex w-full cursor-pointer items-center px-3 py-2 text-sm text-text outline-none data-[highlighted]:bg-surface';

/** The "…" menu on a post or comment: Edit for its author, plus moderation for moderators and the super-admin. */
function WritingMenu({ label, items }: { label: string; items: { key: string; label: string; run: () => void; danger?: boolean }[] }) {
  if (!items.length) return null;
  return (
    <Dropdown.Root>
      <Dropdown.Trigger aria-label={label} className="shrink-0 px-2 py-1 text-muted transition hover:bg-surface-2 hover:text-text data-[state=open]:bg-surface-2">
        <span aria-hidden className="text-base leading-none tracking-widest">···</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={4} className="z-50 min-w-40 border border-line bg-surface-2 py-1 shadow-2xl">
          {items.map((it) => (
            <Dropdown.Item key={it.key} onSelect={it.run} className={clsx(menuItem, it.danger && 'text-danger')}>{it.label}</Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

type PostCardProps = { item: FeedItem; spaceSlug?: string; openComments?: boolean };

/** One post. A crash inside one post shows a small note in its place instead of blanking the feed (code check H2). */
export function PostCard(props: PostCardProps) {
  return (
    <QuietBoundary name="PostCard" fallback={<Card className="p-4 text-sm text-muted">This post couldn’t be shown.</Card>}>
      <PostCardInner {...props} />
    </QuietBoundary>
  );
}

function PostCardInner({ item, spaceSlug, openComments = false }: PostCardProps) {
  const { author, space } = item;
  const { viewer } = useViewer();
  const layoutName = useLayout();
  const queryClient = useQueryClient();
  // Local copy so reactions and comments update instantly; the mock API is the source of truth.
  const [post, setPost] = useState<Post>(item.post);
  const [showComments, setShowComments] = useState(openComments);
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
  const moderator = canModerate(viewer);
  // A Space's own moderators hide and restore posts and comments there (Joey, option B).
  const canHide = canModerateInSpace(viewer, space);
  const [modError, setModError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<null | { commentId?: string; authorName: string }>(null);
  const untag = async (commentId?: string) => {
    const result = await removeMyTag(viewer, post.id, commentId);
    if (!result.ok) return setModError(result.errors[0] ?? 'Something went wrong.');
    setModError(null);
    setPost(result.value);
  };
  const moderate = async (run: () => Promise<{ ok: true; value: Post } | { ok: false; errors: string[] }>) => {
    const result = await run();
    if (!result.ok) return setModError(result.errors[0] ?? 'Something went wrong.');
    setModError(null);
    setPost(result.value);
    queryClient.invalidateQueries({ queryKey: ['feed'] });
  };
  const hideComment = async (c: Comment, hidden: boolean) => {
    const result = await setCommentHidden(viewer, post.id, c.id, hidden);
    if (!result.ok) return setModError(result.errors[0] ?? 'Something went wrong.');
    setModError(null);
    setPost((p) => ({ ...p, comments: p.comments.map((x) => (x.id === c.id ? result.value : x)) }));
  };
  const [videoDialog, setVideoDialog] = useState<null | 'replace' | 'delete'>(null);
  // Super Admin only (milestone 7): the post or a comment goes to the 30-day trash.
  const [trashing, setTrashing] = useState<null | { kind: 'post' | 'comment'; id: string; label: string }>(null);
  const superAdmin = isSuperAdmin(viewer);
  const hasVideo = post.media?.kind === 'video';
  const hasRemovedVideo = post.removedMedia?.kind === 'video';
  const videoDone = (p: Post) => { setPost(p); setVideoDialog(null); setModError(null); queryClient.invalidateQueries({ queryKey: ['feed'] }); };
  const postMenu = [
    ...(canEditWriting(viewer, post.authorId) ? [{ key: 'edit', label: 'Edit post', run: () => setEditing('post') }] : []),
    ...(moderator && !post.hiddenAt ? [{ key: 'pin', label: post.pinned ? 'Unpin' : 'Pin to top', run: () => moderate(() => setPostPinned(viewer, post.id, !post.pinned)) }] : []),
    ...(canHide ? [{ key: 'hide', label: post.hiddenAt ? 'Restore post' : 'Hide post', danger: !post.hiddenAt, run: () => moderate(() => setPostHidden(viewer, post.id, !post.hiddenAt)) }] : []),
    // Videos (Joey, 2026-11-12): replace, take down for now, or delete for good.
    ...(moderator && (hasVideo || hasRemovedVideo) ? [{ key: 'video-replace', label: 'Replace video', run: () => setVideoDialog('replace') }] : []),
    ...(moderator && hasVideo ? [{ key: 'video-remove', label: 'Remove video', run: () => moderate(() => removePostVideo(viewer, post.id)) }] : []),
    ...(moderator && hasRemovedVideo ? [{ key: 'video-restore', label: 'Put video back', run: () => moderate(() => restorePostVideo(viewer, post.id)) }] : []),
    ...(moderator && (hasVideo || hasRemovedVideo) ? [{ key: 'video-delete', label: 'Delete video', danger: true, run: () => setVideoDialog('delete') }] : []),
    ...(isTaggedIn(viewer, post) ? [{ key: 'untag', label: 'Remove my tag', run: () => void untag() }] : []),
    ...(superAdmin ? [{ key: 'trash', label: 'Move to trash', danger: true, run: () => setTrashing({ kind: 'post', id: post.id, label: `${author.displayName}'s post` }) }] : []),
    ...(me && me !== post.authorId ? [{ key: 'report', label: 'Report post', run: () => setReporting({ authorName: author.displayName }) }] : []),
  ];
  const comments = visibleComments(viewer, post);
  const commenters = useMembersById(comments.filter((c) => !c.author).map((c) => c.authorId));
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

  const studio = layoutName === 'studio';
  const primaryRole = rankedRoleLabels(author.roles)[0];
  return (
    <Card as="article" className={clsx('p-5 sm:p-6', post.hiddenAt && 'opacity-70')}>
      <header className="flex items-start gap-3">
        <Link to={`/members/${author.handle}`} aria-hidden="true" tabIndex={-1} className="shrink-0 rounded-[22%]"><Avatar member={author} /></Link>
        <div className="min-w-0 flex-1">
          {studio ? (
            // Studio layout (Joey's mockups): name with the primary role as a gold pill, and "In <Space>" in gold.
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Link to={`/members/${author.handle}`} className="text-[17px] font-semibold hover:underline">{author.displayName}</Link>{showsAiTag(author) && <AiBadge />}
              {primaryRole && (
                <Link to={spaceSlug ? `/spaces/${spaceSlug}?tab=members&role=${primaryRole.role.id}` : `/members?role=${primaryRole.role.id}`} className="rounded-full border border-tungsten/70 px-2 py-px text-[11px] font-medium text-tungsten hover:bg-tungsten/10">
                  <span className="sr-only">Primary role: </span>{primaryRole.label}
                </Link>
              )}
            </p>
          ) : (
            <>
              <Link to={`/members/${author.handle}`} className="font-medium hover:underline">{author.displayName}</Link>{showsAiTag(author) && <AiBadge />}
              <RoleLine roles={author.roles} size="sm" spaceSlug={spaceSlug} />
            </>
          )}
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <time dateTime={post.createdAt}>{timeAgo(post.createdAt)}</time>
            {space && <>·{studio ? <span>In <Link to={space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`} className="font-medium text-tungsten hover:underline">{space.name}</Link></span> : <Link to={space.slug === 'lab' ? '/lab' : `/spaces/${space.slug}`} className="hover:text-text">{space.name}</Link>}</>}
            ·<VisibilityTag item={item} />
            {post.demoCreated && <MockBadge className="ml-1">Demo post</MockBadge>}
          </p>
        </div>
        {editing !== 'post' && <WritingMenu label={`Options for ${author.displayName}'s post`} items={postMenu} />}
      </header>
      {trashing && <div className="mt-3"><TrashConfirm kind={trashing.kind} id={trashing.id} label={trashing.label} onDone={() => setTrashing(null)} onCancel={() => setTrashing(null)} /></div>}
      {post.pinned && <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-tungsten">Pinned</p>}
      {post.kind === 'question' && <p className="mt-3 text-xs font-semibold uppercase tracking-[0.14em] text-tungsten">Question</p>}
      {post.kind === 'discussion' && post.title && <h2 className="mt-3 font-display text-2xl leading-tight">{post.title}</h2>}
      {post.hiddenAt && <p className="mt-3 border border-dashed border-line px-3 py-2 text-xs text-muted">Hidden from members. Only moderators and the super-admin can see it.</p>}
      {modError && <p role="alert" className="mt-2 text-xs text-danger">{modError}</p>}

      {editing === 'post'
        ? <EditWriting label="Edit post" initial={post.body} allowEmpty={Boolean(post.media)} maxLength={MAX_POST_CHARS} variant="full" size="md" onSave={savePost} onCancel={() => setEditing(null)} />
        : post.body && <RichText text={post.body} tagged={taggedHandles(post)} className="mt-4 text-text/95" />}
      {post.media && <PostMediaView media={post.media} />}
      {post.kind === 'poll' && <PollView post={post} />}
      {moderator && hasRemovedVideo && <p className="mt-4 border border-dashed border-line px-3 py-2 text-xs text-muted">Video removed from members' view. Use the post's menu to put it back or delete it.</p>}
      {!post.body && !post.media && !hasRemovedVideo && post.mediaDeletedAt && <p className="mt-4 text-sm text-muted">This video was removed.</p>}
      {!moderator && !post.body && !post.media && !post.mediaDeletedAt && <p className="mt-4 text-sm text-muted">This video was removed.</p>}
      {videoDialog === 'replace' && <ReplaceVideoDialog post={post} authorName={author.displayName} onDone={videoDone} onClose={() => setVideoDialog(null)} />}
      {videoDialog === 'delete' && <DeleteVideoDialog post={post} authorName={author.displayName} onDone={videoDone} onClose={() => setVideoDialog(null)} />}
      {reporting && <ReportDialog postId={post.id} commentId={reporting.commentId} authorName={reporting.authorName} onClose={() => setReporting(null)} />}

      <footer className="ifc-post-footer mt-4 flex flex-wrap items-center gap-1 border-t border-line pt-3">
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
              <span className={clsx('tabular-nums', reactionCount(post, key) === 0 && 'ifc-zero')}>{reactionCount(post, key)}</span>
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
          {comments.length} {post.kind === 'question' ? (comments.length === 1 ? 'answer' : 'answers') : comments.length === 1 ? 'comment' : 'comments'}
        </button>
        <SaveButton post={post} />
      </footer>

      <AnimatePresence initial={false}>
        {showComments && (
          <m.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <ul className="flex flex-col gap-3 pt-3">
              {comments.length === 0 && <li className="text-sm text-muted">No comments yet. Start the conversation.</li>}
              {comments.map((c) => {
                const who = c.author ?? commenters.get(c.authorId);
                return (
                  <li key={c.id} className="flex gap-3">
                    {who && <Avatar member={who} size="sm" to={memberHref(who)} />}
                    <div className={clsx('min-w-0 bg-surface-2 px-4 py-2.5 text-sm', editing === c.id && 'flex-1', c.hiddenAt && 'opacity-70')}>
                      <p className="flex items-baseline gap-1 font-medium">
                        <span>{who ? <><Link to={`/members/${who.handle}`} className="hover:underline">{who.displayName}</Link>{showsAiTag(who) && <AiBadge />}</> : 'Member'} <span className="ml-1 text-xs font-normal text-muted">{timeAgo(c.createdAt)}</span></span>
                        {editing !== c.id && (
                          <span className="ml-auto pl-2 font-normal">
                            <WritingMenu label={`Options for ${who?.displayName ?? 'this member'}'s comment`} items={[
                              ...(canEditWriting(viewer, c.authorId) ? [{ key: 'edit', label: 'Edit comment', run: () => setEditing(c.id) }] : []),
                              ...(canHide ? [{ key: 'hide', label: c.hiddenAt ? 'Restore comment' : 'Hide comment', danger: !c.hiddenAt, run: () => void hideComment(c, !c.hiddenAt) }] : []),
                              ...(isTaggedIn(viewer, post, c.id) ? [{ key: 'untag', label: 'Remove my tag', run: () => void untag(c.id) }] : []),
                              ...(superAdmin ? [{ key: 'trash', label: 'Move to trash', danger: true, run: () => setTrashing({ kind: 'comment', id: c.id, label: `${who?.displayName ?? 'this member'}'s comment` }) }] : []),
                              ...(me && me !== c.authorId ? [{ key: 'report', label: 'Report comment', run: () => setReporting({ commentId: c.id, authorName: who?.displayName ?? 'this member' }) }] : []),
                            ]} />
                          </span>
                        )}
                      </p>
                      {who && <RoleLine roles={who.roles} size="sm" spaceSlug={spaceSlug} />}
                      {c.hiddenAt && <p className="mt-1 text-[11px] text-muted">Hidden from members.</p>}
                      {editing === c.id
                        ? <EditWriting label="Edit comment" initial={c.body} maxLength={MAX_COMMENT_CHARS} variant="compact" size="sm" onSave={saveComment(c)} onCancel={() => setEditing(null)} />
                        : <RichText text={c.body} size="sm" tagged={taggedHandles(post, c.id)} className="mt-0.5 text-text/90" />}
                      {post.kind === 'question' && !c.hiddenAt && <AnswerControls post={post} comment={c} />}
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
                  <HumanCheck action="comment" className="mt-2" />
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
