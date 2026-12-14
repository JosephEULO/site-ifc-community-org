/** Green Rooms on the Cloudflare data service (cloudflare/data/src/modules/greenRooms.js, migration 0049). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockGreenRooms';
import type { GreenRoomState } from './types';

export const resetDemoGreenRooms: typeof Mock.resetDemoGreenRooms = () => { /* nothing to reset on the live site */ };

export const getGreenRoomState: typeof Mock.getGreenRoomState = async (claimed, spaceId) => {
  if (!claimed.member) return null;
  const r = await call<GreenRoomState | null>(`/green-rooms/${encodeURIComponent(spaceId)}`);
  return r.ok ? r.value : null;
};

export const askToJoinGreenRoom: typeof Mock.askToJoinGreenRoom = async (_claimed, spaceId, message) => {
  const r = await call<{ id: string }>(`/green-rooms/${encodeURIComponent(spaceId)}/ask`, { body: { message } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: r.error.errors };
};

export const withdrawGreenRoomRequest: typeof Mock.withdrawGreenRoomRequest = async (_claimed, spaceId) => {
  const r = await call<boolean>(`/green-rooms/${encodeURIComponent(spaceId)}/withdraw`, { body: {} });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: r.error.errors };
};

export const answerGreenRoomRequest: typeof Mock.answerGreenRoomRequest = async (_claimed, requestId, accept) => {
  const r = await call<{ status: string }>(`/green-room-requests/${encodeURIComponent(requestId)}/answer`, { body: { accept } });
  return r.ok ? { ok: true, value: null } : { ok: false, errors: r.error.errors };
};
