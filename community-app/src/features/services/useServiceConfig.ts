import { useQuery } from '@tanstack/react-query';
import { loadServiceConfig, SERVICES_OFF, type ServiceConfig } from '@/core/services';
import { useSession } from '@/core/auth/session';

/** Which free services are on (Turnstile, PostHog, Realtime), re-read after the Super Admin changes a switch or key. */
export function useServiceConfig(): ServiceConfig {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['service-config', version], queryFn: loadServiceConfig, staleTime: 5 * 60_000 });
  return data ?? SERVICES_OFF;
}
