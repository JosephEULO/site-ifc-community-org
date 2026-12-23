/**
 * Calls on the Cloudflare data service (cloudflare/data/src/modules/messengerCalls.js). The media goes through
 * POST /calls/realtime with the same steps as Meetings' Cloudflare Realtime room.
 */
import { call } from '../api/cloudflareClient';
import { pictureSrc } from '../api/supabaseApi';
import type { PictureJson } from '../api/supabaseApi';
import type { Viewer } from '../types';
import type * as Mock from './mockMessenger';
import type { CallKind, CallResult, CallSignal, CallStatus, MessengerCall } from './types';
import { functionCall } from '../live/cloudflareLive';
import type { RoomCall } from '../live/realtimeRoom';

interface CallRow {
  id: string; kind: CallKind; status: CallStatus; direction: 'outgoing' | 'incoming'; otherId: string; otherName: string; otherHandle: string | null;
  otherAvatar: PictureJson | null; createdAt: string; answeredAt: string | null; endedAt: string | null;
  people?: { id: string; name: string; handle: string | null; avatar: PictureJson | null; state: 'in' | 'ringing'; muted: boolean; cameraOff: boolean }[]; maxPeople?: number;
}
const still = (name: string, picture: PictureJson | null) => ({ from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(picture) });
const toCall = (r: CallRow): MessengerCall => ({
  id: r.id, kind: r.kind, status: r.status, direction: r.direction,
  other: { id: r.otherId, handle: r.otherHandle ?? '', displayName: r.otherName, avatar: still(r.otherName, r.otherAvatar) },
  createdAt: r.createdAt, answeredAt: r.answeredAt, endedAt: r.endedAt,
  ...(r.people ? { people: r.people.map((p) => ({ id: p.id, handle: p.handle ?? '', displayName: p.name, avatar: still(p.name, p.avatar), state: p.state, muted: p.muted, cameraOff: p.cameraOff })) } : {}),
  ...(r.maxPeople ? { maxPeople: r.maxPeople } : {}),
});
const id = (s: string) => encodeURIComponent(s);
async function write(path: string, body: Record<string, unknown>): Promise<CallResult> {
  const r = await call<{ call: CallRow }>(path, { body });
  return r.ok ? { ok: true, value: toCall(r.value.call) } : { ok: false, errors: r.error.errors, ...(r.error.code === 'busy' ? { busy: true } : {}) };
}

export const startCall: typeof Mock.startCall = (_v: Viewer, to: string, kind: CallKind) => write('/calls', { to, kind });
export const answerCall: typeof Mock.answerCall = (_v, callId, accept) => write(`/calls/${id(callId)}/answer`, { accept });
export const endCall: typeof Mock.endCall = (_v, callId) => write(`/calls/${id(callId)}/end`, {});
export const addToCall: typeof Mock.addToCall = async (_v, callId, ids) => {
  const r = await call<{ call: CallRow; notAdded: string[] }>(`/calls/${id(callId)}/invite`, { body: { ids } });
  return r.ok ? { ok: true, value: { call: toCall(r.value.call), notAdded: r.value.notAdded } } : { ok: false, errors: r.error.errors };
};
export const callSignal: typeof Mock.callSignal = async () => {
  const r = await call<{ incoming: CallRow | null; current: CallRow | null }>('/calls/incoming');
  const empty: CallSignal = { incoming: null, current: null };
  return r.ok ? { incoming: r.value.incoming ? toCall(r.value.incoming) : null, current: r.value.current ? toCall(r.value.current) : null } : empty;
};
export const getCall: typeof Mock.getCall = async (_v, callId) => {
  const r = await call<{ call: CallRow }>(`/calls/${id(callId)}`);
  return r.ok ? toCall(r.value.call) : null;
};
export const lastActive: typeof Mock.lastActive = async (_v, memberId) => {
  const r = await call<{ lastActiveAt: string | null }>(`/calls/last-active/${id(memberId)}`);
  return r.ok ? r.value.lastActiveAt : null;
};
export const callMediaReady = true;

/** The call's media: RealtimeRoom sends meetingId; the data service reads it as the call's id. */
export const callRoomCall: RoomCall = (body) => functionCall('/calls/realtime', { ...body, callId: body.meetingId });
