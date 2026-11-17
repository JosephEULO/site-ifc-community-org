/**
 * The member's own score (Joey, Nov 17: "viewable just for that member to see no one else"). Shown only to the member,
 * on their own profile and their home page, while the switch is on. The database answers only for whoever asks, so
 * this card can never show anyone else's score. No rankings.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { fmtNumber, useT } from '@/core/i18n';
import { getMyMemberScore, MEMBER_SCORE_NAME, nextSteps, SCORE_GROUPS, type MemberScore, type ScorePartKey } from '@/core/memberScore';
import { Icon } from '@/design-system';

type IconName = Parameters<typeof Icon>[0]['name'];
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

/** An icon for each group of parts, as on the rest of the site. */
const GROUP_ICONS: Record<string, IconName> = {
  profile: 'members', posts: 'pen', comments: 'comment', connections: 'link', projects: 'projects', challenges: 'challenges', events: 'events',
};

/**
 * The score as a ring that fills to it (Joey, Nov 17: "Make the Buzz Score more visual"). It fills once on load, and
 * shows full at once for members who prefer less motion.
 */
function ScoreRing({ score, label }: { score: number; label: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(score)); return () => cancelAnimationFrame(id); }, [score]);
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div role="img" aria-label={label} className="relative grid size-28 shrink-0 place-items-center">
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-surface-2" />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-tungsten transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} />
      </svg>
      <span aria-hidden className="flex flex-col items-center leading-none">
        <span className="text-4xl font-semibold tabular-nums text-text">{fmtNumber(score)}</span>
        <span className="mt-1 text-xs text-text/70">/{fmtNumber(100)}</span>
      </span>
    </div>
  );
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
  const available = score.parts.reduce((n, p) => n + p.max, 0);
  const next = nextSteps(score, 1)[0];
  const gain = next && available ? Math.max(1, Math.round(((next.max - next.points) * 100) / available)) : 0;
  return (
    <StudioCard aria-labelledby={titleId} className={clsx('flex flex-col gap-5 p-5', className)}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <ScoreRing score={score.score} label={t('meter', { name, score: score.score })} />
        <div className="min-w-0 flex-1 basis-40">
          <h2 id={titleId} className="break-words font-display text-xl leading-tight">{t('title', { name })}</h2>
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-text/80"><Icon name="lock" className="mt-px size-3.5 shrink-0" />{t('private')}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t('breakdown')}</h3>
        {/* One column in a side card, more across on a wide profile. Labels wrap; nothing is cut off. */}
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-6 gap-y-3">
          {groups.map((g) => (
            <li key={g.id} className="flex items-center gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-tungsten/15"><Icon name={GROUP_ICONS[g.id] ?? 'spark'} className="size-[18px] text-tungsten" /></span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="break-words">{t(`groups.${g.id}`)}</span>
                  <span className="text-xs tabular-nums text-text/80">{t('points', { points: fmtNumber(g.points), max: fmtNumber(g.max) })}</span>
                </div>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className={clsx('h-full rounded-full', g.points >= g.max ? 'bg-success' : 'bg-tungsten')} style={{ width: `${Math.round((g.points / g.max) * 100)}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {next && (
        <Link to={TIP_LINKS[next.key]} className="flex items-start gap-3 rounded-lg border border-tungsten/40 bg-tungsten/10 p-3 text-sm transition hover:border-tungsten motion-reduce:transition-none">
          <Icon name="spark" className="mt-0.5 size-4 shrink-0 text-tungsten" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{t('nudgeLead', { name })}</span> {t(`tips.${next.key}`)} <span className="text-text/80">{t('nudgeGain', { count: gain })}</span>
          </span>
        </Link>
      )}
      <p className="text-xs text-text/75">{t('how')}</p>
    </StudioCard>
  );
}
