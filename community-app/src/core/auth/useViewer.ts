import { useMemo } from 'react';
import { IS_LIVE } from '../api/backend';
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
  // On a live backend (Supabase or Cloudflare), who you are comes from sign-in, not the demo switcher.
  if (IS_LIVE) return { viewer: live, account: liveAccount(live) };
  return { viewer: demo, account };
}
