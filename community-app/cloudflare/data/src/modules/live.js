// Live sessions and Meetings: piece 8 of moving the app to Cloudflare. Each route stands in for the Supabase function,
// row rule or trigger named next to it (20261113140000_ai_guide_live.sql, 20261114100000_more_live_providers.sql,
// 20261115180000_live_status.sql, 20261115200000_live_library.sql and 20261117320000_realtime_meetings.sql), with the
// same refusal words, and returns the row shapes supabaseLive.ts already maps.
//
// The three Edge Functions behind Live moved here too, because each is database work plus one call to an outside service:
//   live-pass      POST /live/pass        passes for camera Live (Cloudflare Stream Live, Agora or Zoom) and Zoom Meetings
//   realtime-room  POST /meetings/realtime Meetings' video on Cloudflare Realtime (camera Live's is ./liveRealtime.js)
//   stream-video   POST /stream/video     the Super Admin's videos on Cloudflare Stream
// They answer with the same statuses and bodies ({ error: '…' } on a refusal) as the functions did. Every secret is the
// data service's own environment secret, set by the owner in the Cloudflare dashboard, under the same name the functions
// read (Supabase also looked in Admin, API keys first; on Cloudflare keys live only in the environment, see services.js).
// While a provider's secrets are missing, the route refuses with the function's own "Not connected yet" words and nothing
// is sent anywhere.
import { anyone } from '../policies.js';
import { json, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds, authorCards, canModerateSpace, readablePosts } from '../posts.js';
import { moduleOn, gateOpen } from '../modules.js';
import { seesFullProfile, demoOn } from '../profiles.js';
import { moduleAccessFor, moduleOpen } from './community.js';
import { serviceModuleReady } from './services.js';
import { pushForNotificationStatements } from '../push.js';
import { mustAgree, recordingNews, recordingOver } from './meetingRecording.js';
import { isPicture, screenNews, startScreen, stopScreen, wantedScreen } from './screenShare.js';
import { liveRealtime, stopLiveStream } from './liveRealtime.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const monthKey = () => nowIso().slice(0, 7) + '-01';
const say = (status, body) => json(body, status);

/** The request body as JSON, or null when it can't be read (the functions answered 400 "That request can’t be read."). */
async function bodyOf(request, maxBytes = 16 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try { const d = text ? JSON.parse(text) : {}; return d && typeof d === 'object' && !Array.isArray(d) ? d : null; } catch { return null; }
}

/** The data service's own secrets, by the names the Edge Functions read. Values never leave this file. */
const keysOf = (env) => (name) => { const v = env[name]; return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined; };

// Outside services: ported from supabase/functions/_shared (stream.ts, cloudflareLive.ts, agora.ts, zoom.ts, realtime.ts,
// livePass.ts). Plain Web APIs; every request goes through fetch, which the tests answer with a stand-in. ----------------

const CF_API = 'https://api.cloudflare.com/client/v4';
const STREAM_NOT_CONNECTED = 'Not connected yet: Cloudflare Stream';
const STREAM_UID = /^[a-f0-9]{32}$/;
const MAX_DURATION_SECONDS = 4 * 60 * 60;
/** Replays are capped at four hours, like the Super Admin's uploads. */
const REPLAY_MAX_SECONDS = 4 * 60 * 60;

/** stream.ts readStreamConfig: the Stream settings, or null while any is missing (not connected yet). */
function readStreamConfig(keys) {
  const accountId = keys('CLOUDFLARE_ACCOUNT_ID');
  const apiToken = keys('CLOUDFLARE_STREAM_API_TOKEN');
  const keyId = keys('CLOUDFLARE_STREAM_KEY_ID');
  const keyJwkBase64 = keys('CLOUDFLARE_STREAM_KEY_JWK');
  const customerCode = keys('CLOUDFLARE_STREAM_CUSTOMER_CODE');
  if (!accountId || !apiToken || !keyId || !keyJwkBase64 || !customerCode) return null;
  if (!/^[a-f0-9]{32}$/.test(accountId) || !/^[a-z0-9]{6,64}$/.test(customerCode)) return null;
  return { accountId, apiToken, keyId, keyJwkBase64, customerCode };
}

/** stream.ts directUploadRequest: a one-time upload address (Stream "direct creator upload"), signed playback only. */
function directUploadRequest(config, input) {
  const title = String(input.title).trim().slice(0, 120);
  const maxDurationSeconds = Math.min(Math.max(1, Math.round(Number(input.maxDurationSeconds ?? MAX_DURATION_SECONDS) || MAX_DURATION_SECONDS)), MAX_DURATION_SECONDS);
  const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  return {
    url: `${CF_API}/accounts/${config.accountId}/stream/direct_upload`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxDurationSeconds, requireSignedURLs: true, creator: input.creatorId, expiry, meta: { name: title } }),
    },
  };
}

function parseDirectUpload(j) {
  const r = j?.result;
  if (!j?.success || typeof r?.uid !== 'string' || typeof r.uploadURL !== 'string') return null;
  if (!STREAM_UID.test(r.uid) || !/^https:\/\/upload\.(videodelivery\.net|cloudflarestream\.com)\//.test(r.uploadURL)) return null;
  return { uid: r.uid, uploadUrl: r.uploadURL };
}

const b64url = (bytes) => { let s = ''; for (const c of bytes) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const textBytes = (s) => new TextEncoder().encode(s);

/** stream.ts signPlaybackToken: an RS256 token for one video, signed with the Stream signing key. */
async function signPlaybackToken(config, uid, seconds = 3600) {
  if (!STREAM_UID.test(uid)) throw new Error('That video can’t be played.');
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.min(Math.max(60, seconds), 24 * 3600);
  const jwk = JSON.parse(atob(config.keyJwkBase64));
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = b64url(textBytes(JSON.stringify({ alg: 'RS256', kid: config.keyId })));
  const body = b64url(textBytes(JSON.stringify({ sub: uid, kid: config.keyId, exp, nbf: now - 30 })));
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, textBytes(`${head}.${body}`)));
  return { token: `${head}.${body}.${b64url(signature)}`, expiresAt: exp * 1000 };
}

function playbackUrls(customerCode, token, thumbnailSeconds = 0) {
  const base = `https://customer-${customerCode}.cloudflarestream.com/${token}`;
  return { iframe: `${base}/iframe`, hls: `${base}/manifest/video.m3u8`, thumbnail: `${base}/thumbnails/thumbnail.jpg?time=${Math.max(0, Math.round(thumbnailSeconds))}s&height=720` };
}

const MAX_CAPTION_BYTES = 1024 * 1024;
/** stream.ts captionProblem */
function captionProblem(language, text) {
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) return 'Choose the captions’ language (for example en or es).';
  if (textBytes(text).length > MAX_CAPTION_BYTES) return 'Caption files can be up to 1 MB.';
  if (!/^﻿?WEBVTT(?:[ \t].*)?(?:\r?\n|$)/.test(text)) return 'Captions must be a WebVTT (.vtt) file.';
  return null;
}

function captionUploadRequest(config, uid, language, text) {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/vtt' }), `${language}.vtt`);
  return { url: `${CF_API}/accounts/${config.accountId}/stream/${uid}/captions/${language}`, init: { method: 'PUT', headers: { Authorization: `Bearer ${config.apiToken}` }, body: form } };
}

// Cloudflare Stream Live (cloudflareLive.ts) ---------------------------------------------------------------------------

function createLiveInputRequest(config, input) {
  const origins = String(input.appOrigin ?? '').split(',').map((o) => o.trim().replace(/^https?:\/\//, '')).filter((o) => /^[a-z0-9.-]+(:[0-9]+)?$/i.test(o));
  return {
    url: `${CF_API}/accounts/${config.accountId}/stream/live_inputs`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        meta: { name: `IFC Live: ${String(input.title).trim().slice(0, 80)}`, session: input.sessionId },
        recording: { mode: 'off', requireSignedURLs: true, ...(origins.length ? { allowedOrigins: origins } : {}) },
      }),
    },
  };
}
const liveInputRequest = (config, uid, method) => {
  if (!STREAM_UID.test(uid)) throw new Error('That stream can’t be found.');
  return { url: `${CF_API}/accounts/${config.accountId}/stream/live_inputs/${uid}`, init: { method, headers: { Authorization: `Bearer ${config.apiToken}` } } };
};

function parseLiveInput(j, customerCode) {
  if (!j?.success || typeof j.result?.uid !== 'string' || !STREAM_UID.test(j.result.uid)) return null;
  const whip = j.result.webRTC?.url;
  if (typeof whip !== 'string') return null;
  const host = `https://customer-${customerCode}.cloudflarestream.com/`;
  if (!whip.startsWith(host) || !/^[A-Za-z0-9_-]{16,200}\/webRTC\/publish$/.test(whip.slice(host.length))) return null;
  return { uid: j.result.uid, whipUrl: whip };
}

// Agora (agora.ts): AccessToken2 ("007") RTC tokens, made here, never fetched -------------------------------------------

const AGORA_NOT_CONNECTED = 'Not connected yet: Agora (camera Live).';
const HEX32 = /^[0-9a-fA-F]{32}$/;
function readAgoraConfig(keys) {
  const appId = keys('AGORA_APP_ID');
  const appCertificate = keys('AGORA_APP_CERTIFICATE');
  return appId && appCertificate && HEX32.test(appId) && HEX32.test(appCertificate) ? { appId, appCertificate } : null;
}
function agoraChannel(sessionId) {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw new Error('That session can’t be joined.');
  return `ifc-${sessionId}`;
}
class Packer {
  constructor() { this.parts = []; }
  u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.parts.push(b); return this; }
  u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.parts.push(b); return this; }
  bytes(b) { this.u16(b.length); this.parts.push(b); return this; }
  str(s) { return this.bytes(textBytes(s)); }
  raw(b) { this.parts.push(b); return this; }
  done() {
    const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}
async function hmac(key, message) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, message));
}
async function zlibDeflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const toBase64 = (b) => { let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); };

/** agora.ts buildRtcToken: host may join and publish audio, video and data; a viewer may only join. */
async function buildRtcToken({ config, channel, uid, role, ttlSeconds }) {
  const ttl = Math.min(Math.max(60, Math.round(ttlSeconds)), 24 * 3600);
  const issuedAt = Math.floor(Date.now() / 1000);
  const salt = 1 + Math.floor(Math.random() * 99999999);
  const privileges = role === 'host' ? [[1, ttl], [2, ttl], [3, ttl], [4, ttl]] : [[1, ttl]];
  const p = new Packer().str(config.appId).u32(issuedAt).u32(ttl).u32(salt).u16(1).u16(1).u16(privileges.length);
  for (const [k, v] of privileges) p.u16(k).u32(v);
  const info = p.str(channel).str(String(uid)).done();
  let signing = await hmac(new Packer().u32(issuedAt).done(), textBytes(config.appCertificate));
  signing = await hmac(new Packer().u32(salt).done(), signing);
  const signature = await hmac(signing, info);
  return `007${toBase64(await zlibDeflate(new Packer().bytes(signature).raw(info).done()))}`;
}

// Zoom (zoom.ts): Video SDK tokens and Meeting SDK signatures (HS256), made here -----------------------------------------

