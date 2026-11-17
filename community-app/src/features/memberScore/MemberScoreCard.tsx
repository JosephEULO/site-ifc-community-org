/**
 * The member's own score (Joey, Nov 17: "viewable just for that member to see no one else"). Shown only to the member,
 * on their own profile and their home page, while the switch is on. The database answers only for whoever asks, so
 * this card can never show anyone else's score. No rankings.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { fmtNumber, useT } from '@/core/i18n';
import { getMyMemberScore, MEMBER_SCORE_NAME, nextSteps, SCORE_GROUPS, type MemberScore, type ScorePartKey } from '@/core/memberScore';
import { Icon } from '@/design-system';
import { StudioCard } from '../studio/kit';

/** Where each tip takes the member. */
const TIP_LINKS: Record<ScorePartKey, string> = {
  photo: '/me/edit', bio: '/me/edit', role: '/me/edit', place: '/me/edit', posts: '/', answered: '/', comments: '/',
  connections: '/members', projects_started: '/projects', projects_joined: '/projects', challenge_entries: '/challenges',
  challenge_votes: '/challenges', events: '/events',
};

/** The score's name on screen, from the one constant (a language can translate it under memberScore:name). */
export function useMemberScoreName(): string {
  const { t } = useT('memberScore');
  return t('name', { defaultValue: MEMBER_SCORE_NAME });
}

export function MemberScoreCard({ className }: { className?: string }) {
  const { viewer } = useViewer();
  const on = isModuleOn('member_score') && Boolean(viewer.member);
  const { data } = useQuery({
    queryKey: ['member-score', viewer.member?.id], queryFn: () => getMyMemberScore(viewer), enabled: on, staleTime: 60_000,
  });
  if (!on || !data) return null;
  return <ScoreCard score={data} className={className} />;
}

function ScoreCard({ score, className }: { score: MemberScore; className?: string }) {
  const { t } = useT('memberScore');
  const name = useMemberScoreName();
  const titleId = useId();
  const byKey = new Map(score.parts.map((p) => [p.key, p]));
  const groups = SCORE_GROUPS.map((g) => {
    const parts = g.parts.map((k) => byKey.get(k)).filter((p) => p !== undefined);
    return { id: g.id, points: parts.reduce((n, p) => n + p.points, 0), max: parts.reduce((n, p) => n + p.max, 0) };
  }).filter((g) => g.max > 0);
  const tips = nextSteps(score);
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('flex flex-col gap-4 p-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={titleId} className="break-words font-display text-xl leading-tight">{t('title', { name })}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-text/80"><Icon name="lock" className="size-3.5 shrink-0" />{t('private')}</p>
        </div>
        <p className="shrink-0 text-4xl font-semibold leading-none tabular-nums text-tungsten">
          {fmtNumber(score.score)}<span className="ms-0.5 text-base text-text/70">/{fmtNumber(100)}</span>
        </p>
      </div>
      <div role="progressbar" aria-label={t('meter', { name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={score.score} className="h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-tungsten" style={{ width: `${score.score}%` }} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('breakdown')}</h3>
        {/* One column in a side card, more across on a wide profile. */}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-6 gap-y-2">
          {groups.map((g) => (
            <li key={g.id} className="flex flex-col justify-end gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="break-words">{t(`groups.${g.id}`)}</span>
                <span className="text-xs text-text/80">{t('points', { points: fmtNumber(g.points), max: fmtNumber(g.max) })}</span>
              </div>
              <div aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-tungsten/70" style={{ width: `${Math.round((g.points / g.max) * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      </div>
      {tips.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('tipsTitle', { name })}</h3>
          <ul className="flex flex-col gap-1.5">
            {tips.map((p) => (
              <li key={p.key} className="flex items-start gap-2 text-sm">
                <Icon name="spark" className="mt-0.5 size-4 shrink-0 text-tungsten" />
                <Link to={TIP_LINKS[p.key]} className="break-words hover:text-tungsten hover:underline">{t(`tips.${p.key}`)}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-text/75">{t('how')}</p>
    </StudioCard>
  );
}
