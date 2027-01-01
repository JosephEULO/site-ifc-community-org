/**
 * Saved members as a list: photo (opens the profile), name, roles and city, nothing cut off (Joey, 2026-11-16: "Need to
 * have the save members Avatar, Roles, and Location there too. and it needs to show up in the saved panel too").
 * Used on the Members page beside the filters and on Saved items.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getMembers } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getSavedMembers } from '@/core/directory';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag, Avatar } from '@/design-system';
import { MiniIcon } from '../discover/bits';

export function SavedMemberRows({ members, size = 'md' }: { members: Member[]; size?: 'md' | 'row' }) {
  return (
    <ul className="flex flex-col gap-3">
      {members.map((m) => {
        const to = `/members/${m.handle}`;
        const roles = rankedRoleLabels(m.roles).map((r) => r.label).join(' • ');
        return (
          <li key={m.id} className="flex items-start gap-3">
            <Avatar member={m} size={size} to={to} />
            <div className="min-w-0 flex-1">
              <Link to={to} className="block break-words font-medium leading-tight hover:text-tungsten">{m.displayName}{showsAiTag(m) && <AiBadge />}</Link>
              {roles && <p className="break-words text-xs text-text/85">{roles}</p>}
              {m.location && <p className="flex items-center gap-1 break-words text-xs text-text/85"><MiniIcon name="pin" className="size-3.5 shrink-0" />{m.location}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The signed-in member's saved members, in the order they saved them. */
export function useSavedMembers() {
  const { viewer, account } = useViewer();
  const signedIn = Boolean(viewer.member);
  const { data: ids = [], isLoading } = useQuery({ queryKey: ['saved-members', account.id, 'list'], queryFn: () => getSavedMembers(viewer), enabled: signedIn });
  const { data: everyone = [], isLoading: loadingPeople } = useQuery({ queryKey: ['studio-members', 'all', 'saved', account.id], queryFn: () => getMembers({}, viewer), enabled: signedIn && ids.length > 0 });
  const byId = new Map(everyone.map((m) => [m.id, m]));
  const members = ids.map((id) => byId.get(id)).filter((m): m is Member => Boolean(m));
  return { members, isLoading: isLoading || (ids.length > 0 && loadingPeople) };
}
