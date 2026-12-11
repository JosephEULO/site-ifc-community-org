/**
 * Cloudflare Realtime (Serverless SFU) on the server, for Meetings' video. The app secret stays here; the browser only
 * sends its own offers and answers and gets Cloudflare's back. Each member has two sessions in a meeting: one publishing
 * their camera and microphone, one receiving everyone else (Cloudflare's simpler "separate sessions" pattern, so the two
 * never negotiate at the same time). Plain TypeScript, so the app's test runner checks it with fakes.
 * API: https://developers.cloudflare.com/realtime/sfu/api/
 */
import type { EnvReader } from './keys.ts';

export const REALTIME_API = 'https://rtc.live.cloudflare.com/v1';
export const REALTIME_NOT_CONNECTED = 'Video calls on Cloudflare Realtime aren’t set up yet.';
/** Cloudflare's STUN server, for the browser. */
export const ICE_SERVERS = [{ urls: 'stun:stun.cloudflare.com:3478' }];
/** The track names a member may publish. */
export const TRACK_NAMES = ['audio', 'video'] as const;
export type TrackName = (typeof TRACK_NAMES)[number];

export interface RealtimeConfig { appId: string; appSecret: string }

export function readRealtimeConfig(keys: EnvReader): RealtimeConfig | null {
  const appId = keys('CLOUDFLARE_REALTIME_APP_ID')?.trim();
  const appSecret = keys('CLOUDFLARE_REALTIME_APP_SECRET')?.trim();
  return appId && appSecret && /^[a-f0-9]{32}$/.test(appId) && /^[A-Za-z0-9_-]{32,200}$/.test(appSecret) ? { appId, appSecret } : null;
}

export interface SessionDescription { type: 'offer' | 'answer'; sdp: string }

const SDP_MAX = 100_000;
export function isSessionDescription(v: unknown, type?: 'offer' | 'answer'): v is SessionDescription {
  const d = v as SessionDescription | null;
  return Boolean(d && (d.type === 'offer' || d.type === 'answer') && (!type || d.type === type) && typeof d.sdp === 'string' && d.sdp.length > 10 && d.sdp.length <= SDP_MAX && d.sdp.startsWith('v=0'));
}
export const isSessionId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(v);
export const isMid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(v);

/** One call to Cloudflare's API, with the app secret. */
export function realtimeRequest(config: RealtimeConfig, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): { url: string; init: RequestInit } {
  return {
    url: `${REALTIME_API}/apps/${config.appId}${path}`,
    init: { method, headers: { Authorization: `Bearer ${config.appSecret}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
  };
}

export const newSession = (config: RealtimeConfig) => realtimeRequest(config, 'POST', '/sessions/new');

/** Publish the member's own tracks: their offer, one entry per transceiver. */
export function publishTracks(config: RealtimeConfig, sessionId: string, offer: SessionDescription, tracks: { mid: string; trackName: TrackName }[]) {
  return realtimeRequest(config, 'POST', `/sessions/${sessionId}/tracks/new`, {
    sessionDescription: offer,
    tracks: tracks.map((t) => ({ location: 'local', mid: t.mid, trackName: t.trackName })),
  });
}

/** Receive other members' tracks on the member's receiving session. */
export function pullTracks(config: RealtimeConfig, sessionId: string, remote: { sessionId: string; trackName: TrackName }[]) {
  return realtimeRequest(config, 'POST', `/sessions/${sessionId}/tracks/new`, {
    tracks: remote.map((t) => ({ location: 'remote', sessionId: t.sessionId, trackName: t.trackName })),
  });
}

export const renegotiate = (config: RealtimeConfig, sessionId: string, answer: SessionDescription) =>
  realtimeRequest(config, 'PUT', `/sessions/${sessionId}/renegotiate`, { sessionDescription: answer });

/** Stop receiving (or publishing) these transceivers, without a new offer. */
export const closeTracks = (config: RealtimeConfig, sessionId: string, mids: string[]) =>
  realtimeRequest(config, 'PUT', `/sessions/${sessionId}/tracks/close`, { tracks: mids.map((mid) => ({ mid })), force: true });

/** Cloudflare's answer, cut down to what the browser needs; any error comes back in plain words. */
export interface RealtimeAnswer {
  ok: boolean;
  error?: string;
  sessionId?: string;
  sessionDescription?: SessionDescription;
  requiresImmediateRenegotiation?: boolean;
  tracks?: { mid?: string; trackName?: string; sessionId?: string; error?: string }[];
}

export function readRealtimeAnswer(status: number, body: unknown): RealtimeAnswer {
  const b = (body ?? {}) as Record<string, unknown>;
  if (status === 401 || status === 403) return { ok: false, error: 'Cloudflare turned the Realtime app secret down.' };
  if (status === 404) return { ok: false, error: 'Cloudflare doesn’t know that Realtime app or session.' };
  if (status < 200 || status >= 300 || typeof b.errorCode === 'string') return { ok: false, error: 'The video service didn’t answer as expected. Try again.' };
  const tracks = Array.isArray(b.tracks) ? (b.tracks as Record<string, unknown>[]).map((t) => ({
    mid: typeof t.mid === 'string' ? t.mid : undefined,
    trackName: typeof t.trackName === 'string' ? t.trackName : undefined,
    sessionId: typeof t.sessionId === 'string' ? t.sessionId : undefined,
    error: typeof t.errorCode === 'string' ? 'That video couldn’t be connected.' : undefined,
  })) : undefined;
  return {
    ok: true,
    sessionId: typeof b.sessionId === 'string' ? b.sessionId : undefined,
    sessionDescription: isSessionDescription(b.sessionDescription) ? b.sessionDescription : undefined,
    requiresImmediateRenegotiation: b.requiresImmediateRenegotiation === true,
    tracks,
  };
}

/** "Check connection": a new, unused session proves the app ID and secret (it expires by itself). */
export function describeRealtimeCheck(status: number, body: unknown): { ok: boolean; message: string } {
  const a = readRealtimeAnswer(status, body);
  if (!a.ok) return { ok: false, message: a.error ?? 'The video service didn’t answer as expected. Try again.' };
  return a.sessionId ? { ok: true, message: 'Cloudflare Realtime accepted the app ID and secret.' } : { ok: false, message: 'Cloudflare didn’t answer as expected. Try again.' };
}
