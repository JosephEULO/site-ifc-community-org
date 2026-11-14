/**
 * Players inside the page (Joey, 2026-11-14: "I want to be able to play it in the site"). Each provider's browser SDK
 * sits behind a small adapter here, typed only by the parts we call, so tests drive them with fakes and nothing is
 * loaded until a session needs it (./sdkLoaders.ts loads the real SDKs lazily, and never in the preview).
 *
 *   Agora         agora-rtc-sdk-ng: viewers join as audience and play the host's tracks; the host publishes their own
 *                 camera (the same camera the replay records).
 *   Zoom Video    @zoom/videosdk: camera Live (viewers listen and watch, host role 1 publishes) and Meetings (everyone
 *                 on video). Zoom's media files load from Zoom's own servers when the SDK starts.
 *   HLS           hls.js for .m3u8 links, or the browser's own HLS (Safari).
 *   Zoom meeting  the Meeting SDK's component view, attendee only. Written against Zoom's documented API but NOT LOADED:
 *                 its package needs React 18 and this site runs React 19, so Zoom meeting links keep the "Join live"
 *                 button (loadZoomMeetingSdk is null). Untested against Zoom.
 *
 * The Agora and Zoom adapters are untested against the real services (no keys here); they follow the SDKs' type files.
 */
import type { CameraCredentials } from './camera';

export type Loader<T> = (() => Promise<T>) | null;
export interface Running { stop: () => Promise<void> }

const fail = (e: unknown, fallback: string) => new Error(e instanceof Error && e.message ? e.message : fallback);

// Agora -------------------------------------------------------------------------------------------------------------

export interface AgoraTrack { play?: (el: HTMLElement) => void; stop?: () => void; close: () => void }
export interface AgoraRemoteUser { uid: string | number; videoTrack?: { play: (el: HTMLElement) => void; stop: () => void }; audioTrack?: { play: () => void; stop: () => void } }
export interface AgoraClient {
  setClientRole: (role: 'host' | 'audience', options?: { level: number }) => Promise<void>;
  join: (appId: string, channel: string, token: string, uid: number) => Promise<unknown>;
  publish: (tracks: AgoraTrack[]) => Promise<void>;
  subscribe: (user: AgoraRemoteUser, mediaType: 'video' | 'audio') => Promise<unknown>;
  on: (event: 'user-published' | 'user-unpublished', listener: (user: AgoraRemoteUser, mediaType: 'video' | 'audio') => void) => void;
  leave: () => Promise<void>;
}
export interface AgoraSdk {
  createClient: (config: { mode: 'live'; codec: 'vp8' }) => AgoraClient;
  createCustomVideoTrack: (config: { mediaStreamTrack: MediaStreamTrack }) => Promise<AgoraTrack>;
  createCustomAudioTrack: (config: { mediaStreamTrack: MediaStreamTrack }) => Promise<AgoraTrack>;
}
type AgoraPass = Extract<CameraCredentials, { kind: 'agora' }>;

/** Watch an Agora session as audience: the host's picture goes into `el`, their sound plays. */
export async function agoraWatch(pass: AgoraPass, el: HTMLElement, sdk: AgoraSdk, onPlaying: (on: boolean) => void = () => {}): Promise<Running> {
  const client = sdk.createClient({ mode: 'live', codec: 'vp8' });
  client.on('user-published', (user, mediaType) => {
    void client.subscribe(user, mediaType).then(() => {
      if (mediaType === 'video') { user.videoTrack?.play(el); onPlaying(true); } else user.audioTrack?.play();
    }).catch(() => undefined);
  });
  client.on('user-unpublished', (_user, mediaType) => { if (mediaType === 'video') onPlaying(false); });
  try {
    await client.setClientRole('audience', { level: 1 });
    await client.join(pass.appId, pass.channel, pass.token, Number(pass.uid));
  } catch (e) {
    await client.leave().catch(() => undefined);
    throw fail(e, 'The Agora stream can’t be played right now.');
  }
  return { stop: () => client.leave().catch(() => undefined) };
}

