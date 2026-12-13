import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { chooseBestAnswer, getPoll, getQuestion, savedPostIds, setSaved, voteAnswer, voteInPoll } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import type { Comment, Post } from '@/core/types';
import { Icon } from '@/design-system';
import { timeUntil } from './time';
import { useT } from '@/core/i18n';

/** Save a post for later (milestone 8). Only you see what you saved. */
export function SaveButton({ post }: { post: Post }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const me = viewer.member?.id;
  const qc = useQueryClient();
  const { data: saved = [] } = useQuery({ queryKey: ['saved', me], queryFn: () => savedPostIds(viewer), enabled: Boolean(me) });
  const isSaved = saved.includes(post.id);
  const [error, setError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: () => setSaved(viewer, post.id, !isSaved),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('failed'));
      setError(null);
      void qc.invalidateQueries({ queryKey: ['saved'] });
    },
  });
  if (!me) return null;
  return (
    <>
      <button
        type="button"
        aria-pressed={isSaved}
        onClick={() => toggle.mutate()}
        disabled={toggle.isPending}
        className={clsx('ifc-btn-sm inline-flex items-center gap-1.5 px-3 py-1.5 text-sm transition hover:bg-surface-2', isSaved ? 'font-semibold text-tungsten' : 'text-muted hover:text-text')}
      >
        <Icon name="saved" className="size-4" />{isSaved ? t('common:saved') : t('common:save')}{" "}<span className="sr-only">{t('SaveButton.post')}</span>
      </button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </>
  );
}

/** A poll on a post: one vote each, changeable until it closes. Results show after you vote. */
export function PollView({ post }: { post: Post }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const groupId = useId();
  const key = ['poll', post.id, viewer.member?.id];
  const { data: poll } = useQuery({ queryKey: key, queryFn: () => getPoll(viewer, post.id) });
  const [error, setError] = useState<string | null>(null);
  const vote = useMutation({
    mutationFn: (idx: number) => voteInPoll(viewer, post.id, idx),
    onSuccess: (r) => { if (!r.ok) return setError(r.errors[0] ?? t('failed')); setError(null); void qc.invalidateQueries({ queryKey: ['poll', post.id] }); },
  });
  if (!poll) return null;
  const canVote = Boolean(viewer.member) && !poll.closed;
  const max = Math.max(1, ...poll.options.map((o) => o.votes ?? 0));
  return (
    <fieldset className="mt-4 border border-line p-4" aria-describedby={`${groupId}-status`}>
      <legend className="label-caps px-1 text-tungsten">{t('PollView.poll')}</legend>
      <ul className="flex flex-col gap-2">
        {poll.options.map((o) => {
          const share = poll.total ? Math.round(((o.votes ?? 0) / poll.total) * 100) : 0;
          const mine = poll.mine === o.idx;
          return (
            <li key={o.idx}>
              <button
                type="button"
                aria-pressed={mine}
                disabled={!canVote || vote.isPending}
                onClick={() => vote.mutate(o.idx)}
                className={clsx('relative flex w-full items-center justify-between gap-3 overflow-hidden border px-3 py-2 text-start text-sm transition disabled:cursor-default',
                  mine ? 'border-tungsten text-text' : 'border-line enabled:hover:border-muted')}
              >
                {poll.showingResults && <span aria-hidden className="absolute inset-y-0 start-0 bg-tungsten-soft motion-safe:transition-[width]" style={{ width: `${((o.votes ?? 0) / max) * 100}%` }} />}
                <span className="relative min-w-0 break-words">{o.label}{mine && <span className="sr-only">{t('PollView.yourVote')}</span>}</span>
                {poll.showingResults && <span className="relative tabular-nums text-muted">{share}%<span className="sr-only">{t('PollView.srVotes', { count: o.votes ?? 0 })}</span></span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p id={`${groupId}-status`} className="mt-2 text-xs text-muted">
        {[
          poll.showingResults ? t('PollView.votes', { count: poll.total ?? 0 }) : t('PollView.voteToSee'),
          poll.closed ? t('PollView.closed') : poll.closesAt ? t('PollView.closes', { when: timeUntil(poll.closesAt) }) : '',
          !viewer.member ? t('PollView.signInToVote') : '',
          canVote && poll.mine !== null ? t('PollView.canChange') : '',
        ].filter(Boolean).join(' · ')}
      </p>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </fieldset>
  );
}

export function useQuestion(post: Post) {
  const { viewer } = useViewer();
  return useQuery({ queryKey: ['question', post.id, viewer.member?.id], queryFn: () => getQuestion(viewer, post.id), enabled: post.kind === 'question' });
}

/** Under each answer to a question: vote it up, and for the asker, choose it as the best answer. */
export function AnswerControls({ post, comment }: { post: Post; comment: Comment }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { data: q } = useQuestion(post);
  const [error, setError] = useState<string | null>(null);
  const done = (r: { ok: boolean; errors?: string[] }) => {
    if (!r.ok) return setError(r.errors?.[0] ?? t('failed'));
    setError(null);
    void qc.invalidateQueries({ queryKey: ['question', post.id] });
  };
  const up = useMutation({ mutationFn: (on: boolean) => voteAnswer(viewer, post.id, comment.id, on), onSuccess: done });
  const best = useMutation({ mutationFn: (on: boolean) => chooseBestAnswer(viewer, post.id, on ? comment.id : null), onSuccess: done });
  if (!q) return null;
  const votes = q.votes[comment.id] ?? { count: 0, mine: false };
  const isBest = q.bestAnswerId === comment.id;
  const me = viewer.member?.id;
  const canVote = Boolean(me) && me !== comment.authorId;
  const canChoose = me === post.authorId;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
      {isBest && <span className="inline-flex items-center gap-1 font-semibold text-success"><Icon name="spark" className="size-3.5" />{t('AnswerControls.bestAnswer')}</span>}
      <button type="button" aria-pressed={votes.mine} disabled={!canVote || up.isPending} onClick={() => up.mutate(!votes.mine)}
        className={clsx('px-2 py-0.5 transition disabled:cursor-default', votes.mine ? 'font-semibold text-tungsten' : 'text-muted enabled:hover:text-text')}>
        ▲ {votes.count}{" "}<span className="sr-only">{votes.mine ? t('AnswerControls.removeVote') : t('AnswerControls.voteUp')}</span>
      </button>
      {canChoose && (
        <button type="button" onClick={() => best.mutate(!isBest)} disabled={best.isPending} className="px-2 py-0.5 text-muted hover:text-text">
          {isBest ? t('AnswerControls.clearBest') : t('AnswerControls.chooseBest')}
        </button>
      )}
      {error && <span role="alert" className="text-danger">{error}</span>}
    </div>
  );
}
