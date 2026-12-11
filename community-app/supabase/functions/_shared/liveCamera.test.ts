/**
 * Camera Live's two providers, with no account at either: settings from the environment, the requests the live-pass
 * function would send to Cloudflare Stream (through a fake fetch), signed viewer addresses, and Agora tokens checked
 * by an independent decoder (Node's own zlib and HMAC). Nothing here talks to Cloudflare or Agora.
 */
import { createHmac } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { agoraChannel, buildRtcToken, PRIVILEGE, readAgoraConfig } from './agora';
import { createLiveInputRequest, parseLiveInput, viewerPlayback } from './cloudflareLive';
import { type CameraStore, PassError, readLiveProvider } from './livePass';
import type { StreamConfig } from './stream';

const SESSION = '11111111-2222-4333-8444-555555555555';
const APP = { appId: '970ca35de60c44645bbae8a215061b33', appCertificate: '5cfd2fd1755d40ecb72977518be15d3b' };
const INPUT = 'c'.repeat(32);

async function streamKeys(): Promise<{ env: Record<string, string>; config: StreamConfig; publicKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)));
  const env = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_STREAM_API_TOKEN: 'test-token-not-real', CLOUDFLARE_STREAM_KEY_ID: 'b'.repeat(32), CLOUDFLARE_STREAM_KEY_JWK: jwk, CLOUDFLARE_STREAM_CUSTOMER_CODE: 'testcode1' };
  return { env, config: { accountId: env.CLOUDFLARE_ACCOUNT_ID, apiToken: env.CLOUDFLARE_STREAM_API_TOKEN, keyId: env.CLOUDFLARE_STREAM_KEY_ID, keyJwkBase64: jwk, customerCode: 'testcode1' }, publicKey: pair.publicKey };
}

const WHIP = 'https://customer-testcode1.cloudflarestream.com/0123456789abcdef0123456789abcdefk0123456789abcdef/webRTC/publish';
const liveInputJson = (whip = WHIP) => ({ success: true, result: { uid: INPUT, webRTC: { url: whip }, webRTCPlayback: { url: `https://customer-testcode1.cloudflarestream.com/${INPUT}/webRTC/play` } } });

function memoryStore(start: string | null = null): CameraStore & { inputUid: string | null } {
  const s = {
    inputUid: start,
    async get() { return s.inputUid ? { inputUid: s.inputUid } : null; },
    async save(f: { inputUid: string | null }) { s.inputUid = f.inputUid; },
  };
  return s;
}

function fakeFetch(answer: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(answer)); }) as unknown as typeof fetch;
  return { f, calls };
}

/** Agora's token layout, read back with Node's own tools (not the code under test). */
function decodeAgora(token: string) {
  expect(token.startsWith('007')).toBe(true);
  const buf = inflateSync(Buffer.from(token.slice(3), 'base64'));
  let at = 0;
  const u16 = () => { const v = buf.readUInt16LE(at); at += 2; return v; };
  const u32 = () => { const v = buf.readUInt32LE(at); at += 4; return v; };
  const bytes = () => { const n = u16(); const b = buf.subarray(at, at + n); at += n; return b; };
  const signature = bytes();
  const infoStart = at;
  const appId = bytes().toString();
  const issuedAt = u32(); const expire = u32(); const salt = u32();
  const services = u16(); const type = u16();
  const privileges: Record<number, number> = {};
  for (let i = 0, n = u16(); i < n; i++) { const k = u16(); privileges[k] = u32(); }
  const channel = bytes().toString(); const uid = bytes().toString();
  return { signature, info: buf.subarray(infoStart, at), appId, issuedAt, expire, salt, services, type, privileges, channel, uid, rest: buf.length - at };
}

const le32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };

