/**
 * Green Rooms keep an English name and tagline in the data ("Ana's Green Room", "Green Room"), as every Room does; the
 * app shows them in the reader's language while the host hasn't renamed the room.
 */
import { useT } from '@/core/i18n';
import type { Space } from '@/core/types';

export const isDefaultGreenRoomName = (s: Space) => Boolean(s.greenRoom && s.name === `${s.greenRoom.hostName}'s Green Room`);

export function useSpaceText() {
  const { t } = useT('spaces');
  return {
    title: (s: Space) => (s.greenRoom && isDefaultGreenRoomName(s) ? t('GreenRoom.title', { name: s.greenRoom.hostName }) : s.name),
    tagline: (s: Space) => (s.greenRoom && s.tagline === 'Green Room' ? t('GreenRoom.tagline') : s.tagline),
  };
}