/** Broadcast the host's camera (a stream they already opened) to an Agora session. */
export async function agoraBroadcast(pass: AgoraPass, camera: MediaStream, sdk: AgoraSdk): Promise<Running> {
  if (pass.clientRole !== 'host') throw new Error('Only the host can broadcast.');
  const client = sdk.createClient({ mode: 'live', codec: 'vp8' });
  const tracks: AgoraTrack[] = [];
  try {
    await client.setClientRole('host');
    await client.join(pass.appId, pass.channel, pass.token, Number(pass.uid));
    const video = camera.getVideoTracks()[0];
    const audio = camera.getAudioTracks()[0];
    if (video) tracks.push(await sdk.createCustomVideoTrack({ mediaStreamTrack: video }));
    if (audio) tracks.push(await sdk.createCustomAudioTrack({ mediaStreamTrack: audio }));
    await client.publish(tracks);
  } catch (e) {
    tracks.forEach((t) => t.close());
    await client.leave().catch(() => undefined);
    throw fail(e, 'The broadcast couldn’t start on Agora.');
  }
  return { stop: async () => { tracks.forEach((t) => t.close()); await client.leave().catch(() => undefined); } };
}

// Zoom Video SDK ----------------------------------------------------------------------------------------------------

export interface ZoomUser { userId: number; displayName: string; bVideoOn: boolean }
export interface ZoomStream {
  startVideo: () => Promise<unknown>;
  stopVideo: () => Promise<unknown>;
  startAudio: (options?: { speakerOnly?: boolean }) => Promise<unknown>;
  stopAudio: () => Promise<unknown>;
  attachVideo: (userId: number, quality: number) => Promise<unknown>;
  detachVideo: (userId: number) => Promise<unknown>;
}
export interface ZoomClient {
  init: (language: string, assets: string, options?: Record<string, unknown>) => Promise<unknown>;
  join: (topic: string, signature: string, userName: string) => Promise<unknown>;
  getMediaStream: () => ZoomStream;
  getAllUser: () => ZoomUser[];
  getCurrentUserInfo: () => ZoomUser;
  on: (event: string, listener: (payload: never) => void) => void;
  off: (event: string, listener: (payload: never) => void) => void;
  leave: (end?: boolean) => Promise<unknown>;
}
export interface ZoomVideoSdk { createClient: () => ZoomClient; destroyClient?: () => void; VideoQuality: { Video_360P: number; Video_720P: number } }

export interface ZoomRoom extends Running {
  /** Start or stop this person's camera and microphone (hosts in camera Live, everyone in Meetings). */
  setCamera: (on: boolean) => Promise<void>;
  /** People in the session now, this person included. */
  people: () => number;
  /** The host ends the session for everyone. */
  end: () => Promise<void>;
}

export interface ZoomJoinInput {
  pass: Extract<CameraCredentials, { kind: 'zoom-video' }>;
  userName: string;
  /** Where the video tiles go; a <video-player-container> is made inside it, as Zoom asks. */
  host: HTMLElement;
  /** Meetings and camera hosts publish; camera viewers only listen and watch. */
  publish: boolean;
  onPeople?: (count: number) => void;
}