describe('Agora (the alternative provider)', () => {
  it('is not connected until both secrets are set and well formed', () => {
    expect(readAgoraConfig(() => undefined)).toBeNull();
    expect(readAgoraConfig((k) => ({ AGORA_APP_ID: APP.appId } as Record<string, string>)[k])).toBeNull();
    expect(readAgoraConfig((k) => ({ AGORA_APP_ID: 'nope', AGORA_APP_CERTIFICATE: APP.appCertificate } as Record<string, string>)[k])).toBeNull();
    expect(readAgoraConfig((k) => ({ AGORA_APP_ID: APP.appId, AGORA_APP_CERTIFICATE: APP.appCertificate } as Record<string, string>)[k])).toEqual(APP);
    expect(readLiveProvider('agora', () => undefined)).toBeNull();
  });

  it('builds a signed host token that may join and publish, for one channel and user id', async () => {
    const token = await buildRtcToken({ config: APP, channel: agoraChannel(SESSION), uid: 424242, role: 'host', ttlSeconds: 600, issuedAt: 1_700_000_000, salt: 12345678 });
    const t = decodeAgora(token);
    expect(t).toMatchObject({ appId: APP.appId, issuedAt: 1_700_000_000, expire: 600, salt: 12345678, services: 1, type: 1, channel: `ifc-${SESSION}`, uid: '424242', rest: 0 });
    expect(t.privileges).toEqual({ [PRIVILEGE.joinChannel]: 600, [PRIVILEGE.publishAudio]: 600, [PRIVILEGE.publishVideo]: 600, [PRIVILEGE.publishData]: 600 });
    // Agora's signing: HMAC(issue time, certificate), then HMAC(salt, that), then HMAC over the content.
    let signing = createHmac('sha256', le32(1_700_000_000)).update(APP.appCertificate).digest();
    signing = createHmac('sha256', le32(12345678)).update(signing).digest();
    expect(Buffer.compare(createHmac('sha256', signing).update(t.info).digest(), t.signature)).toBe(0);
    // Another certificate doesn't sign the same.
    const wrong = createHmac('sha256', createHmac('sha256', le32(12345678)).update(createHmac('sha256', le32(1_700_000_000)).update('0'.repeat(32)).digest()).digest()).update(t.info).digest();
    expect(Buffer.compare(wrong, t.signature)).not.toBe(0);
  });

  it('gives viewers a join-only token, and refuses user id 0 and odd channels', async () => {
    const t = decodeAgora(await buildRtcToken({ config: APP, channel: agoraChannel(SESSION), uid: 7, role: 'viewer', ttlSeconds: 600, issuedAt: 1_700_000_000, salt: 1 }));
    expect(t.privileges).toEqual({ [PRIVILEGE.joinChannel]: 600 });
    await expect(buildRtcToken({ config: APP, channel: 'x', uid: 0, role: 'viewer', ttlSeconds: 600 })).rejects.toThrow(/user id/);
    await expect(buildRtcToken({ config: APP, channel: 'x'.repeat(65), uid: 1, role: 'viewer', ttlSeconds: 600 })).rejects.toThrow(/channel/);
    expect(() => agoraChannel('../../other')).toThrow();
  });

  it('hands the host a publisher pass and viewers an audience pass, calling nothing', async () => {
    const provider = readLiveProvider('agora', (k) => ({ AGORA_APP_ID: APP.appId, AGORA_APP_CERTIFICATE: APP.appCertificate } as Record<string, string>)[k])!;
    const { f, calls } = fakeFetch({});
    const now = new Date('2026-11-13T20:00:00Z');
    const host = await provider.issuePass({ sessionId: SESSION, title: 'Night shoot', role: 'host', ttlSeconds: 600, store: memoryStore(), fetch: f, now });
    const viewer = await provider.issuePass({ sessionId: SESSION, title: 'Night shoot', role: 'viewer', ttlSeconds: 600, store: memoryStore(), fetch: f, now });
    expect(calls).toEqual([]);
    expect(host.credentials).toMatchObject({ kind: 'agora', appId: APP.appId, channel: `ifc-${SESSION}`, clientRole: 'host' });
    expect(viewer.credentials).toMatchObject({ kind: 'agora', clientRole: 'audience' });
    expect(host.expiresAt).toBe('2026-11-13T20:10:00.000Z');
    if (viewer.credentials.kind !== 'agora') throw new Error('agora');
    expect(Object.keys(decodeAgora(viewer.credentials.token).privileges)).toEqual([String(PRIVILEGE.joinChannel)]);
    expect(decodeAgora(viewer.credentials.token).uid).toBe(viewer.credentials.uid);
  });
});

