import clsx from 'clsx';
import type { OnboardingProgress, OnboardingStep } from '@/core/auth/account';
import { useT } from '@/core/i18n';
import { stepText } from './steps';

/** "2 of 5 done" as a bar, for the setup page and the home page card. */
export function SetupBar({ progress, className }: { progress: OnboardingProgress; className?: string }) {
  const { t } = useT('onboarding');
  const done = progress.done.length;
  const total = progress.steps.length;
  return (
    <div className={className}>
      <div role="progressbar" aria-label={t('SetupBar.label')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={t('SetupBar.valueText', { done, total })} className="h-1 w-full bg-line">
        <div className="h-full bg-tungsten transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">{t('SetupBar.done', { done, total })}</p>
    </div>
  );
}

/** The five steps in order, each marked done, skipped, current or still to do. */
export function SetupSteps({ progress, current, onPick }: { progress: OnboardingProgress; current: OnboardingStep | null; onPick: (step: OnboardingStep) => void }) {
  const { t } = useT('onboarding');
  return (
    <nav aria-label={t('SetupSteps.label')}>
      <ol className="grid grid-cols-5 gap-2">
        {progress.steps.map((step) => {
          const done = progress.done.includes(step);
          const skipped = progress.skipped.includes(step);
          const here = step === current;
          const state = done ? t('SetupSteps.state.done') : skipped ? t('SetupSteps.state.skipped') : here ? t('SetupSteps.state.current') : t('SetupSteps.state.todo');
          return (
            <li key={step}>
              <button
                type="button"
                onClick={() => onPick(step)}
                aria-current={here ? 'step' : undefined}
                className="group block w-full min-w-0 text-start"
              >
                <span className={clsx('block h-0.5', done ? 'bg-tungsten' : here ? 'bg-text' : 'bg-line')} />
                <span className={clsx('mt-2 block break-words text-[10px] font-semibold uppercase tracking-[0.14em] group-hover:text-tungsten', here ? 'text-tungsten' : 'text-muted')}>
                  {stepText(step).label}
                </span>
                <span aria-hidden className={clsx('block min-h-4 text-[10px]', done ? 'text-success' : 'text-muted')}>{done ? t('SetupSteps.done') : skipped ? t('SetupSteps.skipped') : ''}</span>
                <span className="sr-only">{`: ${state}`}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