/** Join a Zoom Video SDK session and show everyone whose camera is on. */
export async function zoomJoin(input: ZoomJoinInput, sdk: ZoomVideoSdk): Promise<ZoomRoom> {
  const client = sdk.createClient();
  const container = input.host.ownerDocument.createElement('video-player-container');
  container.className = 'grid w-full gap-2 sm:grid-cols-2';
  input.host.replaceChildren(container);
  const tiles = new Map<number, Element>();
  const quality = sdk.VideoQuality.Video_720P;
  let stream: ZoomStream | null = null;
  let cameraOn = false;

  const show = async (userId: number) => {
    if (!stream || tiles.has(userId)) return;
    const el = await stream.attachVideo(userId, quality).catch(() => null);
    if (el && typeof (el as Element).nodeType === 'number') { tiles.set(userId, el as Element); container.appendChild(el as Element); }
  };
  const hide = async (userId: number) => {
    const el = tiles.get(userId);
    tiles.delete(userId);
    if (stream) await stream.detachVideo(userId).catch(() => undefined);
    el?.remove();
  };
  const count = () => input.onPeople?.(client.getAllUser().length);
  const onVideo = (p: { action: 'Start' | 'Stop'; userId: number }) => { void (p.action === 'Start' ? show(p.userId) : hide(p.userId)); };
  const onRemoved = (list: { userId: number }[] | { userId: number }) => { (Array.isArray(list) ? list : [list]).forEach((u) => void hide(u.userId)); count(); };

  try {
    await client.init('en-US', 'Global', { patchJsMedia: true, leaveOnPageUnload: true });
    await client.join(input.pass.topic, input.pass.signature, input.userName);
    stream = client.getMediaStream();
    client.on('peer-video-state-change', onVideo as (p: never) => void);
    client.on('user-added', count as (p: never) => void);
    client.on('user-removed', onRemoved as (p: never) => void);
    await stream.startAudio(input.publish ? undefined : { speakerOnly: true }).catch(() => undefined);
    const me = client.getCurrentUserInfo().userId;
    for (const u of client.getAllUser()) if (u.bVideoOn && u.userId !== me) await show(u.userId);
    count();
  } catch (e) {
    await client.leave().catch(() => undefined);
    throw fail(e, 'The Zoom session can’t be joined right now.');
  }

  const leave = async (end: boolean) => {
    client.off('peer-video-state-change', onVideo as (p: never) => void);
    client.off('user-added', count as (p: never) => void);
    client.off('user-removed', onRemoved as (p: never) => void);
    for (const id of [...tiles.keys()]) await hide(id);
    await client.leave(end).catch(() => undefined);
    container.remove();
  };
  return {
    async setCamera(on) {
      if (!input.publish || !stream || on === cameraOn) return;
      const me = client.getCurrentUserInfo().userId;
      if (on) {
        await stream.startVideo();
        await stream.startAudio().catch(() => undefined);
        cameraOn = true;
        await show(me);
      } else {
        await hide(me);
        await stream.stopVideo().catch(() => undefined);
        await stream.stopAudio().catch(() => undefined);
        cameraOn = false;
      }
    },
    people: () => client.getAllUser().length,
    stop: () => leave(false),
    end: () => leave(true),
  };
}

// HLS and video files -----------------------------------------------------------------------------------------------

export interface HlsInstance { loadSource: (url: string) => void; attachMedia: (video: HTMLMediaElement) => void; destroy: () => void }
export interface HlsSdk { isSupported: () => boolean; new (config?: Record<string, unknown>): HlsInstance }

/** Play an HLS stream (.m3u8): the browser's own player where it has one (Safari), otherwise hls.js. */
export async function hlsPlay(video: HTMLVideoElement, url: string, loader: Loader<HlsSdk>): Promise<Running> {
  if (!/^https:\/\//.test(url)) throw new Error('That stream address can’t be played.');
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url;
    return { stop: async () => { video.removeAttribute('src'); video.load(); } };
  }
  const Hls = loader ? await loader() : null;
  if (!Hls || !Hls.isSupported()) throw new Error('This browser can’t play this stream here. Try another browser.');
  const hls = new Hls({ enableWorker: true });
  hls.loadSource(url);
  hls.attachMedia(video);
  return { stop: async () => hls.destroy() };
}

// Zoom Meeting SDK (component view), attendee only: written, not loaded (see the note at the top) --------------------

export interface ZoomMeetingClient {
  init: (options: { zoomAppRoot: HTMLElement; language: string; patchJsMedia?: boolean }) => Promise<unknown>;
  join: (options: { sdkKey: string; signature: string; meetingNumber: string; password: string; userName: string }) => Promise<unknown>;
  leaveMeeting?: () => Promise<unknown>;
}
export interface ZoomMeetingSdk { createClient: () => ZoomMeetingClient; destroyClient?: () => void }

/** Show a Zoom meeting or webinar inside `root`, as an attendee. */
export async function zoomMeetingEmbed(pass: Extract<CameraCredentials, { kind: 'zoom-meeting' }>, root: HTMLElement, userName: string, sdk: ZoomMeetingSdk): Promise<Running> {
  const client = sdk.createClient();
  try {
    await client.init({ zoomAppRoot: root, language: 'en-US', patchJsMedia: true });
    await client.join({ sdkKey: pass.sdkKey, signature: pass.signature, meetingNumber: pass.meetingNumber, password: pass.password, userName });
  } catch (e) {
    throw fail(e, 'The Zoom meeting can’t be shown here right now.');
  }
  return { stop: async () => { await client.leaveMeeting?.().catch(() => undefined); sdk.destroyClient?.(); } };
}
