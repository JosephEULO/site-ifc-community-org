/**
 * Live (milestone 9b): one door for the screens. The preview uses the demo (./mockLive.ts: one sample session in the
 * Lounge, saved in this browser); with VITE_BACKEND=supabase the database answers.
 */
import { BACKEND } from '../api/backend';
import { supabase } from '../api/supabaseClient';
import * as mock from './mockLive';
import * as live from './supabaseLive';
import { type CameraAdapter, demoCameraAdapter, passCameraAdapter } from './camera';

export * from './types';
export { AGORA_PLAYER_MISSING, CAMERA_NOT_CONNECTED, recordCamera, uploadReplay, whepPlay, whipPublish, type CameraAdapter, type CameraCredentials } from './camera';

const api = (BACKEND === 'supabase' ? live : mock) as unknown as typeof mock;

/** True in the claude.ai preview, where Live sessions are sample data. */
export const LIVE_IS_DEMO = BACKEND !== 'supabase';

export const liveAccess = api.liveAccess;
export const liveNow = api.liveNow;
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

/** The camera side: the demo adapter in the preview, the live-pass function on the real site. */
export function cameraAdapter(): CameraAdapter {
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
