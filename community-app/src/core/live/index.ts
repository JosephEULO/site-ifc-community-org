/**
 * Live (milestone 9b): one door for the screens. The preview uses the demo (./mockLive.ts: one sample session in the
 * Lounge, saved in this browser); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import { supabase } from '../api/supabaseClient';
import * as mock from './mockLive';
import * as live from './supabaseLive';
import * as cfLive from './cloudflareLive';
import { chooseBackend } from '../api/chooseBackend';
import { CAMERA_NOT_CONNECTED, type CameraAdapter, demoCameraAdapter, type MeetingJoin, passCameraAdapter } from './camera';

export * from './types';
export {
  CAMERA_NOT_CONNECTED, MEETINGS_NOT_CONNECTED, recordCamera, uploadReplay, whepPlay, whipPublish, type CameraAdapter, type CameraCredentials, type MeetingJoin,
} from './camera';
export * from './players';

// With VITE_BACKEND=cloudflare the data service answers (piece 8), including the live-pass, realtime-room and
// stream-video steps that were Supabase Edge Functions.
const api = chooseBackend(mock as typeof mock, live as unknown as typeof mock, cfLive as unknown as Partial<typeof mock>);

/** True in the claude.ai preview, where Live sessions are sample data. */
export const LIVE_IS_DEMO = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';

export const liveAccess = api.liveAccess;
export const liveNow = api.liveNow;
export const liveStatus = api.liveStatus;
export const onLiveChange = api.onLiveChange;
export const liveHeartbeat = api.liveHeartbeat;
export type { LiveChange, LiveStatusRow } from './mockLive';
export const spaceSessions = api.spaceSessions;
export const getSession = api.getSession;
export const liveReplay = api.liveReplay;
export const startSession = api.startSession;
export const endSession = api.endSession;
export const listLiveMessages = api.listLiveMessages;
export const postLiveMessage = api.postLiveMessage;
export const moderateLiveMessage = api.moderateLiveMessage;
export const liveUsage = api.liveUsage;
export const saveLiveSettings = api.saveLiveSettings;
export const resetDemoLive = api.resetDemoLive;
export const meetingAccess = api.meetingAccess;
export const spaceMeetings = api.spaceMeetings;
export const getMeeting = api.getMeeting;
export const scheduleMeeting = api.scheduleMeeting;
export const startMeeting = api.startMeeting;
export const endMeeting = api.endMeeting;
export const leaveMeeting = api.leaveMeeting;
export const callAccess = api.callAccess;
export const startPrivateCall = api.startPrivateCall;

/** Join (or renew a pass for) a Meeting: the database checks who may join and the cap. The preview streams nothing. */
export async function joinMeeting(viewer: Parameters<typeof mock.joinMeetingDemo>[0], meetingId: string): Promise<MeetingJoin> {
  if (BACKEND === 'supabase' || BACKEND === 'cloudflare') return cameraAdapter().meetingJoin(meetingId);
  const r = await mock.joinMeetingDemo(viewer, meetingId);
  return r.ok ? { ok: true, role: r.value } : { ok: false, error: r.errors[0] ?? 'You can’t join this meeting.' };
}

/** The camera side: the demo adapter in the preview, the live-pass function on the real site. */
export function cameraAdapter(): CameraAdapter {
  if (BACKEND === 'cloudflare') return cfLive.cloudflareCameraAdapter();
  if (BACKEND !== 'supabase') return demoCameraAdapter;
  return passCameraAdapter(async (body) => {
    const { data, error } = await supabase().functions.invoke('live-pass', { body });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      const body = ctx ? await ctx.json().catch(() => ({})) : {};
      return { status: ctx?.status ?? 500, body };
    }
    return { status: 200, body: data ?? {} };
  });
}

export { MustAgree, RealtimeRoom, type RecordingDoor, type RecordingNews, type RoomCall } from './realtimeRoom';
export { LiveHost, LiveViewer, type HostStatus, type ViewerState } from './liveStream';

/** Live from the camera over Cloudflare Realtime (LIVE-004): the data service's POST /live/realtime. Only there. */
export const liveRealtimeCall: import('./realtimeRoom').RoomCall = async (body) => (BACKEND === 'cloudflare' ? cfLive.cloudflareLiveRealtimeCall(body) : { status: 503, body: { error: CAMERA_NOT_CONNECTED } });

/** Calls the realtime-room function (Meetings on Cloudflare Realtime); errors come back with their status and message. */
export const realtimeCall: import('./realtimeRoom').RoomCall = async (body) => {
  if (BACKEND === 'cloudflare') return cfLive.cloudflareRealtimeCall(body);
  const { data, error } = await supabase().functions.invoke('realtime-room', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const answer = ctx ? await ctx.json().catch(() => ({})) : {};
    return { status: ctx?.status ?? 500, body: answer as Record<string, unknown> };
  }
  return { status: 200, body: (data ?? {}) as Record<string, unknown> };
};
