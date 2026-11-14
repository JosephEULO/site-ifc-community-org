/**
 * Live from the camera (Phase 2 plan, section 2l item 12): one provider interface, three providers that make passes.
 *   cloudflare_stream  Cloudflare Stream Live, the default (Joey, 2026-11-13). See cloudflareLive.ts.
 *   agora              Agora, which the Super Admin can switch to in Admin, Live. See agora.ts.
 *   zoom               the Zoom Video SDK (Joey, 2026-11-14). See zoom.ts. Its passes last 30 minutes, Zoom's minimum.
 * ("Other", the fourth choice, needs no pass: the host pastes a link.) The same file makes the Zoom passes for Meetings
 * (group video) and for Zoom meeting links played in the page (attendees only).
 * The database decides who may host or watch (public.live_pass_role) and counts minutes against the monthly ceiling;
 * a provider only turns that decision into a short-lived pass. Each provider reads its own server secrets and answers
 * null while any is missing, so the live-pass function answers 503 "Not connected yet" for that provider.
 * Nothing here calls a provider by itself: requests go through the fetch the function passes in.
 */
import { agoraChannel, AGORA_NOT_CONNECTED, buildRtcToken, randomAgoraUid, readAgoraConfig } from './agora.ts';
import { createLiveInputRequest, deleteLiveInputRequest, getLiveInputRequest, parseLiveInput, viewerPlayback } from './cloudflareLive.ts';
import { readStreamConfig } from './stream.ts';
import {
  parseZoomJoinUrl, readZoomMeetingConfig, readZoomVideoConfig, ZOOM_MEETING_NOT_CONNECTED, ZOOM_MIN_TTL_SECONDS, ZOOM_VIDEO_NOT_CONNECTED,
  zoomMeetingSignature, zoomTopic, zoomVideoToken,
} from './zoom.ts';

export type LiveRole = 'host' | 'viewer';
export type CameraProvider = 'cloudflare_stream' | 'agora' | 'zoom';

export const CAMERA_PROVIDERS: readonly CameraProvider[] = ['cloudflare_stream', 'agora', 'zoom'];

export const NOT_CONNECTED_BY_PROVIDER: Record<CameraProvider, string> = {
  cloudflare_stream: 'Not connected yet: Cloudflare Stream Live (camera Live).',
  agora: AGORA_NOT_CONNECTED,
  zoom: ZOOM_VIDEO_NOT_CONNECTED,
};
export { ZOOM_MEETING_NOT_CONNECTED, ZOOM_VIDEO_NOT_CONNECTED };

/** Passes last 10 minutes at most; the player asks again while the session runs. */
export const PASS_TTL_SECONDS = 600;

/** What the browser needs, by provider. The WHIP address and the Agora host token are for the host only. */
export type LiveCredentials =
  | { kind: 'whip'; whipUrl: string }
  | { kind: 'whep'; whepUrl: string }
  | { kind: 'agora'; appId: string; channel: string; uid: string; token: string; clientRole: 'host' | 'audience' }
  | { kind: 'zoom-video'; topic: string; signature: string; role: 'host' | 'viewer' | 'participant' }
  | { kind: 'zoom-meeting'; sdkKey: string; signature: string; meetingNumber: string; password: string };

export interface LivePass { credentials: LiveCredentials; expiresAt: string }

/** The session's stream details at the provider, kept server-side (public.live_camera, service role only). */
export interface CameraStore {
  get(): Promise<{ inputUid: string | null } | null>;
  save(fields: { inputUid: string | null }): Promise<void>;
}

export interface PassContext {
  sessionId: string;
  title: string;
  role: LiveRole;
  ttlSeconds: number;
  store: CameraStore;
  fetch: typeof fetch;
  appOrigin?: string;
  now?: Date;
}

/** A refusal with the status the function should answer. */
export class PassError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface LivePassProvider {
  readonly name: CameraProvider;
  issuePass(ctx: PassContext): Promise<LivePass>;
  /** Tidy up at the provider when the session ends (best effort). */
  finish(ctx: Omit<PassContext, 'role' | 'ttlSeconds'>): Promise<void>;
}

export function isLiveRole(v: unknown): v is LiveRole {
  return v === 'host' || v === 'viewer';
}

export function isCameraProvider(v: unknown): v is CameraProvider {
  return v === 'cloudflare_stream' || v === 'agora' || v === 'zoom';
}

const expiry = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();

