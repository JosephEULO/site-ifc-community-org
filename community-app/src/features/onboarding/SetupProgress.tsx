import clsx from 'clsx';
import type { OnboardingProgress, OnboardingStep } from '@/core/auth/account';
import { STEP_TEXT } from './steps';

/** "2 of 5 done" as a bar, for the setup page and the home page card. */
export function SetupBar({ progress, className }: { progress: OnboardingProgress; className?: string }) {
  const done = progress.done.length;
  const total = progress.steps.length;
  return (
    <div className={className}>
      <div role="progressbar" aria-label="Profile setup" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} steps done`} className="h-1 w-full bg-line">
        <div className="h-full bg-tungsten transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">{done} of {total} done</p>
    </div>
  );
}

/** The five steps in order, each marked done, skipped, current or still to do. */
export function SetupSteps({ progress, current, onPick }: { progress: OnboardingProgress; current: OnboardingStep | null; onPick: (step: OnboardingStep) => void }) {
  return (
    <nav aria-label="Setup steps">
      <ol className="grid grid-cols-5 gap-2">
        {progress.steps.map((step) => {
          const done = progress.done.includes(step);
          const skipped = progress.skipped.includes(step);
          const here = step === current;
          const state = done ? 'done' : skipped ? 'skipped' : here ? 'current step' : 'to do';
          return (
            <li key={step}>
              <button
                type="button"
                onClick={() => onPick(step)}
                aria-current={here ? 'step' : undefined}
                className="group block w-full text-left"
              >
                <span className={clsx('block h-0.5', done ? 'bg-tungsten' : here ? 'bg-text' : 'bg-line')} />
                <span className={clsx('mt-2 block text-[10px] font-semibold uppercase tracking-[0.14em] group-hover:text-tungsten', here ? 'text-tungsten' : 'text-muted')}>
                  {STEP_TEXT[step].label}
                </span>
                <span aria-hidden className={clsx('block min-h-4 text-[10px]', done ? 'text-success' : 'text-muted')}>{done ? 'Done' : skipped ? 'Skipped' : ''}</span>
                <span className="sr-only">{`: ${state}`}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
