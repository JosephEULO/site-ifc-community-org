/**
 * Agora, the alternative camera Live provider (Phase 2 plan, section 2l item 12; Cloudflare Stream Live is the default,
 * Joey, 2026-11-13). NOT CONNECTED YET: until both secrets below are in the live-pass function's environment,
 * readAgoraConfig() answers null and the function answers 503 "Not connected yet".
 *
 * A pass is a short-lived Agora RTC token for one channel (one per Live session) and one numeric user id:
 *   host   may join and publish audio, video and data
 *   viewer may only join (subscribe)
 * Tokens are built here, never fetched, in Agora's "007" AccessToken2 format (the same bytes as Agora's own
 * agora-token package: little-endian fields, HMAC-SHA256 signing, zlib-compressed and base64-encoded).
 *
 * Note for switching it on: Agora only enforces "viewers can't publish" when co-host authentication is enabled on the
 * Agora project (ask Agora support). Without it, Agora treats every token as a publisher's.
 *
 * Plain TypeScript, Web APIs only. Secrets come from the environment, never the code:
 *   AGORA_APP_ID            the Agora project's App ID (32 hex characters)
 *   AGORA_APP_CERTIFICATE   that project's primary App Certificate (32 hex characters)
 */

export interface AgoraConfig { appId: string; appCertificate: string }

export const AGORA_NOT_CONNECTED = 'Not connected yet: Agora (camera Live).';

const HEX32 = /^[0-9a-fA-F]{32}$/;

export function readAgoraConfig(env: (name: string) => string | undefined): AgoraConfig | null {
  const appId = env('AGORA_APP_ID');
  const appCertificate = env('AGORA_APP_CERTIFICATE');
  if (!appId || !appCertificate || !HEX32.test(appId) || !HEX32.test(appCertificate)) return null;
  return { appId, appCertificate };
}

/** One channel per Live session. Agora allows letters, digits, "-" and "_" (among others), up to 64 bytes. */
export function agoraChannel(sessionId: string): string {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw new Error('That session can’t be joined.');
  return `ifc-${sessionId}`;
}

export const PRIVILEGE = { joinChannel: 1, publishAudio: 2, publishVideo: 3, publishData: 4 } as const;
const RTC_SERVICE = 1;

type Bytes = Uint8Array<ArrayBuffer>;

// Little-endian packing, as Agora's ByteBuf does it.
class Packer {
  private parts: Bytes[] = [];
  u16(v: number) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.parts.push(b); return this; }
  u32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.parts.push(b); return this; }
  bytes(b: Bytes) { this.u16(b.length); this.parts.push(b); return this; }
  str(s: string) { return this.bytes(new TextEncoder().encode(s)); }
  raw(b: Bytes) { this.parts.push(b); return this; }
  done(): Bytes {
    const out = new Uint8Array(new ArrayBuffer(this.parts.reduce((n, p) => n + p.length, 0)));
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

async function hmac(key: Bytes, message: Bytes): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, message));
}

async function zlibDeflate(data: Bytes): Promise<Bytes> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const toBase64 = (b: Bytes) => { let s = ''; for (const c of b) s += String.fromCharCode(c); return btoa(s); };

export interface RtcTokenInput {
  config: AgoraConfig;
  channel: string;
  /** A numeric user id, 1 to 4294967295 (0 would let anyone use the token). */
  uid: number;
  role: 'host' | 'viewer';
  /** How long the token and its privileges last, in seconds. */
  ttlSeconds: number;
  /** For tests: the issue time (seconds) and the salt Agora mixes into the signature. */
  issuedAt?: number;
  salt?: number;
}

/** The content Agora signs: app id, times, salt and the RTC service with its privileges (sorted by privilege). */
export function rtcSigningInfo(input: Required<Omit<RtcTokenInput, 'config'>> & { appId: string }): Bytes {
  const privileges: [number, number][] = input.role === 'host'
    ? [[PRIVILEGE.joinChannel, input.ttlSeconds], [PRIVILEGE.publishAudio, input.ttlSeconds], [PRIVILEGE.publishVideo, input.ttlSeconds], [PRIVILEGE.publishData, input.ttlSeconds]]
    : [[PRIVILEGE.joinChannel, input.ttlSeconds]];
  const p = new Packer().str(input.appId).u32(input.issuedAt).u32(input.ttlSeconds).u32(input.salt).u16(1) // one service
    .u16(RTC_SERVICE).u16(privileges.length);
  for (const [k, v] of privileges) p.u16(k).u32(v);
  return p.str(input.channel).str(String(input.uid)).done();
}

/** An Agora RTC token ("007…") for one channel and user id. */
export async function buildRtcToken(input: RtcTokenInput): Promise<string> {
  if (!Number.isInteger(input.uid) || input.uid < 1 || input.uid > 0xffffffff) throw new Error('A pass needs a user id.');
  if (!input.channel || new TextEncoder().encode(input.channel).length > 64) throw new Error('That channel can’t be used.');
  const ttlSeconds = Math.min(Math.max(60, Math.round(input.ttlSeconds)), 24 * 3600);
  const issuedAt = input.issuedAt ?? Math.floor(Date.now() / 1000);
  const salt = input.salt ?? (1 + Math.floor(Math.random() * 99999999));
  const info = rtcSigningInfo({ appId: input.config.appId, channel: input.channel, uid: input.uid, role: input.role, ttlSeconds, issuedAt, salt });
  const enc = new TextEncoder();
  let signing = await hmac(new Packer().u32(issuedAt).done(), enc.encode(input.config.appCertificate));
  signing = await hmac(new Packer().u32(salt).done(), signing);
  const signature = await hmac(signing, info);
  return `007${toBase64(await zlibDeflate(new Packer().bytes(signature).raw(info).done()))}`;
}

/** A fresh numeric user id for one pass. */
export function randomAgoraUid(random: () => number = Math.random): number {
  return 1 + Math.floor(random() * 0xfffffffe);
}
