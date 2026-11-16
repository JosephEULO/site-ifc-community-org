/**
 * The Lounge's other sections, kept from the classic Space page so nothing is lost in Studio: About, Members, Events,
 * Invites and Admin (banner, Space picture and About text). They sit behind the "More" menu next to the tabs.
 */
import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { DEFAULT_BANNER_SHADE, getSpaceEvents, getSpaceMembers, setPageAbout, setPageShowAvatar, setSpaceBannerShade, setSpacePicture, spaceIcon } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getRole } from '@/core/taxonomy';
import type { Space } from '@/core/types';
import { Avatar, EmptyState, RoleLine } from '@/design-system';
import { EditableAbout } from '@/features/admin/EditableAbout';
import { PageAdminPanel } from '@/features/admin/PageAdminPanel';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { SpaceInvitesPanel } from '@/features/spaces/SpaceInvites';
import { visibilityExplainer } from '@/features/spaces/SpacesPage';
import { DateChip, Pill, StudioCard, toneFor, whenLabel } from '../kit';
import { pickMembers, useMembersById } from '@/core/members/useMembersById';

export function LoungeAbout({ space, canAdmin, editing, onEditingChange }: { space: Space; canAdmin: boolean; editing: boolean; onEditingChange: (on: boolean) => void }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const moderators = pickMembers(useMembersById(space.moderatorIds ?? []), space.moderatorIds ?? []);
  return (
    <StudioCard className="grid gap-6 p-6 md:grid-cols-2">
      <EditableAbout
        kind="space" name={space.name} text={space.description} canEdit={canAdmin}
        editing={editing} onEditingChange={onEditingChange}
        onSave={async (text) => refresh(await setPageAbout(viewer, { kind: 'space', id: space.id }, text))}
        heading={<h2 className="font-display text-3xl">About the Lounge</h2>}
      />
      <div className="flex flex-col gap-4 text-sm">
        <div>
          <p className="font-semibold text-tungsten">Who can join</p>
          <p className="mt-1 text-text/85">{visibilityExplainer[space.visibility]}</p>
        </div>
        {moderators.length > 0 && (
          <div>
            <p className="font-semibold text-tungsten">Moderators</p>
            <p className="mt-1 text-text/85">
              {moderators.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link to={`/members/${m.handle}`} className="underline-offset-4 hover:text-tungsten hover:underline">{m.displayName}</Link></span>)}
            </p>
          </div>
        )}
        <div>
          <p className="font-semibold text-tungsten">House rules</p>
          <ul className="mt-1 list-disc pl-5 text-text/85">
            <li>Give feedback that is honest, specific and kind.</li>
            <li>Only share footage, likeness and contact details you have permission to share.</li>
            <li>Credit your collaborators.</li>
          </ul>
        </div>
      </div>
    </StudioCard>
  );
}

export function LoungeMembers({ space }: { space: Space }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params, setParams] = useSearchParams();
  const roleParam = params.get('role');
  const role = roleParam ? getRole(roleParam) : undefined;
  const { data: members, isLoading } = useQuery({ queryKey: ['space-members', space.id, account.id, version], placeholderData: keepAcrossVersions(['space-members', space.id, account.id, version]), queryFn: () => getSpaceMembers(viewer, space.id) });
  if (isLoading) return null;
  if (!members) return <EmptyState title="Member list is private">Only members of this Space can see who else is here.</EmptyState>;
  const shown = members.filter((m) => !role || m.roles.some((r) => r.roleId === role.id));
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {role && (
        <li className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2 xl:col-span-3">
          <span>Showing everyone here who is a <strong className="text-text">{role.label}</strong> ({shown.length})</span>
          <button type="button" onClick={() => setParams((p) => { p.delete('role'); return p; }, { replace: true })} className="font-medium text-tungsten hover:underline">Show everyone</button>
        </li>
      )}
      {shown.map((m) => (
        <li key={m.id} className="relative flex items-center gap-3 rounded-xl border border-line bg-surface p-3 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
          <Avatar member={m} size="row" />
          <span className="min-w-0">
            <Link to={`/members/${m.handle}`} className="block truncate font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{m.displayName}</Link>
            <RoleLine roles={m.roles} size="sm" spaceSlug={space.slug} className="relative z-10 w-fit max-w-full" />
          </span>
        </li>
      ))}
      {shown.length === 0 && <li className="text-sm text-text/85">No members to show yet.</li>}
    </ul>
  );
}

export function LoungeEvents({ space }: { space: Space }) {
  const version = useSession((s) => s.storeVersion);
  const { data: events } = useQuery({ queryKey: ['space-events', space.id, version], placeholderData: keepAcrossVersions(['space-events', space.id, version]), queryFn: () => getSpaceEvents(space.id) });
  if (!events?.length) return <EmptyState title="No events scheduled">Events for the Lounge will show up here.</EmptyState>;
  return (
    <ul className="flex flex-col gap-3">
      {events.map((e) => (
        <StudioCard as="li" key={e.id} className="relative flex gap-4 p-4">
          <DateChip iso={e.startsAt} eventId={e.id} />
          <span className="min-w-0">
            <Link to={`/events/${e.id}`} className="block font-display text-xl after:absolute after:inset-0 after:content-[''] hover:text-tungsten focus-visible:outline-none focus-visible:underline">{e.title}</Link>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text/85"><Pill tone={toneFor(e.kind)}>{e.kind}</Pill>{whenLabel(e.startsAt)} · {e.location}</span>
            <span className="mt-1 block text-sm text-text/85">{e.summary}</span>
          </span>
        </StudioCard>
      ))}
    </ul>
  );
}

export function LoungeInvites({ space }: { space: Space }) {
  return <SpaceInvitesPanel space={space} />;
}

export function LoungeAdmin({ space, onEditAbout }: { space: Space; onEditAbout: () => void }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const bannerShade = space.cover.shade ?? DEFAULT_BANNER_SHADE;
  const icon = spaceIcon(space);
  const showAvatar = space.showAvatar !== false;
  return (
    <PageAdminPanel
      ownerLabel={`${space.name}’s`}
      pictureOwner={{ kind: 'space', id: space.id }}
      banner={{ current: space.cover, shade: bannerShade, onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'banner', p)), onSaveShade: async (v) => refresh(await setSpaceBannerShade(viewer, space.id, v)) }}
      slides={{ owner: { kind: 'space', id: space.id }, banner: space.cover, bannerShade, pageHasTitle: true, onChanged: refresh }}
      picture={{ current: icon, initials: space.name.slice(0, 2), onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'avatar', p)) }}
      pictureToggle={{
        checked: showAvatar, label: 'Show the Space picture over the banner',
        hint: 'On by default. Off: the banner shows without the square Space picture.',
        onChange: async (on) => refresh(await setPageShowAvatar(viewer, { kind: 'space', id: space.id }, on)),
      }}
      about={{ onEdit: onEditAbout }}
    />
  );
}
