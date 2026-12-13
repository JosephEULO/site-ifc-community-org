import type { Space } from '@/core/types';

export type ComposerRoom = Pick<Space, 'id' | 'name' | 'visibility'>;

/**
 * Which line the composer shows under "Who can see this", so it says who will really see the post (Joey, Nov 29).
 * A Room's own setting decides: an open Room's posts are public, a members Room's go to every member (same rule as
 * createPost on the mock and the data Worker), and only a private or application Room keeps them to its members.
 */
export function audienceNote(audience: string, rooms: readonly ComposerRoom[]): { key: string; room?: string } {
  if (audience === 'public') return { key: 'Composer.privacyPublic' };
  if (audience === 'members') return { key: 'Composer.privacyMembers' };
  const room = rooms.find((r) => r.id === audience);
  if (!room) return { key: 'Composer.privacyRoomUnknown' };
  if (room.visibility === 'public') return { key: 'Composer.privacyRoomPublic', room: room.name };
  if (room.visibility === 'members') return { key: 'Composer.privacyRoomMembers', room: room.name };
  return { key: 'Composer.privacyRoom', room: room.name };
}
