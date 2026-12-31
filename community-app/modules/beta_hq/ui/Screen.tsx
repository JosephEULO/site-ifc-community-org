/**
 * Pilot HQ › My scorecard (beta_hq): a member's Pilot points, their step toward free months of Collective+, the months
 * those steps are worth (the team approves each one), the multiplier in effect now and their To test progress. Reads
 * only. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, fmtNumber, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { hqApi, type HqApi, type PilotMe, type Progress } from '../client/api';

const NS = moduleNamespace('beta_hq');
const tap = 'min-h-11';
/** A day (YYYY-MM-DD) shown in the member's language, without slipping a day in their time zone. */
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

/** The tabs at the top of Pilot HQ (the same row as on To test). */
function HqTabs({ current }: { current: 'to-test' | 'scorecard' | 'leaderboard' }) {
  const { t } = useT(NS);
  const tabs = [
    ...(isSwitchOn('beta_to_test') ? [{ id: 'to-test', to: '/beta-hq/to-test', label: t('hq.toTest') }] : []),
    { id: 'scorecard', to: '/beta-hq/scorecard', label: t('hq.scorecard') },
    ...(isSwitchOn('beta_leaderboard') ? [{ id: 'leaderboard', to: '/beta-hq/leaderboard', label: t('hq.leaderboard') }] : []),
  ];
  return (
    <nav aria-label={t('hq.tabs')} className="mb-6 flex flex-wrap gap-2 border-b border-line">
      {tabs.map((tab) => (
        <Link key={tab.id} to={tab.to} aria-current={tab.id === current ? 'page' : undefined}
          className={`${tap} -mb-px inline-flex items-center border-b-2 px-4 text-sm ${tab.id === current ? 'border-tungsten text-tungsten' : 'border-transparent text-muted hover:text-text'}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export default function Screen({ api = hqApi }: { api?: HqApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [me, setMe] = useState<PilotMe | null | undefined>(undefined);
  const [progress, setProgress] = useState<Progress | null>(null);
  const load = useCallback(async () => {
    const [m, p] = await Promise.all([api.me(), isSwitchOn('beta_to_test') ? api.progress() : Promise.resolve(null)]);
    setMe(m);
    setProgress(p);
  }, [api]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('hq.eyebrow')} title={t('hq.title')}>{t('hq.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  return (
    <>
      {header}
      <HqTabs current="scorecard" />
      {me === undefined && <Skeleton className="h-64" />}
      {me === null && <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setMe(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>}
      {me && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="space-y-4">
            <PointsCard me={me} />
            <StepsCard me={me} />
          </div>
          <div className="space-y-4">
            {me.points_on && <BoostCard me={me} />}
            <PhaseCard me={me} progress={progress} />
            {isSwitchOn('beta_page') && <Link to="/beta" className={`${tap} inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('how')}<Icon name="arrow" className="size-4" /></Link>}
          </div>
        </div>
      )}
    </>
  );
}

