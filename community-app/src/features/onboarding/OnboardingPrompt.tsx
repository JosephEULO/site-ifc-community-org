import { useQuery } from '@tanstack/react-query';
import { getOnboarding } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, Card } from '@/design-system';
import { SetupBar } from './SetupProgress';
import { STEP_TEXT, resumeStep } from './steps';

/** The home page card: what's left of the guided setup, and a link back to the right step. */
export function OnboardingPrompt() {
  const { viewer, account } = useViewer();
  const { data: progress } = useQuery({ queryKey: ['onboarding', account.id], queryFn: () => getOnboarding(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member || !progress || progress.left.length === 0) return null;
  const resume = resumeStep(progress)!;
  return (
    <Card as="section" className="flex flex-col gap-4 border-tungsten/40 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-2xl">Finish setting up your profile</h2>
        <p className="mt-1 text-sm text-muted">Still to do: {progress.left.map((s) => STEP_TEXT[s].label.toLowerCase()).join(', ')}.</p>
        <SetupBar progress={progress} className="mt-3 max-w-sm" />
      </div>
      <ButtonLink to={`/welcome?step=${resume}`} className="shrink-0">Continue setup<span className="sr-only">: {STEP_TEXT[resume].label}</span></ButtonLink>
    </Card>
  );
}
