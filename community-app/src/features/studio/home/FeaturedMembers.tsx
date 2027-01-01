import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getMembers, getSpaces } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { roleLabelFor } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag, Avatar } from '@/design-system';
import { RoomAvatar } from '@/features/spaces/RoomAvatar';
import { SectionTitle, StudioCard } from '../kit';
import { useHomeModules } from './useHomeModules';
import { useT } from '@/core/i18n';

/** The member list the Home page reads (Featured Members and Members Online share it). */
export function useHomeMembers() {
  const { viewer, account } = useViewer();
  const modules = useHomeModules();
  const version = useSession((s) => s.storeVersion);
  return useQuery({
    queryKey: ['members', 'home', version, account.id],
    queryFn: () => getMembers({}, viewer),
    enabled: modules.has('members'),
    // Real people only: no AI guide accounts and no deleted members.
    select: (list: Member[]) => list.filter((m) => (!m.isAi || m.isDemo) && !m.deletedAt),
  });
}

/** Small people cards say "Prod." for a leading "Production", so the role stays on one line (owner, Dec 23, 2026). The full
 *  role is still the hover text and what a screen reader says. */
export function ShortRole({ children }: { children: string }) {
  const short = children.replace(/^Production (?=\S)/, 'Prod. ');
  return short === children ? <>{children}</> : <span title={children}><span aria-hidden>{short}</span><span className="sr-only">{children}</span></span>;
}

/** The title shown under a member's name: their primary role. */
export function primaryRole(m: Pick<Member, 'roles'>): string | undefined {
  const first = [...m.roles].sort((a, b) => a.rank - b.rank)[0];
  return first ? roleLabelFor(first) : undefined;
}

/**
 * "Featured Members": three real members (not you), with their own pictures and primary roles. There is no
 * "featured" flag in the data yet, so it picks members open to collaborating first, then the newest to join.
 */
export function FeaturedMembers() {
  const { viewer } = useViewer();
  const modules = useHomeModules();
  const { data } = useHomeMembers();
  const { t } = useT('studio');
  if (!modules.has('members')) return null;
  const picks = (data ?? [])
    .filter((m) => m.id !== viewer.member?.id && m.roles.length > 0)
    .sort((a, b) => Number(b.openToCollaborate) - Number(a.openToCollaborate) || (b.joinedYear ?? 0) - (a.joinedYear ?? 0))
    .slice(0, 3);
  if (data && picks.length === 0) return null;
  const more = modules.has('discover') ? '/discover' : '/members';
  return (
    <StudioCard aria-labelledby="home-featured-members" className="p-4">
      <SectionTitle id="home-featured-members" to={more} linkLabel={t('Members.discoverMore')} className="mb-3">{t('Members.featured')}</SectionTitle>
      {!data ? (
        <div className="h-28 animate-pulse rounded-lg bg-surface-2" />
      ) : (
        <ul className="grid grid-cols-3 gap-3">
          {picks.map((m) => (
            <li key={m.id} className="min-w-0 text-center">
              <Link to={`/members/${m.handle}`} className="group flex flex-col items-center gap-1.5">
                <Avatar member={m} size="lg" shape="square" />
                <span className="w-full break-words text-sm font-medium group-hover:text-tungsten">{m.displayName}{showsAiTag(m) && <AiBadge />}</span>
              </Link>
              {primaryRole(m) && <span className="block break-words text-xs text-muted"><ShortRole>{primaryRole(m)!}</ShortRole></span>}
            </li>
          ))}
        </ul>
      )}
    </StudioCard>
  );
}

/** "Your Spaces" from the classic Home page, kept for members so their Spaces stay one click away. */
export function YourSpaces() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { t } = useT('studio');
  const { data } = useQuery({ queryKey: ['spaces', account.id, version], queryFn: () => getSpaces(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return null;
  const mine = (data ?? []).filter((s) => viewer.spaceIds.includes(s.id));
  return (
    <StudioCard aria-labelledby="home-your-spaces" className="p-4">
      <SectionTitle id="home-your-spaces" to="/spaces" linkLabel={t('Members.browse')} className="mb-2">{t('Members.yourSpaces')}</SectionTitle>
      {mine.length === 0 ? (
        <p className="text-sm text-muted">{t('Members.noSpaces')}</p>
      ) : (
        <ul className="flex flex-col">
          {mine.map((s) => (
            <li key={s.id}>
              <Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className="flex items-center gap-3 py-1.5 text-sm hover:text-tungsten">
                <RoomAvatar space={s} className="size-8" />
                <span className="truncate">{s.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StudioCard>
  );
}
