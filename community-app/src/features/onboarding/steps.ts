import { ONBOARDING_STEPS, type OnboardingProgress, type OnboardingStep } from '@/core/auth/account';

/** Words for each guided-setup step (plan, section 2c). */
export const STEP_TEXT: Record<OnboardingStep, { label: string; title: string; intro: string }> = {
  photo: { label: 'Photo', title: 'Add a profile photo', intro: 'A clear photo helps collaborators recognise you. It shows round, next to your name.' },
  cover: { label: 'Cover', title: 'Add a cover image', intro: 'The wide image across the top of your profile. A still from your work is perfect.' },
  basics: { label: 'Name and place', title: 'Your name and where you are', intro: 'How you appear to the community, and roughly where you work.' },
  roles: { label: 'Roles', title: 'What do you do?', intro: 'Pick a primary role, then up to two more from any category. You can change these any time.' },
  bio: { label: 'Bio', title: 'A short bio', intro: 'A line or two about what you make, and what you want to make next.' },
};

/** Where "Continue setup" goes: the next untouched step, or the first one skipped earlier. */
export function resumeStep(progress: OnboardingProgress): OnboardingStep | null {
  return progress.next ?? progress.left[0] ?? null;
}

export function previousStep(step: OnboardingStep): OnboardingStep | null {
  const i = ONBOARDING_STEPS.indexOf(step);
  return i > 0 ? ONBOARDING_STEPS[i - 1]! : null;
}
