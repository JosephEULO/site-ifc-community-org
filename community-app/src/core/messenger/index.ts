/**
 * Messenger chat heads and one-to-one calls (MSG-001): one door for the screens. The preview answers from this browser
 * (./mockMessenger.ts); with VITE_BACKEND=cloudflare the data service does. Supabase has no calls: they read as off.
 */
import { chooseBackend } from '../api/chooseBackend';
import * as mock from './mockMessenger';
import * as cf from './cloudflareMessenger';
import type { RoomCall } from '../live/realtimeRoom';

export * from './types';
export { MOCK_KEY, resetMessengerDemo } from './mockMessenger';

const off = {
  ...mock,
  startCall: async () => ({ ok: false as const, errors: ['Calls aren’t available here.'] }),
  callSignal: async () => ({ incoming: null, current: null }),
  getCall: async () => null,
  answerCall: async () => ({ ok: false as const, errors: ['Calls aren’t available here.'] }),
  endCall: async () => ({ ok: false as const, errors: ['Calls aren’t available here.'] }),
  addToCall: async () => ({ ok: false as const, errors: ['Calls aren’t available here.'] }),
  lastActive: async () => null,
} as typeof mock;
const api = chooseBackend(mock as typeof mock, off, cf as unknown as Partial<typeof mock>);

export const startCall = api.startCall;
export const callSignal = api.callSignal;
export const getCall = api.getCall;
export const answerCall = api.answerCall;
export const endCall = api.endCall;
/** Rings more members into a call you are in (MSG-003, switch messenger_group_calls). */
export const addToCall = api.addToCall;
export const lastActive = api.lastActive;
/** True where calls carry real sound and video (the data service); the preview shows the other person's picture. */
export const callMediaReady: boolean = api.callMediaReady;
export const callRoomCall: RoomCall = cf.callRoomCall;
