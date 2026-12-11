/** Room features (Joey, Nov 29, 2026: "Can you do all of this", about the 8 Room features he previewed). */
import type { MemberCard } from '../collab/types';

export interface RoomChatMessage { id: string; author: MemberCard | null; body: string; createdAt: string; hidden: boolean }
/** A Room's chat as the reader sees it. Null from the reader functions: not a member, or the switch is off. */
export interface RoomChat { canPost: boolean; canHide: boolean; messages: RoomChatMessage[] }

export const ROOM_CHAT_LIMIT = 1000;
export const WELCOME_LIMIT = 1500;
/** The pseudo-department that brings casting calls into a Room's Casting & Jobs tab. */
export const CASTING_DEPARTMENT = 'Cast';