const ZOOM_VIDEO_NOT_CONNECTED = 'Not connected yet: Zoom (Video SDK).';
const ZOOM_MEETING_NOT_CONNECTED = 'Not connected yet: Zoom meetings in the page (Meeting SDK).';
const ZOOM_MIN_TTL_SECONDS = 1800;
function readZoom(keys, keyName, secretName) {
  const key = keys(keyName);
  const secret = keys(secretName);
  return key && secret && /^[A-Za-z0-9_-]{16,64}$/.test(key) && /^[A-Za-z0-9_-]{24,128}$/.test(secret) ? { key, secret } : null;
}
const readZoomVideoConfig = (keys) => readZoom(keys, 'ZOOM_VIDEO_SDK_KEY', 'ZOOM_VIDEO_SDK_SECRET');
const readZoomMeetingConfig = (keys) => readZoom(keys, 'ZOOM_MEETING_SDK_KEY', 'ZOOM_MEETING_SDK_SECRET');
async function signHs256(payload, secret) {
  const head = b64url(textBytes(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(textBytes(JSON.stringify(payload)));
  const sig = await hmac(textBytes(secret), textBytes(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}
function zoomTopic(kind, id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('That session can’t be joined.');
  return `ifc-${kind}-${id}`;
}
const zoomVideoToken = ({ config, topic, host, ttlSeconds, issuedAt }) => {
  const ttl = Math.max(ttlSeconds, ZOOM_MIN_TTL_SECONDS);
  return signHs256({ app_key: config.key, role_type: host ? 1 : 0, tpc: topic, version: 1, iat: issuedAt, exp: issuedAt + ttl }, config.secret);
};
const zoomMeetingSignature = ({ config, meetingNumber, ttlSeconds, issuedAt }) => {
  const exp = issuedAt + Math.max(ttlSeconds, ZOOM_MIN_TTL_SECONDS);
  return signHs256({ appKey: config.key, sdkKey: config.key, mn: meetingNumber, role: 0, iat: issuedAt, exp, tokenExp: exp }, config.secret);
};
function parseZoomJoinUrl(url) {
  const m = /^https:\/\/([a-z0-9-]{1,40}\.)?zoom\.us\/j\/([0-9]{9,11})(?:\?pwd=([A-Za-z0-9._-]{1,80}))?$/.exec(url);
  return m ? { meetingNumber: m[2], password: m[3] ?? '' } : null;
}

// Passes (livePass.ts) ---------------------------------------------------------------------------------------------------

const CAMERA_PROVIDERS = ['cloudflare_stream', 'cloudflare_realtime', 'agora', 'zoom'];
const NOT_CONNECTED_BY_PROVIDER = { cloudflare_stream: 'Not connected yet: Cloudflare Stream Live (camera Live).', cloudflare_realtime: 'Not connected yet: Cloudflare Realtime (camera Live).', agora: AGORA_NOT_CONNECTED, zoom: ZOOM_VIDEO_NOT_CONNECTED };
/** Passes last 10 minutes at most; the player asks again while the session runs. */
const PASS_TTL_SECONDS = 600;
class PassError extends Error { constructor(message, status) { super(message); this.status = status; } }
const expiry = (seconds) => new Date(Date.now() + seconds * 1000).toISOString();

/** livePass.ts readLiveProvider: the provider for a session, or null while its secrets aren't all set. */
function readLiveProvider(name, keys) {
  if (name === 'cloudflare_stream') {
    const config = readStreamConfig(keys);
    if (!config) return null;
    return {
      name,
      async issuePass(ctx) {
        const saved = await ctx.store.get();
        if (ctx.role === 'viewer') {
          if (!saved?.inputUid) throw new PassError('The host hasn’t started the camera yet. Try again in a moment.', 409);
          const { token } = await signPlaybackToken(config, saved.inputUid, ctx.ttlSeconds);
          return { credentials: { kind: 'whep', whepUrl: `https://customer-${config.customerCode}.cloudflarestream.com/${token}/webRTC/play` }, expiresAt: expiry(ctx.ttlSeconds) };
        }
        const request = saved?.inputUid ? liveInputRequest(config, saved.inputUid, 'GET') : createLiveInputRequest(config, { sessionId: ctx.sessionId, title: ctx.title, appOrigin: ctx.appOrigin });
        const input = parseLiveInput(await (await fetch(request.url, request.init)).json().catch(() => null), config.customerCode);
        if (!input) throw new PassError('Cloudflare Stream didn’t give a broadcast address. Try again.', 502);
        if (!saved?.inputUid) await ctx.store.save({ inputUid: input.uid });
        return { credentials: { kind: 'whip', whipUrl: input.whipUrl }, expiresAt: expiry(ctx.ttlSeconds) };
      },
      async finish(ctx) {
        const saved = await ctx.store.get();
        if (!saved?.inputUid) return;
        const request = liveInputRequest(config, saved.inputUid, 'DELETE');
        await fetch(request.url, request.init);
      },
    };
  }
  if (name === 'cloudflare_realtime') {
    if (!readRealtimeConfig(keys)) return null;
    return {
      name,
      // Nothing secret here: every step of the video goes through POST /live/realtime, which checks who is asking.
      // replay: the host's browser records only where there is somewhere to keep it (Cloudflare Stream).
      async issuePass(ctx) {
        return { credentials: { kind: 'realtime', sessionId: ctx.sessionId, role: ctx.role, replay: readStreamConfig(keys) !== null }, expiresAt: expiry(ctx.ttlSeconds) };
      },
      async finish() {},
    };
  }
  if (name === 'agora') {
    const config = readAgoraConfig(keys);
    if (!config) return null;
    return {
      name,
      async issuePass(ctx) {
        const channel = agoraChannel(ctx.sessionId);
        const uid = 1 + Math.floor(Math.random() * 0xfffffffe);
        const token = await buildRtcToken({ config, channel, uid, role: ctx.role, ttlSeconds: ctx.ttlSeconds });
        return { credentials: { kind: 'agora', appId: config.appId, channel, uid: String(uid), token, clientRole: ctx.role === 'host' ? 'host' : 'audience' }, expiresAt: expiry(ctx.ttlSeconds) };
      },
      async finish() {},
    };
  }
  if (name === 'zoom') {
    const config = readZoomVideoConfig(keys);
    if (!config) return null;
    return {
      name,
      async issuePass(ctx) {
        const ttl = Math.max(ctx.ttlSeconds, ZOOM_MIN_TTL_SECONDS);
        const topic = zoomTopic('live', ctx.sessionId);
        const signature = await zoomVideoToken({ config, topic, host: ctx.role === 'host', ttlSeconds: ttl, issuedAt: Math.floor(Date.now() / 1000) });
        return { credentials: { kind: 'zoom-video', topic, signature, role: ctx.role }, expiresAt: expiry(ttl) };
      },
      async finish() {},
    };
  }
  return null;
}

/**
 * Whether Live from the camera can really start now: switched on by the Super Admin, and the chosen provider has all its
 * keys on this Worker (the Other provider is a pasted link and needs none). Only yes or no ever leaves the server.
 */
const cameraReady = async (env, l) => l.camera_on === 1 && (l.camera_provider === 'other' || (Boolean(readLiveProvider(l.camera_provider, keysOf(env))) && (await providerOn(env, l.camera_provider))));
/** Cloudflare Realtime also needs its module (realtime_video) switched on, as Meetings and calls do. */
const providerOn = async (env, name) => name !== 'cloudflare_realtime' || realtimeModuleOn(env);

/** livePass.ts meetingPass: the Video SDK, the meeting's host as host, everyone else as a participant. */
async function meetingPass(keys, meetingId, role) {
  const config = readZoomVideoConfig(keys);
  if (!config) return null;
  const topic = zoomTopic('meeting', meetingId);
  const signature = await zoomVideoToken({ config, topic, host: role === 'host', ttlSeconds: ZOOM_MIN_TTL_SECONDS, issuedAt: Math.floor(Date.now() / 1000) });
  return { credentials: { kind: 'zoom-video', topic, signature, role }, expiresAt: expiry(ZOOM_MIN_TTL_SECONDS) };
}

/** livePass.ts zoomMeetingPass: an attendee signature for a Zoom meeting link played in the page. */
async function zoomMeetingPass(keys, url) {
  const config = readZoomMeetingConfig(keys);
  if (!config) return null;
  const link = parseZoomJoinUrl(url);
  if (!link) throw new PassError('That Zoom link can’t be played here.', 400);
  const signature = await zoomMeetingSignature({ config, meetingNumber: link.meetingNumber, ttlSeconds: ZOOM_MIN_TTL_SECONDS, issuedAt: Math.floor(Date.now() / 1000) });
  return { credentials: { kind: 'zoom-meeting', sdkKey: config.key, signature, meetingNumber: link.meetingNumber, password: link.password }, expiresAt: expiry(ZOOM_MIN_TTL_SECONDS) };
}

// Cloudflare Realtime (realtime.ts) --------------------------------------------------------------------------------------

const REALTIME_API = 'https://rtc.live.cloudflare.com/v1';
const REALTIME_NOT_CONNECTED = 'Video calls on Cloudflare Realtime aren’t set up yet.';
const ICE_SERVERS = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const TRACK_NAMES = ['audio', 'video'];
const CAP_NOTE = 'This month’s video allowance is used up. Meetings can start again next month, or the Super Admin can raise the cap in Admin, Live.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function readRealtimeConfig(keys) {
  const appId = keys('CLOUDFLARE_REALTIME_APP_ID');
  const appSecret = keys('CLOUDFLARE_REALTIME_APP_SECRET');
  return appId && appSecret && /^[a-f0-9]{32}$/.test(appId) && /^[A-Za-z0-9_-]{32,200}$/.test(appSecret) ? { appId, appSecret } : null;
}
const isTrackName = (v) => typeof v === 'string' && TRACK_NAMES.includes(v);
const isMid = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(v);
function isSessionDescription(v, type) {
  return Boolean(v && (v.type === 'offer' || v.type === 'answer') && (!type || v.type === type) && typeof v.sdp === 'string' && v.sdp.length > 10 && v.sdp.length <= 100_000 && v.sdp.startsWith('v=0'));
}
const realtimeRequest = (config, method, path, body) => ({
  url: `${REALTIME_API}/apps/${config.appId}${path}`,
  init: { method, headers: { Authorization: `Bearer ${config.appSecret}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
});
const newSession = (config) => realtimeRequest(config, 'POST', '/sessions/new');
/** What a session is connected to (its tracks and their mids). */
const readSession = (config, sessionId) => realtimeRequest(config, 'GET', `/sessions/${sessionId}`);
const publishTracks = (config, sessionId, offer, tracks) => realtimeRequest(config, 'POST', `/sessions/${sessionId}/tracks/new`,
  { sessionDescription: offer, tracks: tracks.map((t) => ({ location: 'local', mid: t.mid, trackName: t.trackName })) });
const pullTracks = (config, sessionId, remote) => realtimeRequest(config, 'POST', `/sessions/${sessionId}/tracks/new`,
  { tracks: remote.map((t) => ({ location: 'remote', sessionId: t.sessionId, trackName: t.trackName })) });
const renegotiate = (config, sessionId, answer) => realtimeRequest(config, 'PUT', `/sessions/${sessionId}/renegotiate`, { sessionDescription: answer });
const closeTracks = (config, sessionId, mids) => realtimeRequest(config, 'PUT', `/sessions/${sessionId}/tracks/close`, { tracks: mids.map((mid) => ({ mid })), force: true });

function readRealtimeAnswer(status, body) {
  const b = body ?? {};
  if (status === 401 || status === 403) return { ok: false, error: 'Cloudflare turned the Realtime app secret down.' };
  if (status === 404) return { ok: false, error: 'Cloudflare doesn’t know that Realtime app or session.' };
  if (status < 200 || status >= 300 || typeof b.errorCode === 'string') return { ok: false, error: 'The video service didn’t answer as expected. Try again.' };
  const tracks = Array.isArray(b.tracks) ? b.tracks.map((t) => ({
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
async function callRealtime(r) {
  try {
    const res = await fetch(r.url, r.init);
    return readRealtimeAnswer(res.status, await res.json().catch(() => null));
  } catch {
    return { ok: false, error: 'The video service couldn’t be reached. Try again.' };
  }
}

// The Live rules -----------------------------------------------------------------------------------------------------------

/** private.live_on: a missing row means on. */
const liveOn = (env) => moduleOn(env, 'live');

const SETTINGS_DEFAULTS = { camera_hosts: 'same_as_embedded', camera_provider: 'cloudflare_stream', camera_on: 0, monthly_minute_ceiling: 10000, warn_at_percent: 80,
  replay_retention_days: null, meetings_on: 0, meeting_participant_cap: 10, meeting_provider: 'zoom', realtime_monthly_gb_cap: 800, realtime_warn_percent: 80, realtime_gb_per_stream_hour: 0.6,
  live_monthly_gb_cap: 400, live_viewer_limit: 100 };
/** public.live_settings, its one row (the defaults if the row hasn't been copied over yet). */
const settingsOf = async (env) => ({ ...SETTINGS_DEFAULTS, ...((await env.DB.prepare('select * from live_settings order by id desc limit 1').first()) ?? {}) });

/** private.is_active_member and private.is_ai_account, for the reader. */
const activePerson = (v) => v.signedIn && !v.gone;
/** private.space_visibility_of: the visibility of a Space that isn't trashed. */
const spaceOf = (env, id) => (isId(id) ? env.DB.prepare('select id, name, slug, visibility, is_demo, trashed_at from spaces where id = ?1 and trashed_at is null').bind(id).first() : null);
/** private.can_see_space (as Supabase had it: private Spaces for their members and the Super Admin, no demo rule). */
async function canSeeSpace(env, v, space) {
  if (!space) return false;
  if (space.visibility !== 'private') return true;
  return v.superAdmin || (v.signedIn && Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space.id, v.id).first()));
}

/** private.can_go_live(space, kind) */
async function canGoLive(env, v, spaceId, kind, settings) {
  if (!activePerson(v) || v.isAi || !(await liveOn(env)) || !(await spaceOf(env, spaceId))) return false;
  if (kind === 'camera') {
    const l = settings ?? (await settingsOf(env));
    if (l.camera_hosts === 'super_admin') return v.superAdmin;
    if (l.camera_hosts === 'moderators') return v.staff;
  }
  return canModerateSpace(v, spaceId);
}

/** private.can_watch_live(session): signed in, Live's tier, able to see the Space, never an AI account. */
async function canWatchLive(env, v, sessionId) {
  if (!v.signedIn || v.isAi || !isId(sessionId) || !(await liveOn(env))) return false;
  if ((await moduleAccessFor(env, v, 'live')) !== 'full') return false;
  const s = await env.DB.prepare('select space_id from live_sessions where id = ?1').bind(sessionId).first();
  return Boolean(s) && canSeeSpace(env, v, await spaceOf(env, s.space_id));
}

/** private.live_link: the fixed list of sites, and the link each one is rebuilt to. [kind, provider, url] or null. */
export function liveLink(raw) {
  const u = String(raw ?? '').replace(/^ +| +$/g, '');
  if (!/^https?:\/\//i.test(u) || /\s/.test(u) || /^https?:\/\/[^/]*@/i.test(u)) return null;
  let m;
  if ((m = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/i.exec(u))) return ['embed', 'youtube', `https://www.youtube.com/watch?v=${m[1]}`];
  if ((m = /^https?:\/\/(?:www\.)?vimeo\.com\/event\/([0-9]{4,12})\/?(?:[?#].*)?$/i.exec(u))) return ['embed', 'vimeo', `https://vimeo.com/event/${m[1]}`];
  if ((m = /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?([0-9]{5,12})(?:\/([0-9a-f]{6,20}))?\/?(?:[?#].*)?$/i.exec(u))) return ['embed', 'vimeo', `https://vimeo.com/${m[1]}${m[2] ? '/' + m[2] : ''}`];
  if ((m = /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/([A-Za-z0-9.]{1,80})\/videos\/(?:[^/]+\/)?([0-9]{5,25})\/?(?:[?#].*)?$/i.exec(u))) return ['embed', 'facebook', `https://www.facebook.com/${m[1]}/videos/${m[2]}/`];
  if ((m = /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/watch\/(?:live\/)?\?(?:.*&)?v=([0-9]{5,25})(?:[&#].*)?$/i.exec(u))) return ['embed', 'facebook', `https://www.facebook.com/watch/?v=${m[1]}`];
  if ((m = /^https?:\/\/(?:www\.|m\.)?twitch\.tv\/videos\/([0-9]{5,15})\/?(?:[?#].*)?$/i.exec(u))) return ['embed', 'twitch', `https://www.twitch.tv/videos/${m[1]}`];
  m = /^https?:\/\/(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]{4,25})\/?(?:[?#].*)?$/i.exec(u);
  if (m && !['videos', 'directory', 'settings', 'search', 'login', 'signup'].includes(m[1].toLowerCase())) return ['embed', 'twitch', `https://www.twitch.tv/${m[1].toLowerCase()}`];
  if ((m = /^https?:\/\/(?:www\.)?streamyard\.com\/(?:watch\/)?([A-Za-z0-9]{8,20})\/?(?:[?#].*)?$/i.exec(u))) return ['embed', 'streamyard', `https://streamyard.com/watch/${m[1]}`];
  if ((m = /^https?:\/\/([a-z0-9-]{1,40}\.)?zoom\.us\/(?:j|w|my)\/([0-9]{9,11})(?:\?(?:.*&)?pwd=([A-Za-z0-9._-]{1,80}))?(?:[&#].*)?$/i.exec(u))) {
    return ['join', 'zoom', `https://${(m[1] ?? '').toLowerCase()}zoom.us/j/${m[2]}${m[3] ? '?pwd=' + m[3] : ''}`];
  }
  if ((m = /^https?:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?(?:[?#].*)?$/i.exec(u))) return ['join', 'meet', `https://meet.google.com/${m[1].toLowerCase()}`];
  if ((m = /^https?:\/\/(?:www\.)?riverside\.(fm|com)\/studio\/([A-Za-z0-9-]{3,80})\/?(?:\?(?:.*&)?t=([A-Za-z0-9]{6,60}))?(?:[&#].*)?$/i.exec(u))) {
    return ['join', 'riverside', `https://riverside.${m[1].toLowerCase()}/studio/${m[2]}${m[3] ? '?t=' + m[3] : ''}`];
  }
  return null;
}

/** private.other_live_link: any https link (HLS and video files play in the page; anything else is a join link). */
export function otherLiveLink(raw) {
  const u = String(raw ?? '').replace(/^ +| +$/g, '');
  if (chars(u) > 500 || !/^https:\/\/([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(:[0-9]{2,5})?(\/[^\s\p{Cc}<>"'`\\]*)?$/u.test(u)) return null;
  const path = u.split('#')[0].split('?')[0].toLowerCase();
  if (/\.m3u8$/.test(path)) return ['embed', 'hls', u];
  if (/\.(mp4|webm|m4v|mov)$/.test(path)) return ['embed', 'video', u];
  return ['join', 'other', u];
}

/** private.camera_minutes_this_month */
const cameraMinutesThisMonth = async (env) => (await env.DB.prepare('select minutes from camera_minutes where month = ?1').bind(monthKey()).first())?.minutes ?? 0;
const addCameraMinutes = (env, mins) => env.DB.prepare(`insert into camera_minutes (month, minutes) values (?1, ?2)
  on conflict (month) do update set minutes = camera_minutes.minutes + excluded.minutes`).bind(monthKey(), mins);

const minutesBetween = (fromIso, toMs) => Math.max(1, Math.ceil((toMs - Date.parse(fromIso)) / 60e3));
const NEW_YORK_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
const RECORDING_KEPT = ['youtube', 'vimeo', 'facebook', 'twitch'];

/**
 * private.save_live_to_library, as statements for the caller's batch: an ended session becomes a resource in the library
 * ("Replay: …", category live-replays) with one version linking to its page, so the replay keeps its chat and questions.
 * `s` is the session as it will be after the caller's own updates (status ended, minutes, replay_url). Returns the new
 * resource's id (or the existing one, or null) and the statements. The resources switch's guard and audit line (the
 * module_switch_guard and resources_audit triggers on resources) apply, as they did on Supabase.
 */
async function libraryStatements(env, v, s, link) {
  if (s.status !== 'ended') return { id: null, out: [] };
  if (s.resource_id && (await env.DB.prepare('select 1 from resources where id = ?1').bind(s.resource_id).first())) return { id: s.resource_id, out: [] };
  const out = [];
  let replayUrl = link?.replay_url ?? null;
  // These platforms keep the recording at the stream's own address.
  if (link && replayUrl == null && link.url != null && s.kind === 'embed' && RECORDING_KEPT.includes(s.provider)) {
    replayUrl = link.url;
    out.push(env.DB.prepare('update live_session_links set replay_url = url where session_id = ?1 and replay_url is null and url is not null').bind(s.id));
  }
  const site = (await env.DB.prepare('select site_url from guide_settings limit 1').first())?.site_url ?? null;
  const target = typeof site === 'string' && /^https:\/\//.test(site) ? `${site}/live/${s.id}` : replayUrl;
  if (target == null) return { id: null, out };
  // module_switch_guard on resources and resource_versions: a switched-off library takes nothing new, except from moderators.
  if (v && !(await moduleOpen(env, v, 'resources'))) refuse('The resource library is switched off right now.');
  const n = await env.DB.prepare(`select sum(case when kind = 'chat' and hidden_at is null then 1 else 0 end) as chat,
    sum(case when kind = 'question' and hidden_at is null then 1 else 0 end) as questions from live_messages where session_id = ?1`).bind(s.id).first();
  const nChat = Number(n?.chat ?? 0);
  const nQuestions = Number(n?.questions ?? 0);
  const intro = btrim(s.description) === '' ? null : btrim(s.description);
  const line = `Live on ${NEW_YORK_DAY.format(new Date(s.started_at))}, ${s.minutes ?? 1} min. ${nChat} chat ${nChat === 1 ? 'message' : 'messages'} and ${nQuestions} ${nQuestions === 1 ? 'question' : 'questions'}, kept with the replay.`;
  const id = crypto.randomUUID();
  const now = nowIso();
  const title = left(`Replay: ${s.title}`, 120);
  out.push(
    env.DB.prepare(`insert into resources (id, title, description, category_id, created_by, space_id, current_version, created_at, updated_at)
      values (?1, ?2, ?3, 'live-replays', ?4, ?5, 1, ?6, ?6)`).bind(id, title, left([intro, line].filter((x) => x != null).join('\n\n'), 1000), s.host_id ?? null, s.space_id, now),
    env.DB.prepare(`insert into resource_versions (resource_id, version, link_url, note, created_by, created_at)
      values (?1, 1, ?2, 'Live replay with its chat and questions', ?3, ?4)`).bind(id, target, s.host_id ?? null, now),
    env.DB.prepare('update live_sessions set resource_id = ?2 where id = ?1').bind(s.id, id),
  );
  // private.audit_resource: only when someone signed in caused it.
  if (v?.signedIn) out.push(auditStatement(env, v.id, 'content', `Added the resource ${title}`));
  return { id, out };
}

/** private.end_stale_live_sessions: sessions whose host stopped checking in (90 seconds for the camera, 4 hours for links). */
async function endStaleSessions(env, v) {
  const nowMs = Date.now();
  const { results } = await env.DB.prepare(`select s.*, l.url as link_url, l.replay_url as link_replay, (l.session_id is not null) as has_link
    from live_sessions s left join live_session_links l on l.session_id = s.id
    where s.status = 'live' and s.last_seen_at < case when s.kind = 'camera' then ?1 else ?2 end`).bind(ago(90e3), ago(4 * 3600e3)).all();
  if (!results.length) return 0;
  const out = [];
  for (const r of results) {
    const endedMs = Math.min(nowMs, Date.parse(r.last_seen_at) + (r.kind === 'camera' ? 90e3 : 4 * 3600e3));
    const endedAt = new Date(endedMs).toISOString();
    const mins = minutesBetween(r.started_at, endedMs);
    out.push(env.DB.prepare("update live_sessions set status = 'ended', ended_at = ?2, minutes = ?3 where id = ?1 and status = 'live'").bind(r.id, endedAt, mins));
    if (r.kind === 'camera') out.push(addCameraMinutes(env, mins));
    const lib = await libraryStatements(env, v, { ...r, status: 'ended', ended_at: endedAt, minutes: mins }, r.has_link ? { url: r.link_url, replay_url: r.link_replay } : null);
    out.push(...lib.out);
  }
  await env.DB.batch(out);
  for (const r of results) if (r.provider === 'cloudflare_realtime') await stopLiveStream(env, r.id);
  return results.length;
}

// Reading sessions (the row rules on live_sessions and live_session_links) -----------------------------------------------

const cardOf = (c) => (c ? { id: c.id, handle: c.handle, display_name: c.display_name, avatar: c.avatar, is_ai: c.is_ai, ai_tag: c.ai_tag } : null);

/** "members see Live sessions in Spaces they can see" as SQL over s (live_sessions) and sp (spaces); ?1 is the reader. */
const sessionSeenSql = (v) => `sp.trashed_at is null and (sp.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1
  or exists (select 1 from space_members m where m.space_id = sp.id and m.profile_id = ?1))`;

/** Sessions in the SessionRow shape supabaseLive.ts maps: the Space, the host's card, and the link for watchers only. */
async function sessionRows(env, v, where, binds, tail) {
  if (!v.signedIn || !(await liveOn(env))) return [];
  const { results } = await env.DB.prepare(`select s.*, sp.name as space_name, sp.slug as space_slug, sp.is_demo as space_demo
    from live_sessions s join spaces sp on sp.id = s.space_id where ${sessionSeenSql(v)} and ${where} ${tail}`).bind(v.id, ...binds).all();
  if (!results.length) return [];
  // "watchers read the link": can_watch_live, the same for every session the reader can see.
  const watches = !v.isAi && (await moduleAccessFor(env, v, 'live')) === 'full';
  const links = watches ? new Map((await byIds(env, 'select session_id, url, replay_url from live_session_links where session_id in ({ids})', results.map((r) => r.id))).map((l) => [l.session_id, l])) : new Map();
  const hosts = await authorCards(env, v, results.map((r) => r.host_id));
  return results.map((r) => {
    const l = links.get(r.id);
    return {
      id: r.id, event_id: r.event_id ?? null, kind: r.kind, provider: r.provider, title: r.title, description: r.description, status: r.status,
      started_at: r.started_at, ended_at: r.ended_at, resource_id: r.resource_id,
      // The spaces row rule hides demo Spaces while Demo content is off; the session then shows "A Space".
      space: r.space_demo === 1 && !v.demo ? null : { id: r.space_id, name: r.space_name, slug: r.space_slug },
      host: cardOf(hosts.get(r.host_id)),
      links: l ? { url: l.url, replay_url: l.replay_url } : null,
    };
  });
}

/** live_sessions where status = 'live', newest first, 20 at most (liveNow). */
async function liveNowRoute({ env, actor }) {
  const v = await viewerOf(env, actor);
  return json(await sessionRows(env, v, "s.status = 'live'", [], 'order by s.started_at desc limit 20'));
}

/** A Space's sessions, newest first, 10 at most (spaceSessions). */
async function spaceSessionsRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json(await sessionRows(env, v, 's.space_id = ?2', [params.id], 'order by s.started_at desc limit 10'));
}

/** One session, or null (getSession). */
async function sessionRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json((await sessionRows(env, v, 's.id = ?2', [params.id], 'limit 1'))[0] ?? null);
}

/** public.live_access(space) */
async function liveAccessRoute({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const space = url.searchParams.get('space') || null;
  const l = await settingsOf(env);
  const on = await liveOn(env);
  return json({
    watch: v.signedIn && on && (await moduleAccessFor(env, v, 'live')) === 'full',
    goLive: space != null && (await canGoLive(env, v, space, 'embed', l)),
    goLiveCamera: space != null && (await canGoLive(env, v, space, 'camera', l)),
    cameraConnected: await cameraReady(env, l),
    cameraAtCap: l.camera_provider === 'cloudflare_realtime' && (await liveCapReached(env, l)),
    cameraProvider: l.camera_provider,
    cameraMinutesLeft: Math.max(l.monthly_minute_ceiling - (await cameraMinutesThisMonth(env)), 0),
  });
}

/** public.live_status: ends stale sessions first, then lists the live ones the reader may see (security invoker). */
async function liveStatusRoute({ env, actor }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    await endStaleSessions(env, v);
    if (!v.signedIn || !(await liveOn(env))) return json([]);
    const { results } = await env.DB.prepare(`select s.id, s.space_id, s.host_id, s.event_id, s.title, s.started_at from live_sessions s join spaces sp on sp.id = s.space_id
      where s.status = 'live' and ${sessionSeenSql(v)} order by s.started_at`).bind(v.id).all();
    return json(results.map((r) => ({ id: r.id, spaceId: r.space_id, hostId: r.host_id, eventId: r.event_id ?? null, title: r.title, startedAt: r.started_at })));
  });
}

/** public.live_heartbeat: the host (or someone who may go live in the Space) keeps a session from going stale. */
async function liveHeartbeatRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!isId(params.id)) return json(false);
  const s = await env.DB.prepare("select space_id, host_id from live_sessions where id = ?1 and status = 'live'").bind(params.id).first();
  if (!s) return json(false);
  if (!v.signedIn || (v.id !== s.host_id && !(await canGoLive(env, v, s.space_id, 'embed')))) return json(false);
  await env.DB.prepare("update live_sessions set last_seen_at = ?2 where id = ?1 and status = 'live'").bind(params.id, nowIso()).run();
  return json(true);
}

/** public.live_replay: the host's recording on Stream (its uid), for people who may watch. */
async function liveReplayRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!(await canWatchLive(env, v, params.id))) return json(null);
  return json((await env.DB.prepare('select replay_uid from live_camera where session_id = ?1').bind(params.id).first())?.replay_uid ?? null);
}

// Going live and ending ---------------------------------------------------------------------------------------------------

/** public.start_live_session: the new session's id. "Live now" goes to the Space's members, under their settings. */
async function startSession({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const space = d.space ?? null;
  let mode = d.kind;
  const t = btrim(d.title ?? '');
  const event = d.event ?? null;
  if (!v.signedIn) refuse('Sign in to go live.');
  if (!['link', 'camera', 'other'].includes(mode)) refuse('Choose a link or the camera.');
  const l = await settingsOf(env);
  if (mode === 'camera' && l.camera_provider === 'other') mode = 'other';
  if (!(await canGoLive(env, v, space, mode === 'camera' || mode === 'other' ? 'camera' : 'embed', l))) {
    refuse('Only the Super Admin, community moderators and this Space\'s moderators can go live here.');
  }
  if (chars(t) < 3 || chars(t) > 120) refuse('Give the session a title of 3 to 120 characters.');
  if (await env.DB.prepare("select 1 from live_sessions where host_id = ?1 and status = 'live'").bind(v.id).first()) refuse('You\'re already live. End that session first.');
  if (event != null && !(isId(event) && (await env.DB.prepare('select 1 from events where id = ?1 and (space_id = ?2 or space_id is null)').bind(event, space).first()))) {
    refuse('That event isn\'t in this Space.');
  }
  const description = left(btrim(d.description ?? ''), 1000);
  let kind; let provider; let url;
  if (mode === 'camera') {
    // Checked before anything is written: without a working provider nobody is shown as live and nobody is told (LIVE-003).
    if (!(await cameraReady(env, l))) refuse('Live from the camera isn\'t connected yet. Go live with a stream or meeting link instead.');
    if ((await cameraMinutesThisMonth(env)) >= l.monthly_minute_ceiling) refuse('This month\'s camera Live minutes are used up. Embedded Live still works.');
    if (l.camera_provider === 'cloudflare_realtime' && (await liveCapReached(env, l))) refuse(LIVE_CAP_NOTE);
    [kind, provider, url] = ['camera', l.camera_provider, null];
  } else {
    let parsed;
    if (mode === 'other') {
      if (l.camera_on !== 1 || l.camera_provider !== 'other') refuse('Live from another link isn\'t switched on.');
      parsed = liveLink(d.link) ?? otherLiveLink(d.link);
      if (!parsed) refuse('Paste an https link to the stream or meeting.');
    } else {
      parsed = liveLink(d.link);
      if (!parsed) refuse('Paste a YouTube, Facebook, Twitch, Vimeo or StreamYard link, or a Zoom, Riverside or Google Meet link.');
    }
    [kind, provider, url] = parsed;
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into live_sessions (id, space_id, host_id, event_id, kind, provider, title, description, status, started_at, last_seen_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'live', ?9, ?9)`).bind(id, space, v.id, event, kind, provider, t, description, now),
    env.DB.prepare('insert into live_session_links (session_id, url) values (?1, ?2)').bind(id, url),
    env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, space_id, link, created_at)
      select m.profile_id, 'live_now', ?2, ?1, ?3, ?4 from space_members m join profiles p on p.id = m.profile_id
      where m.space_id = ?1 and m.profile_id <> ?2 and p.deleted_at is null and p.trashed_at is null and coalesce(p.is_ai, 0) = 0
        and coalesce((select s.notify_live from account_settings s where s.profile_id = m.profile_id), 1) = 1`).bind(space, v.id, `/live/${id}`, now),
    ...pushForNotificationStatements(env),
    auditStatement(env, v.id, 'live', `Went live: ${t}`, { kind: 'space', target: space, after: { session: id, kind: mode } }),
  ]);
  return json(id);
}

/** public.end_live_session: the library resource the replay became (or null). */
async function endSession({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const s = isId(params.id) ? await env.DB.prepare('select * from live_sessions where id = ?1').bind(params.id).first() : null;
  if (!s) refuse('That session isn\'t here.');
  if (!(v.signedIn && s.host_id === v.id) && !canModerateSpace(v, s.space_id)) refuse('Only the host or a moderator can end this session.');
  const link = await env.DB.prepare('select url, replay_url from live_session_links where session_id = ?1').bind(s.id).first();
  if (s.status === 'ended') {
    if (s.resource_id) return json(s.resource_id);
    const lib = await libraryStatements(env, v, s, link);
    if (lib.out.length) await env.DB.batch(lib.out);
    return json(lib.id);
  }
  let replay = null;
  const replayLink = btrim(d.replay_link ?? '');
  if (replayLink !== '') {
    const parsed = liveLink(replayLink);
    if (!parsed || parsed[0] !== 'embed') refuse('A replay link must be a YouTube, Facebook, Twitch, Vimeo or StreamYard link.');
    replay = parsed[2];
  } else if (s.kind === 'camera' && (await env.DB.prepare('select 1 from live_camera where session_id = ?1 and replay_uid is not null').bind(s.id).first())) {
    // The host's recording went to Cloudflare Stream; it plays on the session's own page, for people who can watch it.
    const site = (await env.DB.prepare('select site_url from guide_settings limit 1').first())?.site_url ?? null;
    replay = site == null ? null : `${site}/live/${s.id}`;
  }
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const mins = minutesBetween(s.started_at, nowMs);
  const out = [env.DB.prepare("update live_sessions set status = 'ended', ended_at = ?2, minutes = ?3 where id = ?1").bind(s.id, now, mins)];
  if (s.kind === 'camera') out.push(addCameraMinutes(env, mins));
  const linkAfter = link ? { ...link, replay_url: replay ?? link.replay_url } : null;
  if (replay != null) out.push(env.DB.prepare('update live_session_links set replay_url = ?2 where session_id = ?1').bind(s.id, replay));
  const lib = await libraryStatements(env, v, { ...s, status: 'ended', ended_at: now, minutes: mins }, linkAfter);
  out.push(...lib.out);
  const hasReplay = Boolean(linkAfter && (linkAfter.replay_url != null || (linkAfter.url != null && s.kind === 'embed' && RECORDING_KEPT.includes(s.provider))));
  out.push(auditStatement(env, v.id, 'live', `Ended a Live session: ${s.title}`, { kind: 'space', target: s.space_id, after: { session: s.id, replay: hasReplay, library: lib.id } }));
  await env.DB.batch(out);
  if (s.provider === 'cloudflare_realtime') await stopLiveStream(env, s.id);
  return json(lib.id);
}

// The chat and questions --------------------------------------------------------------------------------------------------

/** "watchers read the chat and questions": hidden messages only for the host and moderators. Oldest first, 300 at most. */
async function listMessages({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!(await canWatchLive(env, v, params.id))) return json([]);
  const s = await env.DB.prepare('select host_id, space_id from live_sessions where id = ?1').bind(params.id).first();
  const seesHidden = s.host_id === v.id || canModerateSpace(v, s.space_id);
  const { results } = await env.DB.prepare(`select id, kind, body, created_at, answered_at, hidden_at, author_id from live_messages
    where session_id = ?1 and (hidden_at is null or ?2 = 1) order by created_at limit 300`).bind(params.id, seesHidden ? 1 : 0).all();
  const cards = await authorCards(env, v, results.map((m) => m.author_id));
  return json(results.map((m) => ({ id: m.id, kind: m.kind, body: m.body, created_at: m.created_at, answered_at: m.answered_at, hidden_at: m.hidden_at, author: cardOf(cards.get(m.author_id)) })));
}

/** public.post_live_message: the new message's id. */
async function postMessage({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const words = btrim(d.body ?? '');
  if (!v.signedIn) refuse('Sign in to chat.');
  if (v.isAi) refuse('AI accounts don\'t chat in Live sessions.');
  if (d.kind !== 'chat' && d.kind !== 'question') refuse('Choose chat or a question.');
  if (!(await canWatchLive(env, v, params.id))) refuse('You can\'t take part in this session.');
  if (!(await env.DB.prepare("select 1 from live_sessions where id = ?1 and status = 'live'").bind(params.id).first())) refuse('This session has ended.');
  if (chars(words) === 0) refuse('Write something first.');
  if (chars(words) > 500) refuse('Keep it to 500 characters.');
  const recent = await env.DB.prepare('select count(*) as n from live_messages where author_id = ?1 and created_at > ?2').bind(v.id, ago(60e3)).first();
  if (recent.n >= 10) refuse('Slow down a little: 10 messages a minute at most.');
  const id = crypto.randomUUID();
  await env.DB.prepare('insert into live_messages (id, session_id, author_id, kind, body, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, params.id, v.id, d.kind, words, nowIso()).run();
  return json(id);
}

/** public.moderate_live_message: answered, unanswered, hide or show, by the host or a moderator. */
async function moderateMessage({ env, actor, params, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const m = isId(params.id) ? await env.DB.prepare('select id, session_id from live_messages where id = ?1').bind(params.id).first() : null;
  if (!m) refuse('That message isn\'t here.');
  const s = await env.DB.prepare('select host_id, space_id from live_sessions where id = ?1').bind(m.session_id).first();
  if (!(v.signedIn && s?.host_id === v.id) && !canModerateSpace(v, s?.space_id ?? null)) refuse('Only the host or a moderator can do that.');
  const set = { answered: ['answered_at', nowIso()], unanswered: ['answered_at', null], hide: ['hidden_at', nowIso()], show: ['hidden_at', null] }[d.action];
  if (!set) refuse('Choose answered, unanswered, hide or show.');
  await env.DB.prepare(`update live_messages set ${set[0]} = ?2 where id = ?1`).bind(m.id, set[1]).run();
  return json(true);
}

// Usage and settings (the Super Admin) ----------------------------------------------------------------------------------

/** private.realtime_gb_this_month */
const LIVE_CAP_NOTE = 'This month’s Live video is used up. Live from the camera can start again next month, and Live from a link still works.';
/**
 * This month's Realtime video: everything (calls, Meetings and Live) against the shared cap, and Live's part against its
 * own limit, which can't be more than the shared one.
 */
async function realtimeTotals(env, l) {
  const u = await env.DB.prepare('select * from realtime_usage where month = ?1').bind(monthKey()).first();
  const gbOf = (minutes) => Math.round((Number(minutes ?? 0) * Number(l.realtime_gb_per_stream_hour) / 60) * 100) / 100;
  const [gb, liveGb, cap] = [gbOf(u?.stream_minutes), gbOf(u?.live_stream_minutes), Number(l.realtime_monthly_gb_cap)];
  const liveCap = Math.min(Number(l.live_monthly_gb_cap), cap);
  const near = Number(l.realtime_warn_percent) / 100;
  return { gb, liveGb, otherGb: Math.max(Math.round((gb - liveGb) * 100) / 100, 0), cap, liveCap, atCap: gb >= cap, liveAtCap: liveGb >= liveCap,
    liveNearCap: liveGb >= liveCap * near, warned: Boolean(u?.warned_at), liveWarned: Boolean(u?.live_warned_at), counted: Boolean(u) };
}
const liveCapReached = async (env, l) => { const t = await realtimeTotals(env, l); return t.atCap || t.liveAtCap; };

/** One notice a month to the Super Admin, and an audit line, when video (or Live's part of it) reaches the warning point. */
async function capWarnStatements(env, l, t, live = false) {
  const [gb, cap] = live ? [t.liveGb, t.liveCap] : [t.gb, t.cap];
  if (!t.counted || (live ? t.liveWarned : t.warned) || gb < cap * l.realtime_warn_percent / 100) return [];
  const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
  return [
    env.DB.prepare(`update realtime_usage set ${live ? 'live_warned_at' : 'warned_at'} = ?2 where month = ?1`).bind(monthKey(), nowIso()),
    ...admins.flatMap((a) => notifyStatements(env, a.id, 'usage_alert', null, { link: '/admin', detail: left(`${live ? 'Live' : 'Video'} at ${Math.round(gb)} of ${Math.round(cap)} GB this month`, 40) })),
    // Counted by the server (no signed-in person), so the line and the notices have no actor.
    auditStatement(env, null, 'live', `${live ? 'Live from the camera' : 'Video calls'} reached ${l.realtime_warn_percent}% of this month's cap`,
      { detail: `About ${Math.round(gb)} GB of ${Math.round(cap)} GB (an estimate; Cloudflare's bill is the final word).` }),
  ];
}
async function realtimeGbThisMonth(env, l) {
  const u = await env.DB.prepare('select stream_minutes from realtime_usage where month = ?1').bind(monthKey()).first();
  return Math.round((Number(u?.stream_minutes ?? 0) * Number(l.realtime_gb_per_stream_hour) / 60) * 100) / 100;
}
/** private.service_module_on('realtime_video'): its switch is on and its keys are set. */
const realtimeModuleOn = async (env) => ((await env.DB.prepare("select enabled from community_modules where id = 'realtime_video'").first())?.enabled ?? 0) === 1 && serviceModuleReady(env, 'realtime_video')
  && (await gateOpen(env, 'realtime_video'));
/** private.realtime_meetings_on */
const realtimeMeetingsOn = async (env, l) => l.meeting_provider === 'cloudflare_realtime' && (await realtimeModuleOn(env));

const settingsJson = (l) => ({
  camera_hosts: l.camera_hosts, camera_provider: l.camera_provider, camera_on: l.camera_on === 1, monthly_minute_ceiling: l.monthly_minute_ceiling,
  warn_at_percent: l.warn_at_percent, replay_retention_days: l.replay_retention_days ?? null, updated_at: l.updated_at ?? null,
  meetings_on: l.meetings_on === 1, meeting_participant_cap: l.meeting_participant_cap, meeting_provider: l.meeting_provider,
  realtime_monthly_gb_cap: Number(l.realtime_monthly_gb_cap), realtime_warn_percent: l.realtime_warn_percent, realtime_gb_per_stream_hour: Number(l.realtime_gb_per_stream_hour),
  live_monthly_gb_cap: Number(l.live_monthly_gb_cap), live_viewer_limit: Number(l.live_viewer_limit),
});

async function usageOf(env) {
  const l = await settingsOf(env);
  const used = await cameraMinutesThisMonth(env);
  const t = await realtimeTotals(env, l);
  const gb = t.gb;
  return {
    settings: settingsJson(l), minutesThisMonth: used,
    nearLimit: used >= l.monthly_minute_ceiling * l.warn_at_percent / 100, atLimit: used >= l.monthly_minute_ceiling,
    realtimeGbThisMonth: gb, realtimeOn: await realtimeModuleOn(env),
    realtimeNearCap: gb >= l.realtime_monthly_gb_cap * l.realtime_warn_percent / 100, realtimeAtCap: gb >= l.realtime_monthly_gb_cap,
    liveGbThisMonth: t.liveGb, otherGbThisMonth: t.otherGb, liveNearCap: t.liveNearCap, liveAtCap: t.liveAtCap,
  };
}

/** public.live_usage */
async function liveUsageRoute({ env, actor }) {
  if (!actor.signedIn || actor.role !== 'super_admin') return fail('Only the Super Admin sees Live settings.');
  return json(await usageOf(env));
}

const intOf = (x) => (x === null || x === undefined || x === '' ? null : Number.isInteger(Number(x)) ? Number(x) : NaN);
const boolOf = (x) => (x === undefined || x === null ? null : x === true || x === 'true' ? 1 : x === false || x === 'false' ? 0 : NaN);
const SETTINGS_REFUSAL = 'Those Live settings can’t be saved. Check the values and try again.';

/** public.save_live_settings: every key given is changed, the rest kept; the realtime cap never past the free 1,000 GB. */
async function saveSettingsRoute({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const p = d.settings && typeof d.settings === 'object' ? d.settings : {};
  if (!v.superAdmin || v.isAi) refuse('Only the Super Admin changes Live settings.');
  const before = await settingsOf(env);
  const pick = (key, col, conv = (x) => x) => (p[key] === undefined || p[key] === null ? before[col] : conv(p[key]));
  const next = {
    camera_hosts: pick('cameraHosts', 'camera_hosts', String),
    camera_provider: pick('cameraProvider', 'camera_provider', String),
    camera_on: p.cameraOn === undefined || p.cameraOn === null ? before.camera_on : boolOf(p.cameraOn),
    monthly_minute_ceiling: pick('monthlyMinuteCeiling', 'monthly_minute_ceiling', intOf),
    warn_at_percent: pick('warnAtPercent', 'warn_at_percent', intOf),
    replay_retention_days: 'replayRetentionDays' in p ? intOf(p.replayRetentionDays) : before.replay_retention_days,
    meetings_on: p.meetingsOn === undefined || p.meetingsOn === null ? before.meetings_on : boolOf(p.meetingsOn),
    meeting_participant_cap: pick('meetingParticipantCap', 'meeting_participant_cap', intOf),
    meeting_provider: pick('meetingProvider', 'meeting_provider', String),
    // Never past the free 1,000 GB (code check M2): spending money on video needs Joey's yes first.
    realtime_monthly_gb_cap: Math.min(Math.max(Number(p.realtimeMonthlyGbCap ?? before.realtime_monthly_gb_cap), 0), 1000),
    realtime_warn_percent: pick('realtimeWarnPercent', 'realtime_warn_percent', intOf),
    live_monthly_gb_cap: Number(p.liveMonthlyGbCap ?? before.live_monthly_gb_cap),
    live_viewer_limit: pick('liveViewerLimit', 'live_viewer_limit', intOf),
  };
  // The table's checks (live_settings_*_check), which refused bad values on Supabase.
  const between = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  const ok = ['same_as_embedded', 'moderators', 'super_admin'].includes(next.camera_hosts) && [...CAMERA_PROVIDERS, 'other'].includes(next.camera_provider)
    && (next.camera_on === 0 || next.camera_on === 1) && (next.meetings_on === 0 || next.meetings_on === 1)
    && between(next.monthly_minute_ceiling, 0, 10000000) && between(next.warn_at_percent, 1, 100)
    && (next.replay_retention_days === null || between(next.replay_retention_days, 7, 3650)) && between(next.meeting_participant_cap, 2, 200)
    && ['zoom', 'cloudflare_realtime'].includes(next.meeting_provider) && Number.isFinite(next.realtime_monthly_gb_cap) && between(next.realtime_warn_percent, 1, 100)
    && Number.isFinite(next.live_monthly_gb_cap) && next.live_monthly_gb_cap >= 0 && between(next.live_viewer_limit, 1, 500);
  if (!ok) refuse(SETTINGS_REFUSAL);
  next.realtime_monthly_gb_cap = Math.round(next.realtime_monthly_gb_cap * 10) / 10;
  // Live's limit is a part of the shared cap, never more than it.
  next.live_monthly_gb_cap = Math.min(Math.round(next.live_monthly_gb_cap * 10) / 10, next.realtime_monthly_gb_cap);
  const now = nowIso();
  const snapshot = (l) => ({ ...settingsJson(l), updated_at: undefined });
  const after = { ...before, ...next };
  const cols = Object.keys(next);
  await env.DB.batch([
    env.DB.prepare('insert or ignore into live_settings (id) values (1)'),
    env.DB.prepare(`update live_settings set ${cols.map((c, i) => `${c} = ?${i + 1}`).join(', ')}, updated_at = ?${cols.length + 1}, updated_by = ?${cols.length + 2}`)
      .bind(...cols.map((c) => next[c]), now, v.id),
    auditStatement(env, v.id, 'live', 'Changed Live settings', { before: snapshot(before), after: snapshot(after) }),
  ]);
  return json(await usageOf(env));
}

// Meetings (20261114100000_more_live_providers.sql) -------------------------------------------------------------------

const PARTICIPANT_FRESH_MS = 35 * 60e3;

/** private.can_host_meeting */
const canHostMeeting = async (env, v, space, l) => l.meetings_on === 1 && (await canGoLive(env, v, space, 'embed', l));

/** private.can_join_meeting */
async function canJoinMeeting(env, v, meetingId, l) {
  if (!activePerson(v) || v.isAi || !(await liveOn(env)) || l.meetings_on !== 1 || !isId(meetingId)) return false;
  const m = await env.DB.prepare("select space_id, host_id from meetings where id = ?1 and status = 'live'").bind(meetingId).first();
  if (!m || !(await canSeeSpace(env, v, await spaceOf(env, m.space_id)))) return false;
  return (await moduleAccessFor(env, v, 'live')) === 'full' || m.host_id === v.id || canModerateSpace(v, m.space_id);
}

/** public.meeting_access(space) */
async function meetingAccessRoute({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const space = url.searchParams.get('space') || null;
  const l = await settingsOf(env);
  return json({
    meetingsOn: l.meetings_on === 1,
    canHost: space != null && (await canHostMeeting(env, v, space, l)),
    participantCap: l.meeting_participant_cap,
    canJoinTier: v.signedIn && (await moduleAccessFor(env, v, 'live')) === 'full',
    provider: (await realtimeMeetingsOn(env, l)) ? 'cloudflare_realtime' : 'zoom',
  });
}

/** "members see meetings in Spaces they can see": never visitors or AI accounts; MeetingRow shapes. */
async function meetingRows(env, v, where, binds, tail) {
  if (!v.signedIn || v.isAi || !(await liveOn(env))) return [];
  const { results } = await env.DB.prepare(`select s.*, sp.name as space_name, sp.slug as space_slug, sp.is_demo as space_demo
    from meetings s join spaces sp on sp.id = s.space_id where ${sessionSeenSql(v)} and ${where} ${tail}`).bind(v.id, ...binds).all();
  const hosts = await authorCards(env, v, results.map((r) => r.host_id));
  return results.map((r) => ({
    id: r.id, title: r.title, description: r.description, starts_at: r.starts_at, status: r.status, started_at: r.started_at, ended_at: r.ended_at,
    space: r.space_demo === 1 && !v.demo ? null : { id: r.space_id, name: r.space_name, slug: r.space_slug },
    host: cardOf(hosts.get(r.host_id)),
  }));
}

/** A Space's meetings that haven't ended, soonest first, 20 at most (spaceMeetings). */
async function spaceMeetingsRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json(await meetingRows(env, v, "s.space_id = ?2 and s.status <> 'ended'", [params.id], 'order by s.starts_at limit 20'));
}

/** One meeting, or null (getMeeting). */
async function meetingRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json((await meetingRows(env, v, 's.id = ?2', [params.id], 'limit 1'))[0] ?? null);
}

/** public.meeting_counts(space): people in each live meeting now (seen in the last 35 minutes). */
async function meetingCountsRoute({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await canSeeSpace(env, v, await spaceOf(env, params.id)))) return json({});
  const { results } = await env.DB.prepare(`select m.id, (select count(*) from meeting_participants p where p.meeting_id = m.id and p.left_at is null and p.last_seen_at > ?2) as n
    from meetings m where m.space_id = ?1 and m.status = 'live'`).bind(params.id, ago(PARTICIPANT_FRESH_MS)).all();
  return json(Object.fromEntries(results.map((r) => [r.id, Number(r.n)])));
}

function parseTs(s) {
  if (typeof s !== 'string' || !s.trim()) return null;
  let t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) t += 'T00:00:00Z';
  else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) t = t.replace(' ', 'T') + 'Z';
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** public.schedule_meeting: the new meeting's id (live at once when no time is given). */
async function scheduleMeeting({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const d = (await bodyOf(request)) ?? {};
  const t = btrim(d.title ?? '');
  const space = d.space ?? null;
  const startNow = d.starts_at === null || d.starts_at === undefined;
  const l = await settingsOf(env);
  if (!v.signedIn) refuse('Sign in first.');
  if (l.meetings_on !== 1) refuse('Meetings aren\'t switched on.');
  if (!(await canHostMeeting(env, v, space, l))) refuse('Only the Super Admin, community moderators and this Space\'s moderators can start meetings here.');
  if (chars(t) < 3 || chars(t) > 120) refuse('Give the meeting a title of 3 to 120 characters.');
  if (chars(d.description ?? '') > 1000) refuse('Keep the description to 1,000 characters.');
  const at = startNow ? null : parseTs(d.starts_at);
  if (!startNow && (at === null || Date.parse(at) < Date.now() - 5 * 60e3 || Date.parse(at) > Date.now() + 366 * 86400e3)) refuse('Choose a time from now to a year ahead.');
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into meetings (id, space_id, host_id, title, description, starts_at, status, started_at, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
      .bind(id, space, v.id, t, String(d.description ?? ''), at ?? now, startNow ? 'live' : 'scheduled', startNow ? now : null, now),
    auditStatement(env, v.id, 'live', `${startNow ? 'Started a meeting: ' : 'Scheduled a meeting: '}${t}`, { kind: 'space', target: space, after: { meeting: id } }),
  ]);
  return json(id);
}

async function hostedMeeting(env, v, id, verb) {
  const m = isId(id) ? await env.DB.prepare('select * from meetings where id = ?1').bind(id).first() : null;
  if (!m) refuse('That meeting isn\'t here.');
  if (!(v.signedIn && m.host_id === v.id) && !canModerateSpace(v, m.space_id)) refuse(`Only the host or a moderator can ${verb} this meeting.`);
  return m;
}

/** public.start_meeting */
async function startMeeting({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const m = await hostedMeeting(env, v, params.id, 'start');
  if ((await settingsOf(env)).meetings_on !== 1) refuse('Meetings aren\'t switched on.');
  if (m.status === 'scheduled') await env.DB.prepare("update meetings set status = 'live', started_at = ?2 where id = ?1").bind(m.id, nowIso()).run();
  return json(true);
}

/**
 * private.realtime_accrue: the video each member received since the last count, added to this month's usage. Returns
 * the statements and the stream minutes added.
 */
async function accrueStatements(env, meetingId) {
  const { results } = await env.DB.prepare('select receiving_video, last_usage_at from meeting_rtc where meeting_id = ?1').bind(meetingId).all();
  const nowMs = Date.now();
  const feed = results.reduce((n, r) => n + (parse(r.receiving_video) ?? []).length * Math.max((nowMs - Date.parse(r.last_usage_at)) / 60e3, 0), 0);
  const now = new Date(nowMs).toISOString();
  const out = [env.DB.prepare('update meeting_rtc set last_usage_at = ?2 where meeting_id = ?1').bind(meetingId, now)];
  if (feed > 0) {
    out.push(env.DB.prepare(`insert into realtime_usage (month, stream_minutes, updated_at) values (?1, ?2, ?3)
      on conflict (month) do update set stream_minutes = realtime_usage.stream_minutes + excluded.stream_minutes, updated_at = excluded.updated_at`).bind(monthKey(), feed, now));
  }
  return { out, feed };
}

/** The forget_meeting_rtc trigger on meeting_participants (left_at set): count their video, then forget their connections. */
async function leftStatements(env, meetingId, who) {
  const { out } = await accrueStatements(env, meetingId);
  return [...out, env.DB.prepare('delete from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meetingId, who)];
}

/** public.end_meeting, with the forget_meeting_rtc trigger on meetings (status ended). */
async function endMeeting({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const m = await hostedMeeting(env, v, params.id, 'end');
  if (m.status !== 'ended') {
    await recordingOver(env, m.id);
    const now = nowIso();
    const { out } = await accrueStatements(env, m.id);
    await env.DB.batch([
      env.DB.prepare("update meetings set status = 'ended', ended_at = ?2, started_at = coalesce(started_at, ?2) where id = ?1").bind(m.id, now),
      ...out,
      env.DB.prepare('delete from meeting_rtc where meeting_id = ?1').bind(m.id),
      env.DB.prepare('update meeting_participants set left_at = ?2 where meeting_id = ?1 and left_at is null').bind(m.id, now),
      auditStatement(env, v.id, 'live', `Ended a meeting: ${m.title}`, { kind: 'space', target: m.space_id, after: { meeting: m.id } }),
    ]);
  }
  return json(true);
}

/** public.meeting_leave, with the forget_meeting_rtc trigger. */
async function leaveMeetingOf(env, v, meetingId) {
  if (!v.signedIn || !isId(meetingId)) return;
  const row = await env.DB.prepare('select 1 from meeting_participants where meeting_id = ?1 and profile_id = ?2').bind(meetingId, v.id).first();
  if (!row) return;
  // The host's browser makes the recording: without it there is none (REC-001).
  await recordingOver(env, meetingId, v.id);
  await env.DB.batch([
    env.DB.prepare('update meeting_participants set left_at = ?3 where meeting_id = ?1 and profile_id = ?2').bind(meetingId, v.id, nowIso()),
    ...(await leftStatements(env, meetingId, v.id)),
  ]);
}
async function leaveMeeting({ env, actor, params }) {
  await leaveMeetingOf(env, await viewerOf(env, actor), params.id);
  return json(true);
}

/** public.meeting_join: 'host' or 'participant', or throws with the function's words (the cap included). */
async function meetingJoin(env, v, meetingId) {
  const l = await settingsOf(env);
  if (!(await canJoinMeeting(env, v, meetingId, l))) refuse('You can\'t join this meeting.');
  const m = await env.DB.prepare('select host_id from meetings where id = ?1').bind(meetingId).first();
  const inside = await env.DB.prepare('select 1 from meeting_participants where meeting_id = ?1 and profile_id = ?2 and left_at is null').bind(meetingId, v.id).first();
  if (!inside) {
    const n = await env.DB.prepare('select count(*) as n from meeting_participants where meeting_id = ?1 and left_at is null and last_seen_at > ?2').bind(meetingId, ago(PARTICIPANT_FRESH_MS)).first();
    if (n.n >= l.meeting_participant_cap) refuse(`This meeting is full (${l.meeting_participant_cap} people at most).`);
  }
  const now = nowIso();
  await env.DB.prepare(`insert into meeting_participants (meeting_id, profile_id, joined_at, last_seen_at) values (?1, ?2, ?3, ?3)
    on conflict (meeting_id, profile_id) do update set last_seen_at = excluded.last_seen_at, left_at = null`).bind(meetingId, v.id, now).run();
  return m.host_id === v.id ? 'host' : 'participant';
}
/** meeting_join as the functions called it: the role, or the refusal's words. */
async function tryJoin(env, v, meetingId) {
  try { return { role: await meetingJoin(env, v, meetingId) }; } catch (e) { if (e instanceof Problems) return { error: e.message }; throw e; }
}

// Cloudflare Realtime: usage and peers (20261117320000_realtime_meetings.sql) -----------------------------------------

/** public.realtime_allowance */
async function realtimeAllowance(env) {
  const l = await settingsOf(env);
  const gb = await realtimeGbThisMonth(env, l);
  return { on: await realtimeMeetingsOn(env, l), gbUsed: gb, gbCap: Number(l.realtime_monthly_gb_cap), atCap: gb >= l.realtime_monthly_gb_cap };
}

/** public.realtime_settle: the member's check-in, the meeting's usage counted, the Super Admin warned once a month, and
 *  the feeds of anyone whose browser stopped checking in (for the caller to close). */
async function realtimeSettle(env, meetingId, who) {
  const l = await settingsOf(env);
  const now = nowIso();
  const month = monthKey();
  const { out, feed } = await accrueStatements(env, meetingId);
  const u = await env.DB.prepare('select stream_minutes, warned_at from realtime_usage where month = ?1').bind(month).first();
  const gb = Math.round(((Number(u?.stream_minutes ?? 0) + feed) * Number(l.realtime_gb_per_stream_hour) / 60) * 100) / 100;
  const stmts = [env.DB.prepare('update meeting_rtc set last_beat_at = ?3 where meeting_id = ?1 and profile_id = ?2').bind(meetingId, who, now), ...out];
  if ((u || feed > 0) && !u?.warned_at && gb >= l.realtime_monthly_gb_cap * l.realtime_warn_percent / 100) {
    stmts.push(env.DB.prepare('update realtime_usage set warned_at = ?2 where month = ?1').bind(month, now));
    const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
    for (const a of admins) stmts.push(...notifyStatements(env, a.id, 'usage_alert', null, { link: '/admin', detail: left(`Video at ${Math.round(gb)} of ${Math.round(l.realtime_monthly_gb_cap)} GB this month`, 40) }));
    // realtime_settle ran as the server (no signed-in person), so the line and the notices have no actor.
    stmts.push(auditStatement(env, null, 'live', `Video calls reached ${l.realtime_warn_percent}% of this month's cap`,
      { detail: `About ${Math.round(gb)} GB of ${Math.round(l.realtime_monthly_gb_cap)} GB (an estimate; Cloudflare's bill is the final word).` }));
  }
  await env.DB.batch(stmts);
  const { results } = await env.DB.prepare(`select profile_id, receive_session, receiving_mids from meeting_rtc where meeting_id = ?1 and profile_id <> ?2
    and last_beat_at < ?3 and receive_session is not null and json_array_length(receiving_mids) > 0`).bind(meetingId, who, ago(45e3)).all();
  return { gbUsed: gb, gbCap: Number(l.realtime_monthly_gb_cap), atCap: gb >= l.realtime_monthly_gb_cap,
    stale: results.map((r) => ({ profileId: r.profile_id, session: r.receive_session, mids: parse(r.receiving_mids) ?? [] })) };
}

/** public.realtime_peers: who else in the meeting is publishing, in the order they joined. */
async function realtimePeers(env, meetingId, who) {
  const { results } = await env.DB.prepare(`select r.profile_id, r.publish_session, r.tracks, pr.display_name from meeting_rtc r
    join meeting_participants p on p.meeting_id = r.meeting_id and p.profile_id = r.profile_id left join profiles pr on pr.id = r.profile_id
    where r.meeting_id = ?1 and r.profile_id <> ?2 and r.publish_session is not null and json_array_length(r.tracks) > 0
      and p.left_at is null and p.last_seen_at > ?3 order by p.joined_at`).bind(meetingId, who, ago(PARTICIPANT_FRESH_MS)).all();
  return results.map((r) => ({ profileId: r.profile_id, name: btrim(r.display_name ?? '') || 'A member', sessionId: r.publish_session, tracks: parse(r.tracks) ?? [] }));
}

/** public.realtime_receiving: what the server connected (counted from now) or closed. */
async function realtimeReceiving(env, meetingId, who, addedMids, addedVideo, removed) {
  const row = await env.DB.prepare('select receiving_mids, receiving_video from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meetingId, who).first();
  const { out } = await accrueStatements(env, meetingId);
  if (row) {
    const merge = (have, add) => [...new Set([...(parse(have) ?? []), ...add])].filter((x) => !removed.includes(x));
    out.push(env.DB.prepare('update meeting_rtc set receiving_mids = ?3, receiving_video = ?4, updated_at = ?5 where meeting_id = ?1 and profile_id = ?2')
      .bind(meetingId, who, JSON.stringify(merge(row.receiving_mids, addedMids)), JSON.stringify(merge(row.receiving_video, addedVideo)), nowIso()));
  }
  await env.DB.batch(out);
}

/** The realtime-room Edge Function: every step of a member's Cloudflare Realtime call. */
async function realtimeRoom({ env, actor, request }) {
  if (!actor.signedIn) return say(401, { error: 'Sign in first.' });
  const v = await viewerOf(env, actor);
  const me = v.id;
  const body = await bodyOf(request, 256 * 1024);
  if (!body) return say(400, { error: 'That request can’t be read.' });
  const meetingId = String(body.meetingId ?? '');
  if (!UUID.test(meetingId)) return say(404, { error: 'That meeting can’t be found.' });
  const action = String(body.action ?? '');

  if (action === 'leave') {
    await stopScreen(env, 'meeting', meetingId, me);
    await leaveMeetingOf(env, v, meetingId);
    return say(200, { ok: true });
  }

  // Every other action: the member must still be allowed in (this also keeps their seat), and Realtime must be on.
  const joined = await tryJoin(env, v, meetingId);
  if (!joined.role) return say(403, { error: joined.error ?? 'You can’t join this meeting.', ended: true });
  const a = await realtimeAllowance(env);
  if (!a.on) return say(503, { error: REALTIME_NOT_CONNECTED, connected: false });
  const config = readRealtimeConfig(keysOf(env));
  if (!config) return say(503, { error: REALTIME_NOT_CONNECTED, connected: false });
  // While a recording runs, nobody is connected who hasn't agreed to it (REC-001).
  const refused = async () => {
    const wall = await mustAgree(env, meetingId, me);
    if (wall) await env.DB.prepare('delete from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meetingId, me).run();
    return wall && say(403, wall);
  };
  const wall = await refused();
  if (wall) return wall;
  const mine = async () => {
    const r = await env.DB.prepare('select publish_session, receive_session, tracks from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meetingId, me).first();
    return r ? { ...r, tracks: parse(r.tracks) ?? [] } : null;
  };

  if (action === 'join') {
    if (a.atCap) return say(403, { error: CAP_NOTE, atCap: true });
    const pub = await callRealtime(newSession(config));
    const rec = await callRealtime(newSession(config));
    if (!pub.ok || !rec.ok || !pub.sessionId || !rec.sessionId) return say(502, { error: pub.error ?? rec.error ?? 'The video service didn’t answer as expected. Try again.' });
    // Anything a previous visit still had connected is counted up to now before the new sessions replace it.
    await realtimeSettle(env, meetingId, me);
    await stopScreen(env, 'meeting', meetingId, me);
    const now = nowIso();
    await env.DB.prepare(`insert into meeting_rtc (meeting_id, profile_id, publish_session, receive_session, tracks, receiving_mids, receiving_video, last_usage_at, last_beat_at, updated_at)
      values (?1, ?2, ?3, ?4, '[]', '[]', '[]', ?5, ?5, ?5) on conflict (meeting_id, profile_id) do update set publish_session = excluded.publish_session,
      receive_session = excluded.receive_session, tracks = '[]', receiving_mids = '[]', receiving_video = '[]', last_usage_at = excluded.last_usage_at,
      last_beat_at = excluded.last_beat_at, updated_at = excluded.updated_at`).bind(meetingId, me, pub.sessionId, rec.sessionId, now).run();
    // Asked again now that they count as here: a recording that started meanwhile didn't wait for them.
    const late = await refused();
    if (late) return late;
    return say(200, { role: joined.role, iceServers: ICE_SERVERS, gbUsed: a.gbUsed, gbCap: a.gbCap });
  }

  const row = await mine();
  if (!row?.publish_session || !row.receive_session) return say(409, { error: 'Join the call first.' });

  if (action === 'publish') {
    const tracks = Array.isArray(body.tracks) ? body.tracks : [];
    if (!isSessionDescription(body.offer, 'offer') || !tracks.length || tracks.length > 2 || !tracks.every((t) => isMid(t?.mid) && isTrackName(t?.trackName))) {
      return say(400, { error: 'That camera or microphone can’t be shared.' });
    }
    const answer = await callRealtime(publishTracks(config, row.publish_session, body.offer, tracks));
    if (!answer.ok || !answer.sessionDescription) return say(502, { error: answer.error ?? 'Your camera couldn’t be shared. Try again.' });
    const names = [...new Set([...row.tracks, ...tracks.map((t) => t.trackName)])];
    await env.DB.prepare('update meeting_rtc set tracks = ?3, updated_at = ?4 where meeting_id = ?1 and profile_id = ?2').bind(meetingId, me, JSON.stringify(names), nowIso()).run();
    return say(200, { sessionDescription: answer.sessionDescription });
  }

  // Sharing a screen (MSG-005, switch messenger_screen_share): see screenShare.js.
  if (action === 'screen-start') {
    if (a.atCap) return say(403, { error: CAP_NOTE, atCap: true });
    const r = await startScreen(env, { kind: 'meeting', id: meetingId, me, config, body });
    return say(r.status, r.body);
  }

  if (action === 'screen-stop') {
    await stopScreen(env, 'meeting', meetingId, me);
    return say(200, { ok: true });
  }

  if (action === 'pull') {
    const wanted = Array.isArray(body.tracks) ? body.tracks : [];
    const peers = new Map((await realtimePeers(env, meetingId, me)).map((p) => [p.profileId, p]));
    // Only tracks that people in this meeting are publishing now.
    const remote = wanted.filter((t) => typeof t?.profileId === 'string' && isTrackName(t.trackName) && peers.get(t.profileId)?.tracks.includes(t.trackName))
      .slice(0, 50).map((t) => ({ profileId: t.profileId, sessionId: peers.get(t.profileId).sessionId, trackName: t.trackName }))
      .concat(await wantedScreen(env, 'meeting', meetingId, me, wanted));
    if (!remote.length) return say(200, { tracks: [] });
    const answer = await callRealtime(pullTracks(config, row.receive_session, remote));
    if (!answer.ok) return say(502, { error: answer.error ?? 'Others’ video couldn’t be connected. Try again.' });
    const bySession = new Map(remote.map((r) => [`${r.sessionId}/${r.trackName}`, r.profileId]));
    // What counts toward the cap is what the server connected, from now until it's closed.
    const connected = (answer.tracks ?? []).filter((t) => !t.error && isMid(t.mid));
    await realtimeReceiving(env, meetingId, me, connected.map((t) => t.mid), connected.filter((t) => isPicture(t.trackName)).map((t) => t.mid), []);
    return say(200, {
      requiresImmediateRenegotiation: answer.requiresImmediateRenegotiation, sessionDescription: answer.sessionDescription,
      tracks: (answer.tracks ?? []).map((t) => ({ mid: t.mid, trackName: t.trackName, profileId: bySession.get(`${t.sessionId}/${t.trackName}`) ?? null, error: t.error })),
    });
  }

  if (action === 'renegotiate') {
    if (!isSessionDescription(body.answer, 'answer')) return say(400, { error: 'That can’t be connected.' });
    const answer = await callRealtime(renegotiate(config, row.receive_session, body.answer));
    return answer.ok ? say(200, { ok: true }) : say(502, { error: answer.error ?? 'Others’ video couldn’t be connected. Try again.' });
  }

  if (action === 'close') {
    const mids = Array.isArray(body.mids) ? body.mids.filter(isMid).slice(0, 50) : [];
    if (mids.length) {
      const closed = await callRealtime(closeTracks(config, row.receive_session, mids));
      if (closed.ok) await realtimeReceiving(env, meetingId, me, [], [], mids);
    }
    return say(200, { ok: true });
  }

  if (action === 'heartbeat') {
    // The browser's own count is ignored: usage is what the server connected.
    const u = await realtimeSettle(env, meetingId, me);
    // Anyone whose browser went quiet stops receiving, so a call left open can't run up video unseen.
    for (const s of u.stale.slice(0, 10)) {
      const mids = (s.mids ?? []).filter(isMid);
      if (!mids.length) continue;
      const closed = await callRealtime(closeTracks(config, s.session, mids));
      if (closed.ok) await realtimeReceiving(env, meetingId, s.profileId, [], [], mids);
    }
    const peers = await realtimePeers(env, meetingId, me);
    return say(200, { peers: peers.map((p) => ({ profileId: p.profileId, name: p.name.slice(0, 80), tracks: p.tracks })), atCap: u.atCap, gbUsed: u.gbUsed, gbCap: u.gbCap, ...(await screenNews(env, 'meeting', meetingId)), ...(await recordingNews(env, meetingId, me)) });
  }

  return say(400, { error: 'Choose join, publish, pull, renegotiate, close, heartbeat or leave.' });
}

// The live-pass Edge Function ---------------------------------------------------------------------------------------------

/** public.live_pass_role: host or viewer of a live camera session, viewer of a live Zoom link played in the page. */
async function livePassRole(env, v, sessionId) {
  if (!isId(sessionId)) return null;
  const s = await env.DB.prepare("select kind, provider, host_id from live_sessions where id = ?1 and status = 'live'").bind(sessionId).first();
  if (!s) return null;
  const isHost = v.signedIn && s.host_id === v.id;
  if (s.kind === 'camera') return isHost ? 'host' : (await canWatchLive(env, v, sessionId)) ? 'viewer' : null;
  if (s.kind === 'join' && s.provider === 'zoom' && (isHost || (await canWatchLive(env, v, sessionId)))) return 'viewer';
  return null;
}

async function livePass({ env, actor, request }) {
  if (!actor.signedIn) return say(401, { error: 'Sign in first.' });
  const v = await viewerOf(env, actor);
  const body = await bodyOf(request);
  if (!body) return say(400, { error: 'That request can’t be read.' });
  const action = body.action ?? 'pass';
  const keys = keysOf(env);

  if (action === 'meeting-pass') {
    const meetingId = String(body.meetingId ?? '');
    // Joining as the member: the database checks who may join and the participant cap.
    const joined = await tryJoin(env, v, meetingId);
    if (joined.role !== 'host' && joined.role !== 'participant') return say(403, { error: joined.error ?? 'You can’t join this meeting.' });
    const pass = await meetingPass(keys, meetingId, joined.role);
    if (!pass) return say(503, { error: ZOOM_VIDEO_NOT_CONNECTED, connected: false });
    return say(200, { role: joined.role, provider: 'zoom', ...pass });
  }

  const sessionId = String(body.sessionId ?? '');
  const role = await livePassRole(env, v, sessionId);
  if (role !== 'host' && role !== 'viewer') return say(403, { error: 'You can’t join this session.' });
  if (action !== 'pass' && role !== 'host') return say(403, { error: 'Only the host can do that.' });

  // The server's own view of the session and its stream details (live_camera is never read by the app).
  const session = await env.DB.prepare('select kind, provider, title from live_sessions where id = ?1').bind(sessionId).first();
  try {
    if (session?.kind === 'join' && session.provider === 'zoom') {
      // A Zoom meeting link played in the page: an attendee signature only (live_pass_role gave "viewer").
      if (action !== 'pass') return say(400, { error: 'Choose pass.' });
      const link = await env.DB.prepare('select url from live_session_links where session_id = ?1').bind(sessionId).first();
      const pass = await zoomMeetingPass(keys, String(link?.url ?? ''));
      if (!pass) return say(503, { error: ZOOM_MEETING_NOT_CONNECTED, connected: false });
      return say(200, { role: 'viewer', provider: 'zoom', ...pass });
    }
    if (!session || session.kind !== 'camera' || !CAMERA_PROVIDERS.includes(session.provider)) return say(404, { error: 'That session can’t be found.' });
    const store = {
      async get() {
        const r = await env.DB.prepare('select input_uid from live_camera where session_id = ?1').bind(sessionId).first();
        return r ? { inputUid: r.input_uid } : null;
      },
      async save(fields) {
        await env.DB.prepare(`insert into live_camera (session_id, input_uid, created_at) values (?1, ?2, ?3)
          on conflict (session_id) do update set input_uid = excluded.input_uid`).bind(sessionId, fields.inputUid, nowIso()).run();
      },
    };

    if (action === 'replay-upload') {
      const config = readStreamConfig(keys);
      if (!config) return say(503, { error: STREAM_NOT_CONNECTED, connected: false });
      const request2 = directUploadRequest(config, { title: `Replay: ${session.title}`, maxDurationSeconds: REPLAY_MAX_SECONDS, creatorId: v.id });
      const answer = parseDirectUpload(await (await fetch(request2.url, request2.init)).json().catch(() => null));
      if (!answer) return say(502, { error: 'Cloudflare Stream didn’t give an upload address. Try again.' });
      try {
        await env.DB.prepare(`insert into live_camera (session_id, replay_uid, created_at) values (?1, ?2, ?3)
          on conflict (session_id) do update set replay_uid = excluded.replay_uid`).bind(sessionId, answer.uid, nowIso()).run();
      } catch {
        return say(500, { error: 'The replay couldn’t be saved.' });
      }
      return say(200, { uploadUrl: answer.uploadUrl });
    }

    const provider = readLiveProvider(session.provider, keys);
    if (!provider || !(await providerOn(env, session.provider))) return say(503, { error: NOT_CONNECTED_BY_PROVIDER[session.provider], connected: false, provider: session.provider });
    const ctx = { sessionId, title: String(session.title), store, appOrigin: env.APP_ORIGIN ?? env.ALLOWED_ORIGINS };
    if (action === 'finish') {
      await provider.finish(ctx);
      return say(200, { ok: true });
    }
    if (action !== 'pass') return say(400, { error: 'Choose pass, replay-upload or finish.' });
    const pass = await provider.issuePass({ ...ctx, role, ttlSeconds: PASS_TTL_SECONDS });
    return say(200, { role, provider: provider.name, ...pass });
  } catch (e) {
    if (e instanceof PassError) return say(e.status, { error: e.message });
    console.error(e);
    return say(500, { error: 'The pass couldn’t be made. Try again.' });
  }
}

// The stream-video Edge Function ------------------------------------------------------------------------------------------

/** private.can_see_hero: a profile's slider for those who may see the profile, others by where they're shown. */
async function canSeeHero(env, v, sliderId) {
  const h = await env.DB.prepare('select profile_id, space_id, event_id, project_id from hero_sliders where id = ?1').bind(sliderId).first();
  if (!h) return false;
  if (h.profile_id) {
    if (!(await seesFullProfile(env, v, h.profile_id))) return false;
    const p = await env.DB.prepare('select is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(h.profile_id).first();
    return Boolean(p) && (p.is_demo !== 1 || (await demoOn(env)));
  }
  const spaceOk = async (id) => id == null || canSeeSpace(env, v, await spaceOf(env, id));
  if (h.project_id) { const p = await env.DB.prepare('select space_id from projects where id = ?1').bind(h.project_id).first(); return Boolean(p) && spaceOk(p.space_id); }
  if (h.space_id) return canSeeSpace(env, v, await spaceOf(env, h.space_id));
  if (h.event_id) { const e = await env.DB.prepare('select space_id from events where id = ?1').bind(h.event_id).first(); return Boolean(e) && spaceOk(e.space_id); }
  return true;
}

/** private.can_play_video: the Super Admin, or wherever the video is shown to this person. */
async function canPlayVideo(env, v, uid) {
  if (v.superAdmin) return true;
  if ((await readablePosts(env, v, "json_extract(p.media, '$.streamUid') = ?2", [uid], 'limit 1')).length) return true;
  const slides = (await env.DB.prepare('select slider_id from hero_slides where upload_path = ?1').bind(`stream:${uid}`).all()).results;
  for (const s of slides) if (await canSeeHero(env, v, s.slider_id)) return true;
  const replays = (await env.DB.prepare('select session_id from live_camera where replay_uid = ?1').bind(uid).all()).results;
  for (const r of replays) if (await canWatchLive(env, v, r.session_id)) return true;
  return false;
}

async function streamVideo({ env, actor, request }) {
  const config = readStreamConfig(keysOf(env));
  if (!config) return say(503, { error: STREAM_NOT_CONNECTED, connected: false });
  if (!actor.signedIn) return say(401, { error: 'Sign in first.' });
  const v = await viewerOf(env, actor);
  const body = await bodyOf(request, 2 * 1024 * 1024);
  if (!body) return say(400, { error: 'That request can’t be read.' });

  if (body.action === 'create-upload') {
    // public.can_upload_video and the stream_videos insert rule: the Super Admin only.
    if (!v.superAdmin) return say(403, { error: 'Only the Super Admin uploads video. Share video as a link instead.' });
    const title = String(body.title ?? '').trim();
    if (!title) return say(400, { error: 'Give the video a title.' });
    const req = directUploadRequest(config, { title, maxDurationSeconds: body.maxDurationSeconds, creatorId: v.id });
    const answer = parseDirectUpload(await (await fetch(req.url, req.init)).json().catch(() => null));
    if (!answer) return say(502, { error: 'Cloudflare Stream didn’t give an upload address. Try again.' });
    const name = title.slice(0, 120);
    try {
      const now = nowIso();
      await env.DB.batch([
        env.DB.prepare('insert into stream_videos (uid, title, created_by, created_at, updated_at) values (?1, ?2, ?3, ?4, ?4)').bind(answer.uid, name, v.id, now),
        // private.audit_stream_video
        auditStatement(env, v.id, 'content', `Uploaded the video ${name}`, { detail: 'Cloudflare Stream' }),
      ]);
    } catch {
      return say(403, { error: 'The video couldn’t be added.' });
    }
    return say(200, answer);
  }

  if (body.action === 'playback') {
    const uid = String(body.uid ?? '');
    if (!STREAM_UID.test(uid)) return say(400, { error: 'That video can’t be found.' });
    if (!(await canPlayVideo(env, v, uid))) return say(404, { error: 'That video can’t be found.' });
    const video = await env.DB.prepare('select thumbnail_seconds from stream_videos where uid = ?1').bind(uid).first();
    const { token, expiresAt } = await signPlaybackToken(config, uid, 3600);
    return say(200, { uid, expiresAt, ...playbackUrls(config.customerCode, token, Number(video?.thumbnail_seconds ?? 0)) });
  }

  if (body.action === 'add-captions') {
    if (!v.superAdmin) return say(403, { error: 'Only the Super Admin adds captions.' });
    const uid = String(body.uid ?? '');
    const language = String(body.language ?? '');
    const vtt = String(body.vtt ?? '');
    const problem = captionProblem(language, vtt);
    if (problem || !STREAM_UID.test(uid)) return say(400, { error: problem ?? 'That video can’t be found.' });
    const req = captionUploadRequest(config, uid, language, vtt);
    const response = await fetch(req.url, req.init);
    if (!response.ok) return say(502, { error: 'Cloudflare Stream didn’t take the captions. Try again.' });
    const video = await env.DB.prepare('select title, captions from stream_videos where uid = ?1').bind(uid).first();
    if (video) {
      const captions = (parse(video.captions) ?? []).filter((c) => c.language !== language);
      const next = [...captions, { language, label: language }];
      const out = [env.DB.prepare('update stream_videos set captions = ?2, updated_at = ?3 where uid = ?1').bind(uid, JSON.stringify(next), nowIso())];
      // private.audit_stream_video: the captions changed.
      if (JSON.stringify(next) !== JSON.stringify(parse(video.captions) ?? [])) out.push(auditStatement(env, v.id, 'content', `Changed the video ${video.title}`));
      await env.DB.batch(out);
    }
    return say(200, { ok: true });
  }

  return say(400, { error: 'Unknown action.' });
}

// Deleted accounts ---------------------------------------------------------------------------------------------------------

/**
 * private.forget_ai_live and private.forget_meetings (triggers on profiles, when deleted_at is set): a deleted account's
 * Live chat goes, its live sessions end, and it leaves every meeting. For the account deletion batches (members.js
 * deleteAccount, operations.js) to include, like forgetFilmStatements.
 */
export function forgetLiveStatements(env, profileId) {
  const now = nowIso();
  return [
    env.DB.prepare('delete from live_messages where author_id = ?1').bind(profileId),
    env.DB.prepare("update live_sessions set status = 'ended', ended_at = ?2 where host_id = ?1 and status = 'live'").bind(profileId, now),
    env.DB.prepare('delete from meeting_participants where profile_id = ?1').bind(profileId),
  ];
}

// Routes ---------------------------------------------------------------------------------------------------------------------
// Live's switch (private.live_on) and its tier rule (module_access 'live') are checked inside, as the functions did.

const h = (fn) => (ctx) => run(() => fn(ctx));

export const liveRoutes = [
  { method: 'GET', path: '/live/access', module: 'live', allow: anyone, handler: liveAccessRoute },
  { method: 'GET', path: '/live/status', module: 'live', allow: anyone, handler: liveStatusRoute },
  { method: 'GET', path: '/live/now', module: 'live', allow: anyone, handler: liveNowRoute },
  { method: 'GET', path: '/live/usage', module: 'live', allow: anyone, handler: liveUsageRoute },
  { method: 'POST', path: '/live/settings', module: 'live', allow: anyone, handler: h(saveSettingsRoute) },
  { method: 'POST', path: '/live/pass', module: 'live', allow: anyone, handler: livePass },
  { method: 'POST', path: '/live/realtime', module: 'live', allow: anyone, handler: liveRealtime },
  { method: 'GET', path: '/live/spaces/:id/sessions', module: 'live', allow: anyone, handler: spaceSessionsRoute },
  { method: 'POST', path: '/live/sessions', module: 'live', allow: anyone, handler: h(startSession) },
  { method: 'GET', path: '/live/sessions/:id', module: 'live', allow: anyone, handler: sessionRoute },
  { method: 'POST', path: '/live/sessions/:id/end', module: 'live', allow: anyone, handler: h(endSession) },
  { method: 'POST', path: '/live/sessions/:id/heartbeat', module: 'live', allow: anyone, handler: liveHeartbeatRoute },
  { method: 'GET', path: '/live/sessions/:id/replay', module: 'live', allow: anyone, handler: liveReplayRoute },
  { method: 'GET', path: '/live/sessions/:id/messages', module: 'live', allow: anyone, handler: listMessages },
  { method: 'POST', path: '/live/sessions/:id/messages', module: 'live', allow: anyone, handler: h(postMessage) },
  { method: 'POST', path: '/live/messages/:id/moderate', module: 'live', allow: anyone, handler: h(moderateMessage) },
  { method: 'GET', path: '/meetings/access', module: 'live', allow: anyone, handler: meetingAccessRoute },
  { method: 'POST', path: '/meetings', module: 'live', allow: anyone, handler: h(scheduleMeeting) },
  { method: 'POST', path: '/meetings/realtime', module: 'live', allow: anyone, handler: realtimeRoom },
  { method: 'GET', path: '/meetings/spaces/:id', module: 'live', allow: anyone, handler: spaceMeetingsRoute },
  { method: 'GET', path: '/meetings/counts/:id', module: 'live', allow: anyone, handler: meetingCountsRoute },
  { method: 'GET', path: '/meetings/:id', module: 'live', allow: anyone, handler: meetingRoute },
  { method: 'POST', path: '/meetings/:id/start', module: 'live', allow: anyone, handler: h(startMeeting) },
  { method: 'POST', path: '/meetings/:id/end', module: 'live', allow: anyone, handler: h(endMeeting) },
  { method: 'POST', path: '/meetings/:id/leave', module: 'live', allow: anyone, handler: leaveMeeting },
  { method: 'POST', path: '/stream/video', module: 'stream', allow: anyone, handler: streamVideo },
];

// Shared with the one-to-one calls of messenger_chat_heads (messengerCalls.js, MSG-001): the same Cloudflare Realtime app,
// requests and monthly cap as Meetings. Exported unchanged; nothing above behaves differently.
export {
  ICE_SERVERS, REALTIME_NOT_CONNECTED, readRealtimeConfig, isSessionDescription, isTrackName, isMid, newSession, publishTracks, pullTracks, renegotiate,
  closeTracks, readSession, callRealtime, realtimeModuleOn, realtimeGbThisMonth, settingsOf, monthKey, keysOf,
  livePassRole, realtimeTotals, capWarnStatements, LIVE_CAP_NOTE, bodyOf, parse,
};
