/**
 * The Lounge's other sections, kept from the classic Space page so nothing is lost in Studio: About, Members, Events,
 * Invites and Admin (banner, Space picture and About text). They sit behind the "More" menu next to the tabs.
 */
import { keepAcrossVersions } from '@/core/query/keepAcrossVersions';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { DEFAULT_BANNER_SHADE, getSpaceEvents, getSpaceMembers, setPageAbout, setSpaceBannerShade, setSpacePicture } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getRole } from '@/core/taxonomy';
import type { Space } from '@/core/types';
import { EmptyState } from '@/design-system';
import { EditableAbout } from '@/features/admin/EditableAbout';
import { PageAdminPanel } from '@/features/admin/PageAdminPanel';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { RoomMembers } from '@/features/spaces/RoomMembers';
import { SpaceInvitesPanel } from '@/features/spaces/SpaceInvites';
import { visibilityExplainer } from '@/features/spaces/SpacesPage';
import { DateChip, Pill, StudioCard, toneFor, whenLabel } from '../kit';
import { pickMembers, useMembersById } from '@/core/members/useMembersById';
import { kindText } from '../terms';
import { useT } from '@/core/i18n';

export function LoungeAbout({ space, canAdmin, editing, onEditingChange }: { space: Space; canAdmin: boolean; editing: boolean; onEditingChange: (on: boolean) => void }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const { t } = useT('studioLounge');
  const moderators = pickMembers(useMembersById(space.moderatorIds ?? []), space.moderatorIds ?? []);
  return (
    <StudioCard className="grid gap-6 p-6 md:grid-cols-2">
      <EditableAbout
        kind="space" name={space.name} text={space.description} canEdit={canAdmin}
        editing={editing} onEditingChange={onEditingChange}
        onSave={async (text) => refresh(await setPageAbout(viewer, { kind: 'space', id: space.id }, text))}
        heading={<h2 className="font-display text-3xl">{t('More.aboutTitle')}</h2>}
      />
      <div className="flex flex-col gap-4 text-sm">
        <div>
          <p className="font-semibold text-tungsten">{t('More.whoCanJoin')}</p>
          <p className="mt-1 text-text/85">{visibilityExplainer[space.visibility]}</p>
        </div>
        {moderators.length > 0 && (
          <div>
            <p className="font-semibold text-tungsten">{t('More.moderators')}</p>
            <p className="mt-1 text-text/85">
              {moderators.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link to={`/members/${m.handle}`} className="underline-offset-4 hover:text-tungsten hover:underline">{m.displayName}</Link></span>)}
            </p>
          </div>
        )}
        <div>
          <p className="font-semibold text-tungsten">{t('More.rules')}</p>
          <ul className="mt-1 list-disc ps-5 text-text/85">
            <li>{t('More.rule1')}</li>
            <li>{t('More.rule2')}</li>
            <li>{t('More.rule3')}</li>
          </ul>
        </div>
      </div>
    </StudioCard>
  );
}

/**
 * The Lounge's Members as the Members page's cards, the same list a Room's Members tab shows (Joey, 2026-11-29:
 * "Members to appear as cards everywhere in the community").
 */
export function LoungeMembers({ space }: { space: Space }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [params] = useSearchParams();
  const roleParam = params.get('role');
  const role = roleParam ? getRole(roleParam) : undefined;
  const { data: members, isLoading } = useQuery({ queryKey: ['space-members', space.id, account.id, version], placeholderData: keepAcrossVersions(['space-members', space.id, account.id, version]), queryFn: () => getSpaceMembers(viewer, space.id) });
  return <RoomMembers space={space} members={isLoading ? undefined : members} roleFilter={role ? { id: role.id, label: role.label } : null} />;
}

export function LoungeEvents({ space }: { space: Space }) {
  const version = useSession((s) => s.storeVersion);
  const { t } = useT('studioLounge');
  const { data: events } = useQuery({ queryKey: ['space-events', space.id, version], placeholderData: keepAcrossVersions(['space-events', space.id, version]), queryFn: () => getSpaceEvents(space.id) });
  if (!events?.length) return <EmptyState title={t('More.noEvents')}>{t('More.noEventsBody')}</EmptyState>;
  return (
    <ul className="flex flex-col gap-3">
      {events.map((e) => (
        <StudioCard as="li" key={e.id} className="relative flex gap-4 p-4">
          <DateChip iso={e.startsAt} eventId={e.id} />
          <span className="min-w-0">
            <Link to={`/events/${e.id}`} className="block font-display text-xl after:absolute after:inset-0 after:content-[''] hover:text-tungsten focus-visible:outline-none focus-visible:underline as-written">{e.title}</Link>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text/85"><Pill tone={toneFor(e.kind)}>{kindText(e.kind)}</Pill>{whenLabel(e.startsAt)} · {e.location}</span>
            <span className="mt-1 block text-sm text-text/85 as-written">{e.summary}</span>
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
  // A Room's picture is its banner, so there is no separate picture to manage (same as each Room's Admin tab).
  const { t } = useT('studioLounge');
  const { t: tSpaces } = useT('spaces');
  return (
    <PageAdminPanel
      ownerLabel={t('More.owner', { name: space.name })}
      pictureOwner={{ kind: 'space', id: space.id }}
      banner={{ current: space.cover, shade: bannerShade, onSave: async (p) => refresh(await setSpacePicture(viewer, space.id, 'banner', p)), onSaveShade: async (v) => refresh(await setSpaceBannerShade(viewer, space.id, v)) }}
      slides={{ owner: { kind: 'space', id: space.id }, banner: space.cover, bannerShade, pageHasTitle: true, onChanged: refresh }}
      about={{ onEdit: onEditAbout }}
    >
      <p data-banner-picture-note className="text-xs text-muted">{tSpaces('SpacePage.bannerPictureNote')}</p>
    </PageAdminPanel>
  );
}
