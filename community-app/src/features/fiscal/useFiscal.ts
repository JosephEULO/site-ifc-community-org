import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fiscalAccess } from '@/core/fiscal';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

/** What this viewer may do in Fiscal Sponsorship, and a way to refresh every fiscal query after a change. */
export function useFiscal() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['fiscal', 'access', account.id, version], queryFn: () => fiscalAccess(viewer) });
  return { viewer, key: [account.id, version] as const, access: access.data, loading: access.isLoading, refresh: () => qc.invalidateQueries({ queryKey: ['fiscal'] }) };
}
