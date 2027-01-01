import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { createPost } from '@/core/api';
import { addDiscussionCategory, discussionProblems, listDiscussionCategories, listDiscussions, markDiscussion } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { canModerateInSpace } from '@/core/permissions';
import { timeAgo } from '@/core/format';
import type { Space } from '@/core/types';
import { AiBadge, showsAiTag, Button, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, Skeleton } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useMembersById } from '@/core/members/useMembersById';
import { useT } from '@/core/i18n';

function NewDiscussion({ space, categories, onDone }: { space: Space; categories: { id: string; name: string }[]; onDone: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const start = useMutation({
    mutationFn: async () => {
      const input = { title, body, categoryId: categoryId || null };
      const problems = discussionProblems(input);
      if (problems.length) return { ok: false as const, errors: problems };
      const post = await createPost(viewer, { body, audience: space.id });
      if (!post.ok) return post;
      return markDiscussion(viewer, post.value.id, input);
    },
    onSuccess: (r) => {
      if (!r.ok) return setErrors(r.errors);
      void qc.invalidateQueries({ queryKey: ['discussions', space.id] });
      void qc.invalidateQueries({ queryKey: ['feed'] });
      void qc.invalidateQueries({ queryKey: ['space'] });
      onDone();
    },
  });
  return (
    <Card className="p-5">
      <form aria-label={t('NewDiscussion.formLabel')} className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
        <h3 className="font-display text-2xl">{t('NewDiscussion.heading')}</h3>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <label className={fieldLabelClass}>{t('NewDiscussion.title')}<input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        {categories.length > 0 && (
          <label className={fieldLabelClass}>{t('NewDiscussion.category')}
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`}><option value="">{t('NewDiscussion.noCategory')}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
        )}
        <span id="discussion-body" className={fieldLabelClass}>{t('NewDiscussion.body')}</span>
        <RichTextField labelId="discussion-body" value={body} onChange={setBody} maxLength={6000} variant="full" minHeight="6rem" />
        <HumanCheck action="post" />
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onDone}>{t('common:cancel')}</Button><Button type="submit" disabled={start.isPending}>{t('NewDiscussion.submit')}</Button></div>
      </form>
    </Card>
  );
}

/** A Space's Discussions tab (milestone 8): titled threads, newest activity first, in the Space's categories. */
export function DiscussionsPanel({ space, canParticipate }: { space: Space; canParticipate: boolean }) {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const [category, setCategory] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const { data: categories = [] } = useQuery({ queryKey: ['discussion-categories', space.id], queryFn: () => listDiscussionCategories(space.id) });
  const { data: threads, isLoading } = useQuery({ queryKey: ['discussions', space.id, category, account.id], queryFn: () => listDiscussions(viewer, space.id, category) });
  const authors = useMembersById((threads ?? []).map((th) => th.authorId));
  const mod = canModerateInSpace(viewer, space);
  const addCat = useMutation({
    mutationFn: () => addDiscussionCategory(viewer, space.id, newCat),
    onSuccess: (r) => { if (!r.ok) return setCatError(r.errors[0] ?? t('failed')); setCatError(null); setNewCat(''); void qc.invalidateQueries({ queryKey: ['discussion-categories', space.id] }); },
  });
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t('DiscussionsPanel.filterLabel')} className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={category === null} onClick={() => setCategory(null)} className={`border px-3 py-1 text-sm ${category === null ? 'border-tungsten text-tungsten' : 'border-line text-muted hover:text-text'}`}>{t('common:all')}</button>
          {categories.map((c) => <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)} className={`border px-3 py-1 text-sm ${category === c.id ? 'border-tungsten text-tungsten' : 'border-line text-muted hover:text-text'}`}>{c.name}</button>)}
        </div>
        {canParticipate && !composing && <Button type="button" onClick={() => setComposing(true)}>{t('DiscussionsPanel.start')}</Button>}
      </div>
      {composing && <NewDiscussion space={space} categories={categories} onDone={() => setComposing(false)} />}
      {isLoading ? <Skeleton className="h-32" /> : !threads?.length ? (
        <EmptyState level="h2" title={t('DiscussionsPanel.emptyTitle')}>{canParticipate ? t('DiscussionsPanel.emptyStart') : t('DiscussionsPanel.emptyJoin')}</EmptyState>
      ) : (
        <ul className="divide-y divide-line border border-line bg-surface">
          {threads.map((th) => {
            const author = authors.get(th.authorId);
            return (
              <li key={th.postId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link to={`/posts/${th.postId}`} className="font-medium hover:underline">{th.pinned && <span className="label-caps me-2 text-tungsten">{t('DiscussionsPanel.pinned')}</span>}{th.title}</Link>
                  <p className="text-xs text-muted">{author?.displayName ?? t('common:member')}{showsAiTag(author) && <AiBadge />}{catName(th.categoryId) ? ` · ${catName(th.categoryId)}` : ''}</p>
                </div>
                <p className="text-xs text-muted"><span className="tabular-nums">{th.replies}</span> {t('DiscussionsPanel.repliesWord', { count: th.replies })} · {t('DiscussionsPanel.active', { time: timeAgo(th.lastActivity) })}</p>
              </li>
            );
          })}
        </ul>
      )}
      {mod && (
        <form aria-label={t('DiscussionsPanel.addCategoryLabel')} className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); addCat.mutate(); }}>
          <label className={`${fieldLabelClass} flex-1`}>{t('DiscussionsPanel.newCategory')}<input value={newCat} maxLength={40} onChange={(e) => setNewCat(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder={t('DiscussionsPanel.newCategoryPlaceholder')} /></label>
          <Button type="submit" variant="secondary" disabled={addCat.isPending || newCat.trim().length < 2}>{t('DiscussionsPanel.addCategory')}</Button>
          {catError && <p role="alert" className="w-full text-xs text-danger">{catError}</p>}
        </form>
      )}
    </div>
  );
}
