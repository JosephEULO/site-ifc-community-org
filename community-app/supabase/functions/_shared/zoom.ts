/**
 * Zoom, for Live and Meetings (Joey, 2026-11-14). Two different Zoom products, each with its own key and secret:
 *
 *   Video SDK    custom video sessions inside the page: camera Live (host role 1, viewers role 0) and group Meetings
 *                (the meeting's host role 1, everyone else role 0). Keys ZOOM_VIDEO_SDK_KEY and ZOOM_VIDEO_SDK_SECRET.
 *                A session's JWT (HS256): app_key, role_type, tpc (the session name), version 1, iat, exp.
 *   Meeting SDK  plays an ordinary Zoom meeting or webinar inside the page. Members join as attendees only (role 0).
 *                Keys ZOOM_MEETING_SDK_KEY and ZOOM_MEETING_SDK_SECRET. Signature (HS256): appKey, sdkKey, mn, role,
 *                iat, exp, tokenExp. Since 2 March 2026 Zoom only lets an app's attendees join meetings on the app's own
 *                Zoom account without extra tokens, so the meetings must be on that account.
 *
 * Zoom requires a signature to last at least 30 minutes (and at most 48 hours), so 30 minutes is the shortest pass.
 * Signatures are made here, never fetched; nothing here calls Zoom. NOT CONNECTED YET until the keys are saved in Admin,
 * API keys (or set as server secrets): the readers answer null and the live-pass function answers 503.
 * Untested against Zoom itself.
 */

import type { EnvReader } from './keys.ts';

export interface ZoomConfig { key: string; secret: string }

export const ZOOM_VIDEO_NOT_CONNECTED = 'Not connected yet: Zoom (Video SDK).';
export const ZOOM_MEETING_NOT_CONNECTED = 'Not connected yet: Zoom meetings in the page (Meeting SDK).';

/** Zoom's shortest allowed signature life (30 minutes). */
export const ZOOM_MIN_TTL_SECONDS = 1800;

const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const SECRET = /^[A-Za-z0-9_-]{24,128}$/;

function read(env: EnvReader, keyName: string, secretName: string): ZoomConfig | null {
  const key = env(keyName);
  const secret = env(secretName);
  if (!key || !secret || !KEY.test(key) || !SECRET.test(secret)) return null;
  return { key, secret };
}
export const readZoomVideoConfig = (env: EnvReader) => read(env, 'ZOOM_VIDEO_SDK_KEY', 'ZOOM_VIDEO_SDK_SECRET');
export const readZoomMeetingConfig = (env: EnvReader) => read(env, 'ZOOM_MEETING_SDK_KEY', 'ZOOM_MEETING_SDK_SECRET');

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (s: string) => new TextEncoder().encode(s);

/** An HS256 JWT. */
export async function signHs256(payload: Record<string, unknown>, secret: string): Promise<string> {
  const head = b64url(text(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(text(JSON.stringify(payload)));
  const k = await crypto.subtle.importKey('raw', text(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, text(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** One Video SDK session per Live session or meeting. Letters, digits and "-" only, well under Zoom's 200 characters. */
export function zoomTopic(kind: 'live' | 'meeting', id: string): string {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('That session can’t be joined.');
  return `ifc-${kind}-${id}`;
}

export interface VideoTokenInput { config: ZoomConfig; topic: string; host: boolean; ttlSeconds: number; issuedAt: number }

/** A Video SDK session token: host (role_type 1) or participant/viewer (0). */
export function zoomVideoToken(input: VideoTokenInput): Promise<string> {
  const ttl = Math.max(input.ttlSeconds, ZOOM_MIN_TTL_SECONDS);
  return signHs256({
    app_key: input.config.key, role_type: input.host ? 1 : 0, tpc: input.topic, version: 1,
    iat: input.issuedAt, exp: input.issuedAt + ttl,
  }, input.config.secret);
}

export interface MeetingSignatureInput { config: ZoomConfig; meetingNumber: string; ttlSeconds: number; issuedAt: number }

/** A Meeting SDK signature, always as an attendee (role 0): members never host or co-host from the page. */
export function zoomMeetingSignature(input: MeetingSignatureInput): Promise<string> {
  if (!/^[0-9]{9,11}$/.test(input.meetingNumber)) throw new Error('That isn’t a Zoom meeting number.');
  const ttl = Math.max(input.ttlSeconds, ZOOM_MIN_TTL_SECONDS);
  const exp = input.issuedAt + ttl;
  return signHs256({
    appKey: input.config.key, sdkKey: input.config.key, mn: input.meetingNumber, role: 0,
    iat: input.issuedAt, exp, tokenExp: exp,
  }, input.config.secret);
}

/** The meeting number and passcode from a Zoom link as the database stored it (https://…zoom.us/j/<number>?pwd=…). */
export function parseZoomJoinUrl(url: string): { meetingNumber: string; password: string } | null {
  const m = /^https:\/\/([a-z0-9-]{1,40}\.)?zoom\.us\/j\/([0-9]{9,11})(?:\?pwd=([A-Za-z0-9._-]{1,80}))?$/.exec(url);
  return m ? { meetingNumber: m[2]!, password: m[3] ?? '' } : null;
}
