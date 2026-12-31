import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { getProfilePhotos, NO_PHOTOS, profilePhotosOn, type ProfilePhoto, type ProfilePhotos } from '@/core/profilePhotos';
import { useViewAsStore } from '@/core/viewAs';

/**
 * A member's photos as this person may see them; none while the switch is off or there is no member to ask about. `mine` turns
 * true only with an answer, so a member never sees "no photos yet" while theirs load or when they can't be read.
 */
export function useProfilePhotos(memberId: string | undefined): ProfilePhotos {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const level = useViewAsStore((s) => s.tier) ?? '';
  const { data } = useQuery({
    queryKey: ['profile-photos', memberId, account.id, level, version],
    queryFn: () => getProfilePhotos(viewer, memberId!),
    enabled: profilePhotosOn() && Boolean(memberId),
    placeholderData: (previous, query) => (query?.queryKey[1] === memberId && query?.queryKey[2] === account.id && query?.queryKey[3] === level ? previous : undefined),
  });
  return data ?? NO_PHOTOS;
}

/** What a photo is called where it can't be seen: its description, or its collection and place. */
export function usePhotoName() {
  const { t } = useT('mod_profile_photos');
  return (photo: Pick<ProfilePhoto, 'description' | 'collection'>, n: number) => photo.description || t('photo.unnamed', { collection: t(`collections.${photo.collection}`), n });
}
