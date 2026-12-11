/**
 * The providers' browser SDKs, loaded only when a session needs one (each becomes its own file in the build, fetched on
 * demand). The claude.ai preview loads none of them: it streams nothing, and its single-file build would carry them all.
 * Zoom's Meeting SDK isn't loaded at all: its package needs React 18 and this site runs React 19 (see ./players.ts).
 */
import type { AgoraSdk, HlsSdk, Loader, ZoomMeetingSdk, ZoomVideoSdk } from './players';

const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;

export const loadAgora: Loader<AgoraSdk> = PREVIEW ? null : () => import('agora-rtc-sdk-ng').then((m) => m.default as unknown as AgoraSdk);

export const loadZoomVideo: Loader<ZoomVideoSdk> = PREVIEW ? null : () => import('@zoom/videosdk').then((m) => ({
  createClient: () => m.default.createClient() as unknown as ReturnType<ZoomVideoSdk['createClient']>,
  destroyClient: () => m.default.destroyClient(),
  VideoQuality: { Video_360P: m.VideoQuality.Video_360P, Video_720P: m.VideoQuality.Video_720P },
}));

export const loadHls: Loader<HlsSdk> = PREVIEW ? null : () => import('hls.js').then((m) => m.default as unknown as HlsSdk);

/** Not loaded: see the note above. Zoom meeting links keep the "Join live" button. */
export const loadZoomMeeting: Loader<ZoomMeetingSdk> = null;
