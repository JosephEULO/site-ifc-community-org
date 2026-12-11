import { useQuery, useQueryClient } from '@tanstack/react-query';
import { reportCardAccess } from '@/core/reportCard';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

/** What this viewer may do on the report card, and a way to refresh every report card query after a change. */
export function useReportCard() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['report-card', 'access', account.id, version], queryFn: () => reportCardAccess(viewer) });
  return { viewer, key: [account.id, version] as const, access: access.data, loading: access.isLoading, refresh: () => qc.invalidateQueries({ queryKey: ['report-card'] }) };
}
