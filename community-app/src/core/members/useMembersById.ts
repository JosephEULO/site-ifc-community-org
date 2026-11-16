/**
 * Members by id, for screens that hold only ids: a Space's moderators, a project's owner, discussion and search
 * authors, who's online (code check M4). getMemberById() reads the preview's demo store, so on the live site these
 * came back empty. The preview still answers at once from its store; the live site asks the database for the cards.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { BACKEND, getMemberById, getMembersByIds } from '@/core/api';
import { useSession } from '@/core/auth/session';
import type { Member } from '@/core/types';

export function useMembersById(ids: readonly (string | null | undefined)[]): Map<string, Member> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))].sort();
  const key = wanted.join(',');
  const live = BACKEND === 'supabase';
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({
    queryKey: ['members-by-id', key],
    queryFn: () => getMembersByIds(wanted),
    enabled: live && wanted.length > 0,
    staleTime: 60_000,
  });
  return useMemo(() => {
    const members = live ? data ?? [] : wanted.map((id) => getMemberById(id)).filter((m): m is Member => Boolean(m));
    return new Map(members.map((m) => [m.id, m]));
  }, [live, data, key, version]); // `key` stands for `wanted`; `version` re-reads the preview's store
}

/** In the order given, skipping anyone not found. */
export function pickMembers(map: Map<string, Member>, ids: readonly (string | null | undefined)[]): Member[] {
  return ids.map((id) => (id ? map.get(id) : undefined)).filter((m): m is Member => Boolean(m));
}
