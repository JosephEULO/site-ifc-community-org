import type { RewardSteps } from '@/core/builder';
import { useT } from '@/core/i18n';

/**
 * The rewards engine's steps on the member's scorecard (switch beta_rewards): their track, the step they have reached,
 * the next one and how far it is, the months earned against the cap, and the every-phase month. Each step is one free
 * month of the Collective+ option they chose, waiting for the team's approval; approved months start right away.
 */
export function StepsView({ steps }: { steps: RewardSteps }) {
  const { t } = useT('builder');
  const bonusCount = steps.steps.filter((s) => s.kind === 'bonus').length;
  const current = steps.step === 0
    ? t('Steps.none')
    : steps.stepKind === 'bonus'
      ? t('Steps.atBonus', { n: steps.step - steps.baseSteps, total: bonusCount })
      : t('Steps.atStep', { n: steps.step, total: steps.baseSteps });
  const prevPoints = steps.steps.filter((s) => s.reached).at(-1)?.points ?? 0;
  const pct = steps.nextPoints ? Math.max(0, Math.min(100, Math.round(((steps.nextPoints - steps.toNext - prevPoints) / (steps.nextPoints - prevPoints)) * 100))) : 100;
  const nextName = steps.nextStep === null ? '' : steps.nextKind === 'bonus' ? t('Steps.bonusName', { n: steps.nextStep - steps.baseSteps }) : t('Steps.stepName', { n: steps.nextStep });
  return (
    <section aria-labelledby="builder-steps" className="flex flex-col gap-3 border border-line p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="builder-steps" className="text-sm font-medium">{t('Steps.heading')}</h3>
        <p className="text-xs text-muted">{t(`Steps.track.${steps.track}`, { steps: steps.baseSteps, cap: steps.cap })}</p>
      </div>
      <p className="font-display text-2xl">{current}</p>
      {steps.nextStep !== null ? (
        <div className="flex flex-col gap-1">
          <div role="progressbar" aria-label={t('Steps.progressLabel', { step: nextName })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
            className="h-2 w-full overflow-hidden bg-surface-2">
            <div className="h-full bg-tungsten motion-safe:transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted">{t('Steps.toNext', { count: steps.toNext, step: nextName, points: steps.nextPoints })}</p>
        </div>
      ) : <p className="text-xs text-muted">{t('Steps.allReached')}</p>}
      <ol className="flex flex-wrap gap-1" aria-label={t('Steps.listLabel')}>
        {steps.steps.map((s) => {
          const name = s.kind === 'bonus' ? t('Steps.bonusName', { n: s.step - steps.baseSteps }) : t('Steps.stepName', { n: s.step });
          return (
            <li key={s.step} title={t('Steps.stepAt', { step: name, points: s.points })}
              className={`flex h-8 min-w-8 items-center justify-center border px-1 text-xs tabular-nums ${s.reached ? 'border-tungsten bg-tungsten text-ink' : 'border-line text-muted'} ${s.kind === 'bonus' ? 'border-dashed' : ''}`}>
              <span aria-hidden="true">{s.kind === 'bonus' ? `+${s.step - steps.baseSteps}` : s.step}</span>
              <span className="sr-only">{t(s.reached ? 'Steps.reachedSr' : 'Steps.notReachedSr', { step: name, points: s.points })}</span>
            </li>
          );
        })}
      </ol>
      <p className="text-sm">{t('Steps.months', { count: steps.months, cap: steps.cap })}</p>
      <p className="text-xs text-muted">{steps.everyPhase ? t('Steps.everyPhaseDone') : t('Steps.everyPhaseHint')}</p>
      <p className="text-xs text-muted">{t('Steps.howApproved')}</p>
    </section>
  );
}
