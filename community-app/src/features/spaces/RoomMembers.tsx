/**
 * A Room's Members tab as the Members page's own cards (Joey, 2026-11-29: "List Members in rooms as Cards, like in
 * Members Section"): big photo, Online sign, Save, name with the short role and city, skills, Connect. The Room's list
 * already carries what the cards show (location, skills, availability, as its owner allows), so no second fetch.
 * A role on a card opens this Room's own list filtered to that role, as the rows before did.
 * The cards carry Save and Connect from the Members page, so while its switch is off the tab keeps the short rows.
 */
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getSavedMembers, getSpotlight } from '@/core/directory';
import { Trans, useT } from '@/core/i18n';
import type { Member, Space } from '@/core/types';
import { AiBadge, showsAiTag, Avatar, EmptyState, RoleLine } from '@/design-system';
import { MemberCard, MemberCardSkeletons } from '../studio/members/MembersParts';

type Props = {
  space: Pick<Space, 'slug'>;
  /** undefined while loading, null when the list is private to the Room's members. */
  members: Member[] | null | undefined;
  roleFilter: { id: string; label: string } | null;
};

export function RoomMembers({ space, members, roleFilter }: Props) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [, setParams] = useSearchParams();
  const cardsOn = isModuleOn('members');
  const signedIn = Boolean(viewer.member);
  // The same lists (and cache keys) the Members page reads, so Save and the staff Spotlight menu match it.
  const { data: saved = [] } = useQuery({ queryKey: ['saved-members', account.id, version], queryFn: () => getSavedMembers(viewer), enabled: cardsOn && signedIn });
  const { data: spotlight = [] } = useQuery({ queryKey: ['member-spotlight', account.id, version], queryFn: () => getSpotlight(viewer), enabled: cardsOn && signedIn });

  if (members === undefined) return cardsOn ? <MemberCardSkeletons layout="grid" count={4} /> : null;
  if (members === null) return <EmptyState title={t('SpacePage.listPrivateTitle')}>{t('SpacePage.listPrivateBody')}</EmptyState>;

  const shown = members.filter((m) => !roleFilter || m.roles.some((r) => r.roleId === roleFilter.id));
  const savedSet = new Set(saved);
  const spotSet = new Set(spotlight.map((p) => p.memberId));
  const roleTo = (roleId: string) => `/spaces/${space.slug}?tab=members&role=${encodeURIComponent(roleId)}`;
  const wide = cardsOn ? 'sm:col-span-2 lg:col-span-3 2xl:col-span-4' : 'sm:col-span-2 xl:col-span-3';

  return (
    <ul className={cardsOn ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4' : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'} data-testid="room-member-cards">
      {roleFilter && (
        <li className={`flex flex-wrap items-center gap-3 text-sm ${wide}`}>
          <span><Trans t={t} i18nKey="SpacePage.roleFilter" values={{ role: roleFilter.label, count: shown.length }} components={{ b: <strong className="text-text" /> }} /></span>
          <button type="button" onClick={() => setParams((p) => { p.delete('role'); return p; }, { replace: true })} className="label-caps text-tungsten hover:underline">{t('SpacePage.showEveryone')}</button>
        </li>
      )}
      {shown.map((m) => cardsOn ? (
        <MemberCard key={m.id} member={m} saved={savedSet.has(m.id)} inSpotlight={spotSet.has(m.id)} layout="grid" roleTo={roleTo} />
      ) : (
        <li key={m.id} className="relative flex items-center gap-3 border border-line bg-surface p-3 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
          <Avatar member={m} size="row" />
          <span className="min-w-0">
            <Link to={`/members/${m.handle}`} className="block break-words font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{m.displayName}{showsAiTag(m) && <AiBadge />}</Link>
            <RoleLine roles={m.roles} size="sm" spaceSlug={space.slug} className="relative z-10 w-fit max-w-full" />
          </span>
        </li>
      ))}
      {shown.length === 0 && <li className={`text-sm text-muted ${wide}`}>{t('SpacePage.noMembers')}</li>}
    </ul>
  );
}