/** The provider for a session, or null while its secrets aren't all set (not connected yet). */
export function readLiveProvider(name: string, env: (name: string) => string | undefined): LivePassProvider | null {
  if (name === 'cloudflare_stream') {
    const config = readStreamConfig(env);
    if (!config) return null;
    return {
      name: 'cloudflare_stream',
      async issuePass(ctx) {
        const now = ctx.now ?? new Date();
        const saved = await ctx.store.get();
        if (ctx.role === 'viewer') {
          if (!saved?.inputUid) throw new PassError('The host hasn’t started the camera yet. Try again in a moment.', 409);
          const { whepUrl } = await viewerPlayback(config, saved.inputUid, { seconds: ctx.ttlSeconds, now });
          return { credentials: { kind: 'whep', whepUrl }, expiresAt: expiry(now, ctx.ttlSeconds) };
        }
        const request = saved?.inputUid
          ? getLiveInputRequest(config, saved.inputUid)
          : createLiveInputRequest(config, { sessionId: ctx.sessionId, title: ctx.title, appOrigin: ctx.appOrigin });
        const input = parseLiveInput(await (await ctx.fetch(request.url, request.init)).json(), config.customerCode);
        if (!input) throw new PassError('Cloudflare Stream didn’t give a broadcast address. Try again.', 502);
        if (!saved?.inputUid) await ctx.store.save({ inputUid: input.uid });
        return { credentials: { kind: 'whip', whipUrl: input.whipUrl }, expiresAt: expiry(now, ctx.ttlSeconds) };
      },
      async finish(ctx) {
        const saved = await ctx.store.get();
        if (!saved?.inputUid) return;
        const request = deleteLiveInputRequest(config, saved.inputUid);
        await ctx.fetch(request.url, request.init);
      },
    };
  }
  if (name === 'agora') {
    const config = readAgoraConfig(env);
    if (!config) return null;
    return {
      name: 'agora',
      async issuePass(ctx) {
        const now = ctx.now ?? new Date();
        const channel = agoraChannel(ctx.sessionId);
        const uid = randomAgoraUid();
        const token = await buildRtcToken({ config, channel, uid, role: ctx.role, ttlSeconds: ctx.ttlSeconds, issuedAt: Math.floor(now.getTime() / 1000) });
        return {
          credentials: { kind: 'agora', appId: config.appId, channel, uid: String(uid), token, clientRole: ctx.role === 'host' ? 'host' : 'audience' },
          expiresAt: expiry(now, ctx.ttlSeconds),
        };
      },
      // Agora channels close by themselves when everyone leaves; nothing to delete.
      async finish() {},
    };
  }
  if (name === 'zoom') {
    const config = readZoomVideoConfig(env);
    if (!config) return null;
    return {
      name: 'zoom',
      async issuePass(ctx) {
        const now = ctx.now ?? new Date();
        const ttl = Math.max(ctx.ttlSeconds, ZOOM_MIN_TTL_SECONDS);
        const topic = zoomTopic('live', ctx.sessionId);
        const signature = await zoomVideoToken({ config, topic, host: ctx.role === 'host', ttlSeconds: ttl, issuedAt: Math.floor(now.getTime() / 1000) });
        return { credentials: { kind: 'zoom-video', topic, signature, role: ctx.role }, expiresAt: expiry(now, ttl) };
      },
      // The session ends when the host leaves with "end"; nothing to delete.
      async finish() {},
    };
  }
  return null;
}

/** A Meetings pass: the Video SDK, the meeting's host as host (role_type 1), everyone else as a participant (0). */
export async function meetingPass(env: (name: string) => string | undefined, meetingId: string, role: 'host' | 'participant', now = new Date()): Promise<LivePass | null> {
  const config = readZoomVideoConfig(env);
  if (!config) return null;
  const topic = zoomTopic('meeting', meetingId);
  const signature = await zoomVideoToken({ config, topic, host: role === 'host', ttlSeconds: ZOOM_MIN_TTL_SECONDS, issuedAt: Math.floor(now.getTime() / 1000) });
  return { credentials: { kind: 'zoom-video', topic, signature, role }, expiresAt: expiry(now, ZOOM_MIN_TTL_SECONDS) };
}

/** A Zoom meeting link played in the page: an attendee signature (never host), or null when the keys aren't set. */
export async function zoomMeetingPass(env: (name: string) => string | undefined, url: string, now = new Date()): Promise<LivePass | null> {
  const config = readZoomMeetingConfig(env);
  if (!config) return null;
  const link = parseZoomJoinUrl(url);
  if (!link) throw new PassError('That Zoom link can’t be played here.', 400);
  const signature = await zoomMeetingSignature({ config, meetingNumber: link.meetingNumber, ttlSeconds: ZOOM_MIN_TTL_SECONDS, issuedAt: Math.floor(now.getTime() / 1000) });
  return { credentials: { kind: 'zoom-meeting', sdkKey: config.key, signature, meetingNumber: link.meetingNumber, password: link.password }, expiresAt: expiry(now, ZOOM_MIN_TTL_SECONDS) };
}
