import { pathName } from '@/core/builder/pathNames';
import { useQuery } from '@tanstack/react-query';
import { getMyScorecard, LEVELS, MAX_FREE_MONTHS, PARTICIPATION, POINTS, REWARD_PATHS, scorecardOn, setHideFromTop, setRewardPath, type RewardPath, DAILY_CAP, UPVOTE_CAP, type BuilderReward, type ParticipationReason } from '@/core/builder';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Skeleton, Switch } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { Row, Section } from '@/features/settings/SettingsParts';
import { levelLabel } from './rewardLabels';
import { StepsView } from './StepsView';

/**
 * Beta Builder points (switch beta_builder_scorecard, owner, Dec 2026): the member's own scorecard in Settings. What they
 * sent and what the team made of it, how they took part in the community, their points and level, how far to the next,
 * the reward path they choose for their free months (Emerging, Talent, Creator, or Talent + Creator; changeable), their
 * rewards (months of paid membership, earned, never given), how points are earned, and whether they show on the public
 * Top Builders list.
 */
export function ScorecardSection() {
  const { t } = useT('builder');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = scorecardOn();
  const { data, isLoading } = useQuery({ queryKey: ['builder-me', account.id, version], queryFn: () => getMyScorecard(viewer), enabled: on && Boolean(viewer.member) });
  const hide = useAdminMutation((h: boolean) => setHideFromTop(viewer, h));
  const pick = useAdminMutation((p: RewardPath) => setRewardPath(viewer, p));
  if (!on || !viewer.member) return null;
  const next = data?.nextLevel ? LEVELS.find((l) => l.id === data.nextLevel)! : null;
  const prev = data?.level ? LEVELS.find((l) => l.id === data.level)!.points : 0;
  const pct = next && data ? Math.round(((data.points - prev) / (next.points - prev)) * 100) : 100;
  return (
    <Section anchor="builder" title={t('Card.title')} description={t('Card.description')}>
      {isLoading || !data ? <Skeleton className="h-40" /> : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="font-display text-4xl tabular-nums">{t('Card.points', { count: data.points })}</p>
            <p className="text-sm">{data.level ? t(`levels.${data.level}`) : t('Card.noLevel')}</p>
          </div>
          {next ? (
            <div className="flex flex-col gap-1">
              <div role="progressbar" aria-label={t('Card.progressLabel', { level: t(`levels.${next.id}`) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
                className="h-2 w-full overflow-hidden bg-surface-2">
                <div className="h-full bg-tungsten motion-safe:transition-[width]" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted">{t('Card.toNext', { count: data.toNext, level: t(`levels.${next.id}`) })}</p>
            </div>
          ) : <p className="text-xs text-muted">{t('Card.top')}</p>}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label={t('Card.countsLabel')}>
            {(['reportsSent', 'confirmed', 'fixed', 'ideasPlanned', 'ideasBuilt'] as const).map((k) => (
              <div key={k} className="flex flex-col border border-line p-3">
                <dt className="text-xs text-muted">{t(`Card.counts.${k}`)}</dt>
                <dd className="font-display text-2xl tabular-nums">{data.counts[k]}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t('Card.takingPartHeading')}</h3>
            <p className="text-xs text-muted">{t('Card.takingPartIntro', { count: data.participationPoints })}</p>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label={t('Card.takingPartHeading')}>
              {(Object.keys(PARTICIPATION) as ParticipationReason[]).map((k) => (
                <div key={k} className="flex flex-col border border-line p-3">
                  <dt className="text-xs text-muted">{t(`Card.taking.${k}`)}</dt>
                  <dd className="font-display text-2xl tabular-nums">{data.participation[k]}</dd>
                </div>
              ))}
            </dl>
          </div>
          {data.steps ? <StepsView steps={data.steps} /> : <p className="text-xs text-muted">{t('Card.freeMonths', { count: data.freeMonths, max: data.maxFreeMonths })}</p>}
          <fieldset className="flex flex-col gap-2" disabled={pick.pending}>
            <legend className="text-sm font-medium">{t('Card.pathHeading')}</legend>
            <p className="text-xs text-muted">{data.rewardPath ? t('Card.pathIntro') : t('Card.pathNone')}</p>
            <div className="flex flex-wrap gap-2">
              {REWARD_PATHS.map((p) => (
                <label key={p} className="flex min-h-11 cursor-pointer items-center gap-2 border border-line px-3 py-2 text-sm has-[:checked]:border-tungsten has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
                  <input type="radio" name="builder-reward-path" value={p} checked={data.rewardPath === p} onChange={() => pick.run(p)} />
                  {pathName(p)}
                </label>
              ))}
            </div>
            <Errors errors={pick.errors} />
          </fieldset>
          {data.rewards.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{t('Card.rewardsHeading')}</h3>
              <ul className="flex flex-col gap-1 text-sm">{data.rewards.map((r) => <li key={r.id}>{rewardLine(t, r)}</li>)}</ul>
            </div>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer text-tungsten">{t('Card.howHeading')}</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1 ps-5 text-muted">
              {(Object.keys(POINTS) as (keyof typeof POINTS)[]).map((k) => <li key={k}>{t(`how.${k}`, { count: POINTS[k], cap: UPVOTE_CAP })}</li>)}
              <li>{t('how.zero')}</li>
              <li>{t('how.daily', { count: DAILY_CAP })}</li>
              {(Object.keys(PARTICIPATION) as ParticipationReason[]).map((k) => <li key={k}>{t(`how.${k}`, { count: PARTICIPATION[k].points, cap: PARTICIPATION[k].perDay })}</li>)}
              <li>{t('how.levels', { a: LEVELS[0].points, b: LEVELS[1].points, c: LEVELS[2].points })}</li>
              {data.steps ? (
                <>
                  <li>{t('Steps.howSteps', { steps: data.steps.baseSteps, cap: data.steps.cap })}</li>
                  <li>{t('Steps.howBonus')}</li>
                </>
              ) : (
                <>
                  {LEVELS.map((l) => <li key={l.id}>{t('how.reward', { level: t(`levels.${l.id}`), count: l.months })}</li>)}
                  <li>{t('how.earned', { count: MAX_FREE_MONTHS })}</li>
                </>
              )}
            </ul>
          </details>
          {data.recent.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-tungsten">{t('Card.recentHeading')}</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {data.recent.map((e, i) => (
                  <li key={`${e.createdAt}-${i}`} className={e.reversed ? 'text-muted line-through' : ''}>{t('Card.recentLine', { points: e.points > 0 ? `+${e.points}` : String(e.points), reason: t(`reasons.${e.reason}`) })}</li>
                ))}
              </ul>
            </details>
          )}
          <Row label={t('Card.showOnTop')} hint={t('Card.showOnTopHint')}>
            <Switch checked={!data.hideFromTop} disabled={hide.pending} onChange={(show) => hide.run(!show)} label={t('Card.showOnTop')} />
          </Row>
          <Errors errors={hide.errors} />
        </>
      )}
    </Section>
  );
}

function rewardLine(t: (k: string, o?: Record<string, unknown>) => string, r: BuilderReward): string {
  const level = levelLabel(t, r.level);
  if (r.kind === 'badge') return t('Card.reward.badge', { level });
  if (r.kind === 'perks') return t('Card.reward.perks', { level, perks: r.detail.split(',').filter(Boolean).map((p) => t(`perks.${p}`)).join(', ') });
  return t(`Card.reward.free_${r.status}`, { level, count: r.months ?? 0, path: pathName(r.path) });
}
