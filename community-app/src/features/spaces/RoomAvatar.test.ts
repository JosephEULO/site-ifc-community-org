import { describe, expect, it } from 'vitest';
import { roomPicture } from './RoomAvatar';

const gradient = { from: '#111111', to: '#222222', alt: 'Banner' };
const room = { name: 'Post Production', slug: 'post-production', accent: 'tungsten' as const, cover: { ...gradient }, icon: undefined };

describe('roomPicture (Room images instead of initials, Joey 2026-11-28)', () => {
  it('uses the Room’s own picture first', () => {
    const icon = { ...gradient, src: '/own.webp', alt: 'Own' };
    expect(roomPicture({ ...room, icon, cover: { ...gradient, src: '/banner.webp' } })).toBe(icon);
  });

  it('uses the banner image when the Room has no own picture, keeping the banner focus and the gold gradient under it', () => {
    const pic = roomPicture({ ...room, cover: { ...gradient, src: '/demo/space-post-production.webp', focusX: 30, focusY: 70, zoom: 2 } });
    expect(pic).toMatchObject({ src: '/demo/space-post-production.webp', focusX: 30, focusY: 70, from: '#d9ae52', to: '#6e4f18' });
    expect(pic.zoom).toBeUndefined();
  });

  it('uses the site photo given for the Lounge or the Lab when there is no picture in the data', () => {
    expect(roomPicture({ ...room, slug: 'lounge', name: 'Lounge' }, { src: '/lounge.webp', alt: 'Lounge photo' })).toMatchObject({ src: '/lounge.webp' });
  });

  it('falls back to the initials gradient with no picture at all', () => {
    const pic = roomPicture(room);
    expect(pic.src).toBeUndefined();
    expect(pic).toMatchObject({ from: '#d9ae52', to: '#6e4f18' });
  });

  it('with the banner first (switch room_banner_picture), uses the banner even when the Room has its own picture', () => {
    const icon = { ...gradient, src: '/own.webp', alt: 'Own' };
    expect(roomPicture({ ...room, icon, cover: { ...gradient, src: '/banner.webp', focusX: 40 } }, undefined, true)).toMatchObject({ src: '/banner.webp', focusX: 40 });
  });

  it('with the banner first but no banner image, still falls back to the own picture, then the site photo', () => {
    const icon = { ...gradient, src: '/own.webp', alt: 'Own' };
    expect(roomPicture({ ...room, icon }, undefined, true)).toBe(icon);
    expect(roomPicture({ ...room, slug: 'lab', name: 'Lab' }, { src: '/lab.webp', alt: 'Lab' }, true)).toMatchObject({ src: '/lab.webp' });
  });
});