function PointsCard({ me }: { me: PilotMe }) {
  const { t } = useT(NS);
  const s = me.standing;
  return (
    <Card as="section" aria-labelledby="pilot-points" className="p-5">
      <p className="label-caps text-xs text-tungsten">{t(`stage.${me.stage}`, { cap: s.cap })}</p>
      <h2 id="pilot-points" className="mt-2 text-sm text-muted">{t('points.label')}</h2>
      {me.points_on
        ? <p className="font-display text-5xl leading-none" data-testid="pilot-points">{fmtNumber(me.points ?? 0)}</p>
        : <p className="mt-1">{me.next_phase ? t('points.notYet', { date: day(me.next_phase.starts_on) }) : t('points.notYetSoon')}</p>}
      {me.points_on && (
        <>
          <p className="mt-3 text-sm">{s.step > 0 ? t('steps.onStep', { step: s.step, total: s.base_steps }) : t('steps.none')}</p>
          {s.next_step !== null && s.next_points !== null && (
            <>
              <div className="mt-2 h-2 w-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={s.next_points} aria-valuenow={me.points ?? 0}
                aria-label={t(s.next_kind === 'bonus' ? 'steps.toNextBonus' : 'steps.toNext', { count: s.to_next, step: s.next_step })}>
                <div className="h-2 bg-tungsten" style={{ width: `${Math.min(100, Math.round(((me.points ?? 0) / s.next_points) * 100))}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted">{t(s.next_kind === 'bonus' ? 'steps.toNextBonus' : 'steps.toNext', { count: s.to_next, step: s.next_step })}</p>
            </>
          )}
          {s.next_step === null && <p className="mt-1 text-sm text-tungsten">{t('steps.all')}</p>}
        </>
      )}
    </Card>
  );
}

function StepsCard({ me }: { me: PilotMe }) {
  const { t } = useT(NS);
  const s = me.standing;
  return (
    <Card as="section" aria-labelledby="pilot-steps" className="p-5">
      <h2 id="pilot-steps" className="font-display text-xl">{t('steps.heading')}</h2>
      <p className="mt-1 text-sm">{me.points_on && s.months > 0 ? t('steps.months', { count: s.months }) : t('steps.monthsNone')}</p>
      <p className="mt-1 text-xs text-muted">{t('steps.approve')}</p>
      <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {s.steps.map((step) => {
          const words = t(step.kind === 'bonus' ? 'steps.bonus' : 'steps.step', { step: step.step, points: fmtNumber(step.points) });
          const reached = me.points_on && step.reached;
          return (
            <li key={step.step} className={`flex min-h-11 items-center gap-2 border px-2 py-1 text-xs ${reached ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted'} ${step.kind === 'bonus' ? 'border-dashed' : ''}`}>
              {reached ? <Icon name="check" className="size-4 shrink-0" /> : <span aria-hidden className="size-4 shrink-0" />}
              <span>{words}{reached && <span className="sr-only">, {t('steps.reached')}</span>}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function BoostCard({ me }: { me: PilotMe }) {
  const { t } = useT(NS);
  const b = me.boost_now;
  const lines: string[] = [];
  if (b?.bug_bash) lines.push(t('boost.bug_bash'));
  if (b?.phase?.id === 'release_candidate') lines.push(t('boost.release_candidate'));
  else if (b?.phase?.device) lines.push(t(`boost.phase_${b.phase.device}`));
  if (b?.streak) lines.push(t('boost.streak'));
  return (
    <Card as="section" aria-labelledby="pilot-boost" className="p-5">
      <h2 id="pilot-boost" className="font-display text-xl">{t('boost.heading')}</h2>
      {lines.length ? <ul className="mt-2 space-y-1 text-sm">{lines.map((l) => <li key={l} className="flex gap-2"><Icon name="spark" className="mt-0.5 size-4 shrink-0 text-tungsten" />{l}</li>)}</ul> : <p className="mt-2 text-sm">{t('boost.none')}</p>}
      <p className="mt-2 text-xs text-muted">{t('boost.highest')}</p>
    </Card>
  );
}

function PhaseCard({ me, progress }: { me: PilotMe; progress: Progress | null }) {
  const { t } = useT(NS);
  const p = me.phase;
  const device = p?.device ?? 'desktop';
  return (
    <Card as="section" aria-labelledby="pilot-phase" className="p-5">
      <h2 id="pilot-phase" className="font-display text-xl">{t('phase.heading')}</h2>
      {p && <p className="mt-2 text-sm">{t('phase.dates', { name: t(`phase.${p.id}`), from: day(p.starts_on), to: day(p.ends_on) })}</p>}
      {me.next_phase && <p className="mt-1 text-sm text-muted">{t('phase.next', { name: t(`phase.${me.next_phase.id}`), date: day(me.next_phase.starts_on) })}</p>}
      {progress && progress.total > 0 && (
        <p className="mt-2 text-sm">{t('phase.done', { done: progress.done[progress.phase?.device ?? device], total: progress.total, device: t(`phase.${progress.phase?.device ?? device}A`) })}</p>
      )}
      {isSwitchOn('beta_to_test') && <ButtonLink to="/beta-hq/to-test" variant="secondary" className={`${tap} mt-3`}>{t('phase.open')}</ButtonLink>}
    </Card>
  );
}