describe('Cloudflare Stream Live (the default provider)', () => {
  it('is not connected until every Stream setting is set', async () => {
    const { env } = await streamKeys();
    expect(readLiveProvider('cloudflare_stream', () => undefined)).toBeNull();
    expect(readLiveProvider('cloudflare_stream', (k) => (k === 'CLOUDFLARE_STREAM_KEY_JWK' ? undefined : env[k]))).toBeNull();
    expect(readLiveProvider('cloudflare_stream', (k) => env[k])?.name).toBe('cloudflare_stream');
    expect(readLiveProvider('zoom', (k) => env[k])).toBeNull();
  });

  it('asks for a live input with signed playback, no recording and only our site', async () => {
    const { config } = await streamKeys();
    const r = createLiveInputRequest(config, { sessionId: SESSION, title: '  Night shoot  ', appOrigin: 'https://community.theindiefilmcollective.org, http://localhost:5173' });
    expect(r.url).toBe(`https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/stream/live_inputs`);
    expect(r.init.method).toBe('POST');
    expect((r.init.headers as Record<string, string>).Authorization).toBe('Bearer test-token-not-real');
    expect(JSON.parse(String(r.init.body))).toEqual({
      meta: { name: 'IFC Live: Night shoot', session: SESSION },
      recording: { mode: 'off', requireSignedURLs: true, allowedOrigins: ['community.theindiefilmcollective.org', 'localhost:5173'] },
    });
  });

  it('accepts a broadcast address only on this account’s Stream host', () => {
    expect(parseLiveInput(liveInputJson(), 'testcode1')).toEqual({ uid: INPUT, whipUrl: WHIP });
    expect(parseLiveInput(liveInputJson('https://evil.example/abc/webRTC/publish'), 'testcode1')).toBeNull();
    expect(parseLiveInput(liveInputJson(WHIP.replace('testcode1', 'othercode')), 'testcode1')).toBeNull();
    expect(parseLiveInput({ success: false }, 'testcode1')).toBeNull();
  });

  it('signs the viewer’s address so only the database’s viewers can play it', async () => {
    const { config, publicKey } = await streamKeys();
    const { whepUrl } = await viewerPlayback(config, INPUT, { seconds: 600, now: new Date('2026-11-13T20:00:00Z') });
    const m = whepUrl.match(/^https:\/\/customer-testcode1\.cloudflarestream\.com\/([^/]+)\/webRTC\/play$/);
    expect(m).not.toBeNull();
    const [head = '', body = '', sig = ''] = m![1]!.split('.');
    const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
    expect(JSON.parse(new TextDecoder().decode(b64(body)))).toMatchObject({ sub: INPUT, exp: Math.floor(Date.parse('2026-11-13T20:10:00Z') / 1000) });
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, b64(sig), new TextEncoder().encode(`${head}.${body}`))).toBe(true);
  });

  it('creates one live input for the host, reuses it, and gives viewers a signed address without calling Cloudflare', async () => {
    const { env } = await streamKeys();
    const provider = readLiveProvider('cloudflare_stream', (k) => env[k])!;
    const store = memoryStore();
    const { f, calls } = fakeFetch(liveInputJson());
    const base = { sessionId: SESSION, title: 'Night shoot', ttlSeconds: 600, store, fetch: f };
    await expect(provider.issuePass({ ...base, role: 'viewer' })).rejects.toEqual(new PassError('The host hasn’t started the camera yet. Try again in a moment.', 409));
    const first = await provider.issuePass({ ...base, role: 'host' });
    expect(first.credentials).toEqual({ kind: 'whip', whipUrl: WHIP });
    expect(store.inputUid).toBe(INPUT);
    expect(calls.map((c) => c.init.method)).toEqual(['POST']);
    await provider.issuePass({ ...base, role: 'host' });
    expect(calls[1]).toMatchObject({ url: expect.stringMatching(new RegExp(`/stream/live_inputs/${INPUT}$`)), init: { method: 'GET' } });
    const viewer = await provider.issuePass({ ...base, role: 'viewer' });
    expect(viewer.credentials.kind).toBe('whep');
    expect(JSON.stringify(viewer)).not.toContain('publish');
    expect(calls).toHaveLength(2);
    await provider.finish({ sessionId: SESSION, title: 'Night shoot', store, fetch: f });
    expect(calls[2]).toMatchObject({ url: expect.stringMatching(new RegExp(`/stream/live_inputs/${INPUT}$`)), init: { method: 'DELETE' } });
  });

  it('refuses a broadcast address it can’t trust', async () => {
    const { env } = await streamKeys();
    const provider = readLiveProvider('cloudflare_stream', (k) => env[k])!;
    const store = memoryStore();
    const { f } = fakeFetch(liveInputJson('https://evil.example/x/webRTC/publish'));
    await expect(provider.issuePass({ sessionId: SESSION, title: 'x', role: 'host', ttlSeconds: 600, store, fetch: f })).rejects.toMatchObject({ status: 502 });
    expect(store.inputUid).toBeNull();
  });
});
