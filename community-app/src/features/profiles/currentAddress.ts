/**
 * The current address of a member's page (FOUNDER-001). A handle that changed keeps answering for 90 days, so an old link
 * still opens the right profile; this moves the address bar on to the member's current handle, so the link people copy
 * from there is the one that lasts. The rest of the address (?tab=..., #section) comes along.
 */
import { useLocation, useParams } from 'react-router';
import type { Member } from '@/core/types';

/** Where the page belongs, or null when the address already names the member's current handle. */
export function currentAddress(asked: string, member: Pick<Member, 'handle'>, at: { pathname: string; search: string; hash: string }): string | null {
  const from = `/members/${asked}`;
  if (!asked || asked === member.handle) return null;
  const path = decodeURI(at.pathname);
  if (!path.startsWith(from)) return null;
  return `/members/${encodeURIComponent(member.handle)}${path.slice(from.length)}${at.search}${at.hash}`;
}

export function useCurrentAddress(member: Pick<Member, 'handle'> | undefined): string | null {
  const { handle = '' } = useParams();
  const at = useLocation();
  // Moved here once already: stay, so two remembered pages that point at each other can't bounce the member between them.
  if (!member || (at.state as { moved?: boolean } | null)?.moved) return null;
  return currentAddress(handle, member, at);
}
