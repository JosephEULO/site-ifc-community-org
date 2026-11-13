/**
 * Cloudflare Stream Live, the default camera Live provider (Phase 2 plan, section 2l item 12; Joey, 2026-11-13).
 * NOT CONNECTED YET: it uses the same Stream settings as the Super Admin's videos (../_shared/stream.ts:
 * CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_API_TOKEN, CLOUDFLARE_STREAM_KEY_ID, CLOUDFLARE_STREAM_KEY_JWK,
 * CLOUDFLARE_STREAM_CUSTOMER_CODE). Until they're all set, the live-pass function answers 503 "Not connected yet".
 *
 * How a session runs (Stream's WebRTC live inputs):
 *   - The host's first pass creates one live input for the session. The host's browser broadcasts to its WHIP
 *     address. That address is a credential: it goes to the host only and is never stored in the database.
 *   - Viewers get a WHEP address with a signed token in place of the input's id, valid for a short time, so only
 *     people the database lets watch can play it.
 *   - Stream doesn't record WebRTC broadcasts, so the replay is the host's own recording, uploaded from the browser
 *     to Stream as an ordinary video (directUploadRequest in stream.ts) that plays only with signed URLs.
 *   - When the session ends, the live input is deleted.
 *
 * Untested against Cloudflare: request shapes follow Cloudflare's live input API and WebRTC docs (checked 2026-11-13);
 * where the signed token goes in a WHEP address isn't spelled out there, so check that first when switching it on.
 */
import { signPlaybackToken, STREAM_UID, type StreamConfig } from './stream.ts';

const API = 'https://api.cloudflare.com/client/v4';

export interface LiveInput { uid: string; whipUrl: string }

/** A new live input for one session: signed playback only, no recording (WebRTC isn't recorded), only our site embeds. */
export function createLiveInputRequest(config: StreamConfig, input: { sessionId: string; title: string; appOrigin?: string }): { url: string; init: RequestInit } {
  const origins = (input.appOrigin ?? '').split(',').map((o) => o.trim().replace(/^https?:\/\//, '')).filter((o) => /^[a-z0-9.-]+(:[0-9]+)?$/i.test(o));
  return {
    url: `${API}/accounts/${config.accountId}/stream/live_inputs`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        meta: { name: `IFC Live: ${input.title.trim().slice(0, 80)}`, session: input.sessionId },
        recording: { mode: 'off', requireSignedURLs: true, ...(origins.length ? { allowedOrigins: origins } : {}) },
      }),
    },
  };
}

export function getLiveInputRequest(config: StreamConfig, uid: string): { url: string; init: RequestInit } {
  if (!STREAM_UID.test(uid)) throw new Error('That stream can’t be found.');
  return { url: `${API}/accounts/${config.accountId}/stream/live_inputs/${uid}`, init: { method: 'GET', headers: { Authorization: `Bearer ${config.apiToken}` } } };
}

export function deleteLiveInputRequest(config: StreamConfig, uid: string): { url: string; init: RequestInit } {
  if (!STREAM_UID.test(uid)) throw new Error('That stream can’t be found.');
  return { url: `${API}/accounts/${config.accountId}/stream/live_inputs/${uid}`, init: { method: 'DELETE', headers: { Authorization: `Bearer ${config.apiToken}` } } };
}

/** The live input's id and WHIP address, only if the address is on this account's own Stream host. */
export function parseLiveInput(json: unknown, customerCode: string): LiveInput | null {
  const r = (json as { success?: boolean; result?: { uid?: unknown; webRTC?: { url?: unknown } } } | null);
  if (!r?.success || typeof r.result?.uid !== 'string' || !STREAM_UID.test(r.result.uid)) return null;
  const whip = r.result.webRTC?.url;
  if (typeof whip !== 'string') return null;
  const host = `https://customer-${customerCode}.cloudflarestream.com/`;
  if (!whip.startsWith(host) || !/^[A-Za-z0-9_-]{16,200}\/webRTC\/publish$/.test(whip.slice(host.length))) return null;
  return { uid: r.result.uid, whipUrl: whip };
}

/** A viewer's WHEP address: the signed token stands in for the live input's id, as with Stream's other signed playback. */
export async function viewerPlayback(config: StreamConfig, inputUid: string, opts: { seconds: number; now?: Date }): Promise<{ whepUrl: string; expiresAt: number }> {
  const { token, expiresAt } = await signPlaybackToken(config, inputUid, opts);
  return { whepUrl: `https://customer-${config.customerCode}.cloudflarestream.com/${token}/webRTC/play`, expiresAt };
}
