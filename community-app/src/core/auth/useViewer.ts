import { useMemo } from 'react';
import { useSession, currentAccount } from './session';
import { buildViewer } from '../api/mockApi';

export function useViewer() {
  const accountId = useSession((s) => s.accountId);
  const account = currentAccount(accountId);
  const viewer = useMemo(() => buildViewer(account.memberId), [account.memberId]);
  return { viewer, account };
}
