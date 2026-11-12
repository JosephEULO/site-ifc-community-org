import { useMemo } from 'react';
import { BACKEND } from '../api/backend';
import { useSession, currentAccount } from './session';
import { liveAccount, useLiveSession } from './liveSession';
import { buildViewer } from '../api/mockApi';

export function useViewer() {
  const accountId = useSession((s) => s.accountId);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  // Bumped when the demo store changes so the viewer picks up profile edits.
  const version = useSession((s) => s.storeVersion);
  const live = useLiveSession((s) => s.viewer);
  const account = currentAccount(accountId, joinedMemberId);
  const demo = useMemo(() => buildViewer(account.memberId), [account.memberId, version]);
  // On the live backend, who you are comes from Supabase Auth, not the demo switcher.
  if (BACKEND === 'supabase') return { viewer: live, account: liveAccount(live) };
  return { viewer: demo, account };
}
