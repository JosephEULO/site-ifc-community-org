import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  answerConnectionRequest, connectionsOn, getConnectionStates, removeConnection, sendConnectionRequest,
  type ConnectionState, type ConnectionStates,
} from '@/core/connections';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { WriteResult } from '@/core/profile/schema';
import { t } from '@/core/i18n';

/** The query keys this module reads; all refreshed together after a change, without a page-wide reload. */
export const CONNECTION_KEYS = [['connection-states'], ['connections'], ['connections-pending'], ['notifications'], ['notifications-count']] as const;

/** Where you stand with every member you have a request or connection with; one query shared by every button on a page. */
export function useConnectionStates(): { on: boolean; me: string | undefined; states: ConnectionStates } {
  const { viewer, account } = useViewer();
  // Read so switching the module in Admin re-renders the buttons.
  useSession((s) => s.storeVersion);
  const on = connectionsOn();
  const me = viewer.member?.id;
  const { data = {} } = useQuery({ queryKey: ['connection-states', account.id], queryFn: () => getConnectionStates(viewer), enabled: on && Boolean(me) });
  return { on, me, states: data };
}

type Action = { kind: 'send'; memberId: string } | { kind: 'answer'; requestId: string; accept: boolean } | { kind: 'remove'; memberId: string };

/** Send, answer, withdraw or remove; refreshes only this module's data, so the page never flashes. */
export function useConnectionAction() {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (a: Action): Promise<WriteResult<ConnectionState | boolean>> => (
      a.kind === 'send' ? sendConnectionRequest(viewer, a.memberId)
        : a.kind === 'answer' ? answerConnectionRequest(viewer, a.requestId, a.accept)
          : removeConnection(viewer, a.memberId)
    ),
    onSuccess: async (r) => {
      setError(r.ok ? null : r.errors[0] ?? t('connections:failed'));
      await Promise.all(CONNECTION_KEYS.map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
    onError: () => setError(t('connections:failed')),
  });
  return { run: mutation.mutate, pending: mutation.isPending, error };
}
