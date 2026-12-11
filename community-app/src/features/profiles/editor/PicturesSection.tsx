import { setMemberPicture, setMemberShowAvatar } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { useLayout } from '@/core/layout';
import { canEditMemberImages, isSuperAdmin } from '@/core/permissions';
import type { Member } from '@/core/types';
import { PageAdminPanel } from '@/features/admin/PageAdminPanel';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';

/**
 * The banner, its slides and the profile picture, in Edit Profile (Joey, Nov 27: "Move Change banner and Picture to
 * the Edit Profile"). They used to be the profile page's Admin tab. Shown to the member and to the staff who may
 * change their pictures; never for another member of staff's profile.
 */
export function PicturesSection({ member }: { member: Member }) {
  const { viewer } = useViewer();
  const { t } = useT('profiles');
  const { t: ts } = useT('studioProfile');
  const layout = useLayout();
  const refresh = useRefreshAfterPicture();
  if (!canEditMemberImages(viewer, member)) return null;
  const isOwn = viewer.member?.id === member.id;
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <PageAdminPanel
      headingId="pictures-h"
      title={t('PicturesSection.title')}
      intro={isOwn ? t('PicturesSection.introOwn') : t('PicturesSection.introStaff', { name: member.displayName })}
      ownerLabel={isOwn ? t('PicturesSection.ownerYour') : t('PicturesSection.ownerOf', { name: member.displayName })}
      pictureOwner={{ kind: 'profile', id: member.id }}
      banner={{ current: member.banner, onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'banner', p)) }}
      slides={{ owner: { kind: 'member', id: member.id }, banner: member.banner, onChanged: refresh }}
      picture={{ current: member.avatar, initials, shape: 'round', onSave: async (p) => refresh(await setMemberPicture(viewer, member.id, 'avatar', p)) }}
      pictureToggle={{
        checked: member.showAvatar !== false,
        label: t('PicturesSection.showPicture'),
        hint: t('PicturesSection.showPictureHint'),
        onChange: async (on) => refresh(await setMemberShowAvatar(viewer, member.id, on)),
      }}
    >
      {layout === 'studio' && isSuperAdmin(viewer) && <p className="text-xs text-muted">{ts('Page.coverNote')}</p>}
    </PageAdminPanel>
  );
}
