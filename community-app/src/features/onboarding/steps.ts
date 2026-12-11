import { ONBOARDING_STEPS, type OnboardingProgress, type OnboardingStep } from '@/core/auth/account';
import { t } from '@/core/i18n';

/** Words for each guided-setup step (plan, section 2c), in the language on screen (onboarding:Steps.<step>.*). */
export function stepText(step: OnboardingStep): { label: string; title: string; intro: string } {
  return {
    label: t(`onboarding:Steps.${step}.label`),
    title: t(`onboarding:Steps.${step}.title`),
    intro: t(`onboarding:Steps.${step}.intro`),
  };
}

/** Where "Continue setup" goes: the next untouched step, or the first one skipped earlier. */
export function resumeStep(progress: OnboardingProgress): OnboardingStep | null {
  return progress.next ?? progress.left[0] ?? null;
}

export function previousStep(step: OnboardingStep): OnboardingStep | null {
  const i = ONBOARDING_STEPS.indexOf(step);
  return i > 0 ? ONBOARDING_STEPS[i - 1]! : null;
}
