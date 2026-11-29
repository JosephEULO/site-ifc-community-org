import { isModuleOn, spaceIcon } from '@/core/api';
import type { MockStill, Space } from '@/core/types';
import { Avatar } from '@/design-system';
import { useStudioPhoto } from '@/features/studio/kit';

type RoomPictureSource = Pick<Space, 'icon' | 'cover' | 'accent' | 'name' | 'slug'>;

/**
 * The picture a Room shows wherever it is listed (Joey, 2026-11-28: "All Rooms that appear this way should show their
 * images"). In order: the Room's own picture; else its banner image, cropped square around the banner's focus point;
 * else, for the Lounge and the Lab, the photo the site already shows for them; else the gold initials, as before.
 * The initials gradient stays underneath, so a picture that fails to load still shows the initials.
 *
 * `bannerFirst` (switch room_banner_picture; Joey, 2026-11-28: "have the room avatar photo be the same as the Banner
 * photo"): the banner wins over the Room's own picture, so a Room's picture is always its banner when it has one.
 */
export function roomPicture(space: RoomPictureSource, built?: { src: string; alt: string; focusX?: number; focusY?: number }, bannerFirst = false): MockStill {
  const base = spaceIcon(space);
  const banner: MockStill | undefined = space.cover?.src
    ? { from: base.from, to: base.to, alt: space.cover.alt || space.name, src: space.cover.src, focusX: space.cover.focusX, focusY: space.cover.focusY }
    : undefined;
  if (bannerFirst && banner) return banner;
  if (space.icon?.src) return space.icon;
  if (banner) return banner;
  if (built?.src) return { from: base.from, to: base.to, alt: built.alt || space.name, src: built.src, focusX: built.focusX, focusY: built.focusY };
  return base;
}

/** A Room's picture as a small rounded square, with the live outline while the Room is live (same as before). */
export function RoomAvatar({ space, size = 'sm', className }: {
  space: RoomPictureSource & Pick<Space, 'id'>;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  // The Lounge and the Lab have no banner of their own in the data; their pages use these site photos (a Super Admin
  // can replace them). Always called, so the hook order stays the same for every Room.
  const sitePhoto = useStudioPhoto(space.slug === 'lab' ? 'tile-lab' : 'lounge-header');
  const built = space.slug === 'lounge' || space.slug === 'lab' ? sitePhoto : undefined;
  return <Avatar member={{ displayName: space.name, avatar: roomPicture(space, built, isModuleOn('room_banner_picture')) }} liveAs={{ type: 'space', id: space.id }} size={size} shape="square" className={className} />;
}
