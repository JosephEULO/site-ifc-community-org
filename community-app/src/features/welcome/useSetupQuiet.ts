/**
 * Quiet while setting up (WELCOME-001, Dec 19, 2026): the extras on top of the page (the "Where are you based?" banner,
 * the "Live now" strip, the language card) stay hidden while a member is in a required welcome gate (Kindness Code,
 * required profile) or the guided tour is on screen. With code_of_conduct, profile_required and guided_tour off this is
 * always false, so nothing changes.
 */
import { useTourShowing } from '@/features/tour/TourHost';
import { useWelcomeGates } from './useWelcomeGates';

export function useSetupQuiet(): boolean {
  const { inGates } = useWelcomeGates();
  const touring = useTourShowing();
  return inGates || touring;
}
