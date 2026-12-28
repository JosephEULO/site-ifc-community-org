import { useMemo } from 'react';
import { IS_LIVE } from '../api/backend';
import { useSession, currentAccount } from './session';
import { liveAccount, useLiveSession } from './liveSession';
import { buildRealViewer } from '../api/mockApi';
import { asViewedBy, useViewAsStore } from '../viewAs';

/** Who is signed in, as they really are (role and all), ignoring View as. Only View as itself (menu, banner) needs this. */
export function useRealViewer() {
  const accountId = useSession((s) => s.accountId);
  const joinedMemberId = useSession((s) => s.joinedMemberId);
  // Bumped when the demo store changes so the viewer picks up profile edits.
  const version = useSession((s) => s.storeVersion);
  const live = useLiveSession((s) => s.viewer);
  const account = currentAccount(accountId, joinedMemberId);
  const demo = useMemo(() => buildRealViewer(account.memberId), [account.memberId, version]);
  // On a live backend (Supabase or Cloudflare), who you are comes from sign-in, not the demo switcher.
  if (IS_LIVE) return { viewer: live, account: liveAccount(live) };
  return { viewer: demo, account };
}

/**
 * Who is signed in, as the site treats them. While a Super Admin views the site as a member level (core/viewAs), that's
 * a plain member: no team role, so every screen leaves out admin and moderator links, buttons and menus.
 */
export function useViewer() {
  const real = useRealViewer();
  const tier = useViewAsStore((s) => s.tier);
  const viewAsMember = useViewAsStore((s) => s.memberId);
  const viewer = useMemo(() => asViewedBy(real.viewer), [real.viewer, tier, viewAsMember]);
  if (viewer === real.viewer) return real;
  // Viewing as a Visitor: signed out everywhere the site looks (the account too); the real session stays.
  return { viewer, account: viewer.member ? real.account : liveAccount(viewer) };
}
