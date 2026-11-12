/**
 * Cloudflare Stream, for the Super Admin's videos (plan, section 2). NOT CONNECTED YET: Stream is switched
 * on later with Joey's Cloudflare account. Until then readStreamConfig() returns null and the stream-video
 * Edge Function answers "Not connected yet: Cloudflare Stream".
 *
 * Plain TypeScript (Web APIs only), shared by the stream-video Edge Function and checked by the app's test
 * runner (stream.test.ts). Every secret comes from the function's environment, never from the code:
 *   CLOUDFLARE_ACCOUNT_ID             the account that owns Stream
 *   CLOUDFLARE_STREAM_API_TOKEN       an API token with "Stream: Edit" only
 *   CLOUDFLARE_STREAM_KEY_ID          a Stream signing key's id   (POST /accounts/{id}/stream/keys)
 *   CLOUDFLARE_STREAM_KEY_JWK         that key's "jwk" value (base64), used to sign playback tokens
 *   CLOUDFLARE_STREAM_CUSTOMER_CODE   the customer-xxxx part of the account's Stream playback addresses
 */

export interface StreamConfig {
  accountId: string;
  apiToken: string;
  keyId: string;
  /** The signing key as Cloudflare returns it: a base64-encoded JSON Web Key. */
  keyJwkBase64: string;
  customerCode: string;
}

export const NOT_CONNECTED = 'Not connected yet: Cloudflare Stream';
const API = 'https://api.cloudflare.com/client/v4';

/** The Stream settings from the environment, or null while any is missing (not connected yet). */
export function readStreamConfig(env: (name: string) => string | undefined): StreamConfig | null {
  const accountId = env('CLOUDFLARE_ACCOUNT_ID');
  const apiToken = env('CLOUDFLARE_STREAM_API_TOKEN');
  const keyId = env('CLOUDFLARE_STREAM_KEY_ID');
  const keyJwkBase64 = env('CLOUDFLARE_STREAM_KEY_JWK');
  const customerCode = env('CLOUDFLARE_STREAM_CUSTOMER_CODE');
  if (!accountId || !apiToken || !keyId || !keyJwkBase64 || !customerCode) return null;
  if (!/^[a-f0-9]{32}$/.test(accountId) || !/^[a-z0-9]{6,64}$/.test(customerCode)) return null;
  return { accountId, apiToken, keyId, keyJwkBase64, customerCode };
}

export const STREAM_UID = /^[a-f0-9]{32}$/;
/** Longest video the Super Admin can upload in one go (Stream's direct uploads allow up to 6 hours). */
export const MAX_DURATION_SECONDS = 4 * 60 * 60;

export interface DirectUploadInput { title: string; maxDurationSeconds?: number; creatorId: string; now?: Date }

/**
 * A one-time upload address for the Super Admin's browser (Stream "direct creator upload"): the video goes
 * straight from the browser to Stream, never through our servers, and plays only with a signed token.
 */
export function directUploadRequest(config: StreamConfig, input: DirectUploadInput): { url: string; init: RequestInit } {
  const title = input.title.trim().slice(0, 120);
  const maxDurationSeconds = Math.min(Math.max(1, Math.round(input.maxDurationSeconds ?? MAX_DURATION_SECONDS)), MAX_DURATION_SECONDS);
  const expiry = new Date((input.now ?? new Date()).getTime() + 60 * 60 * 1000).toISOString(); // the address works for an hour
  return {
    url: `${API}/accounts/${config.accountId}/stream/direct_upload`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxDurationSeconds, requireSignedURLs: true, creator: input.creatorId, expiry, meta: { name: title } }),
    },
  };
}

export function parseDirectUpload(json: unknown): { uid: string; uploadUrl: string } | null {
  const r = (json as { success?: boolean; result?: { uid?: unknown; uploadURL?: unknown } } | null)?.result;
  if (!(json as { success?: boolean })?.success || typeof r?.uid !== 'string' || typeof r.uploadURL !== 'string') return null;
  if (!STREAM_UID.test(r.uid) || !/^https:\/\/upload\.(videodelivery\.net|cloudflarestream\.com)\//.test(r.uploadURL)) return null;
  return { uid: r.uid, uploadUrl: r.uploadURL };
}

// Signed playback --------------------------------------------------------------------------------------

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const textB64url = (s: string) => b64url(new TextEncoder().encode(s));

/**
 * A playback token for one video, signed with the Stream signing key (RS256), valid for `seconds`. Made
 * here instead of by calling Stream's token endpoint, so playback doesn't wait on another request.
 */
export async function signPlaybackToken(config: StreamConfig, uid: string, opts: { seconds?: number; now?: Date } = {}): Promise<{ token: string; expiresAt: number }> {
  if (!STREAM_UID.test(uid)) throw new Error('That video can’t be played.');
  const now = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const exp = now + Math.min(Math.max(60, opts.seconds ?? 3600), 24 * 3600);
  const jwk = JSON.parse(atob(config.keyJwkBase64)) as JsonWebKey;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = textB64url(JSON.stringify({ alg: 'RS256', kid: config.keyId }));
  const body = textB64url(JSON.stringify({ sub: uid, kid: config.keyId, exp, nbf: now - 30 }));
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`)));
  return { token: `${head}.${body}.${b64url(signature)}`, expiresAt: exp * 1000 };
}

/** Where a signed video plays: Stream's own player (in a frame), HLS for native players, and a still. */
export function playbackUrls(customerCode: string, token: string, thumbnailSeconds = 0) {
  const base = `https://customer-${customerCode}.cloudflarestream.com/${token}`;
  return {
    iframe: `${base}/iframe`,
    hls: `${base}/manifest/video.m3u8`,
    thumbnail: `${base}/thumbnails/thumbnail.jpg?time=${Math.max(0, Math.round(thumbnailSeconds))}s&height=720`,
  };
}

// Captions -----------------------------------------------------------------------------------------------

export const MAX_CAPTION_BYTES = 1024 * 1024;

/** A caption file Stream will take: WebVTT, at most 1 MB, with a language tag like "en" or "pt-BR". */
export function captionProblem(language: string, text: string): string | null {
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) return 'Choose the captions’ language (for example en or es).';
  if (new TextEncoder().encode(text).length > MAX_CAPTION_BYTES) return 'Caption files can be up to 1 MB.';
  if (!/^﻿?WEBVTT(?:[ \t].*)?(?:\r?\n|$)/.test(text)) return 'Captions must be a WebVTT (.vtt) file.';
  return null;
}

export function captionUploadRequest(config: StreamConfig, uid: string, language: string, text: string): { url: string; init: RequestInit } {
  const problem = captionProblem(language, text) ?? (STREAM_UID.test(uid) ? null : 'That video can’t be found.');
  if (problem) throw new Error(problem);
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/vtt' }), `${language}.vtt`);
  return {
    url: `${API}/accounts/${config.accountId}/stream/${uid}/captions/${language}`,
    init: { method: 'PUT', headers: { Authorization: `Bearer ${config.apiToken}` }, body: form },
  };
}
