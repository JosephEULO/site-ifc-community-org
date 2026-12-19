/**
 * Where a signed-in member stands with the required welcome gates (WELCOME-001, Dec 19, 2026): the Kindness Code
 * (code_of_conduct) and Required profile (profile_required). One reading shared by the gate's helpers: the guided tour
 * starts and shows only once both are done, and the extras on top of the page (place banner, "Live now", language card)
 * stay out of the way until then. With both switches off (a missing switch row reads as off) `inGates` is always false
 * and nothing is asked of the server.
 *
 * The Kindness Code status uses the same query as WelcomeGate, so it is fetched once and shared.
 */
import { useQuery } from '@tanstack/react-query';
import { modulesReady } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { conductOn, getConductStatus } from '@/core/conduct';
import { missingProfileSteps } from '@/core/profileRequired';
import { conductStatusKey } from './WelcomeGate';

export function useWelcomeGates(): { inGates: boolean; conductPending: boolean; profileMissing: boolean } {
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // follow the switches
  const memberId = viewer.member?.id ?? null;
  const asks = Boolean(memberId) && modulesReady() && conductOn();
  const { data, isPending } = useQuery({ queryKey: conductStatusKey(memberId), queryFn: () => getConductStatus(viewer), enabled: asks });
  // Still loading counts as "not agreed yet": nothing extra appears before the answer.
  const conductPending = asks && (isPending || Boolean(data && data.on && !data.agreed));
  const profileMissing = Boolean(memberId) && modulesReady() && missingProfileSteps(viewer.member).length > 0;
  return { inGates: conductPending || profileMissing, conductPending, profileMissing };
}
