import { useQuery } from '@tanstack/react-query';
import { isAmbassador } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { Pill } from '@/design-system';

/** The Ambassador badge on a profile (plan 2l, item 8). */
export function AmbassadorBadge({ memberId }: { memberId: string }) {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['is-ambassador', memberId, version], queryFn: () => isAmbassador(memberId) });
  return data ? <Pill tone="tungsten">Ambassador</Pill> : null;
}
