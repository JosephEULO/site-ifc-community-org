import { useMemo } from 'react';
import { useSession, currentAccount } from './session';
import { buildViewer } from '../api/mockApi';

export function useViewer() {
  const accountId = useSession((s) => s.accountId);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  // Bumped when the demo store changes so the viewer picks up profile edits.
  const version = useSession((s) => s.storeVersion);
  const account = currentAccount(accountId, joinedMemberId);
  const viewer = useMemo(() => buildViewer(account.memberId), [account.memberId, version]);
  return { viewer, account };
}
