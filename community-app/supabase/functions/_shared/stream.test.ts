/**
 * The Cloudflare Stream pieces that need no Cloudflare account: settings from the environment, the
 * requests the stream-video function would send, playback tokens signed with a test key, and caption
 * checks. Nothing here talks to Cloudflare.
 */
import { describe, expect, it } from 'vitest';
import { captionProblem, captionUploadRequest, directUploadRequest, parseDirectUpload, playbackUrls, readStreamConfig, signPlaybackToken, type StreamConfig } from './stream';

const UID = '0123456789abcdef0123456789abcdef';

async function testConfig(): Promise<{ config: StreamConfig; publicKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    config: { accountId: 'a'.repeat(32), apiToken: 'test-token-not-real', keyId: 'b'.repeat(32), keyJwkBase64: btoa(JSON.stringify(jwk)), customerCode: 'testcode1' },
    publicKey: pair.publicKey,
  };
}

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

describe('Stream settings', () => {
  it('are "not connected yet" until every value is in the environment', () => {
    expect(readStreamConfig(() => undefined)).toBeNull();
    const env: Record<string, string> = {
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_STREAM_API_TOKEN: 't', CLOUDFLARE_STREAM_KEY_ID: 'k',
      CLOUDFLARE_STREAM_KEY_JWK: 'e30=', CLOUDFLARE_STREAM_CUSTOMER_CODE: 'abc123',
    };
    expect(readStreamConfig((k) => env[k])).toMatchObject({ accountId: 'a'.repeat(32), customerCode: 'abc123' });
    expect(readStreamConfig((k) => (k === 'CLOUDFLARE_STREAM_KEY_JWK' ? undefined : env[k]))).toBeNull();
    expect(readStreamConfig((k) => (k === 'CLOUDFLARE_ACCOUNT_ID' ? 'not-an-account' : env[k]))).toBeNull();
  });
});

describe('direct creator uploads', () => {
  it('ask for a signed-only video with a one-hour upload address', async () => {
    const { config } = await testConfig();
    const { url, init } = directUploadRequest(config, { title: '  Rough Cuts recap  ', creatorId: 'u1', maxDurationSeconds: 99_999, now: new Date('2026-11-12T10:00:00Z') });
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/stream/direct_upload`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-token-not-real');
    expect(JSON.parse(init.body as string)).toEqual({ maxDurationSeconds: 14_400, requireSignedURLs: true, creator: 'u1', expiry: '2026-11-12T11:00:00.000Z', meta: { name: 'Rough Cuts recap' } });
  });

  it('accept only a real upload address back', () => {
    expect(parseDirectUpload({ success: true, result: { uid: UID, uploadURL: `https://upload.videodelivery.net/${UID}` } })).toEqual({ uid: UID, uploadUrl: `https://upload.videodelivery.net/${UID}` });
    expect(parseDirectUpload({ success: true, result: { uid: UID, uploadURL: 'https://evil.example/upload' } })).toBeNull();
    expect(parseDirectUpload({ success: false, errors: [{ message: 'nope' }] })).toBeNull();
  });
});

describe('signed playback', () => {
  it('signs a short-lived RS256 token for one video that the public key verifies', async () => {
    const { config, publicKey } = await testConfig();
    const now = new Date('2026-11-12T10:00:00Z');
    const { token, expiresAt } = await signPlaybackToken(config, UID, { seconds: 600, now });
    const [head, body, sig] = token.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromB64url(head!)))).toEqual({ alg: 'RS256', kid: config.keyId });
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(body!)));
    expect(claims).toMatchObject({ sub: UID, kid: config.keyId, exp: now.getTime() / 1000 + 600 });
    expect(expiresAt).toBe(now.getTime() + 600_000);
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, fromB64url(sig!), new TextEncoder().encode(`${head}.${body}`))).toBe(true);
    await expect(signPlaybackToken(config, 'not-a-video')).rejects.toThrow();
  });

  it('plays from the account’s own Stream address', () => {
    expect(playbackUrls('testcode1', 'TOKEN', 12.4)).toEqual({
      iframe: 'https://customer-testcode1.cloudflarestream.com/TOKEN/iframe',
      hls: 'https://customer-testcode1.cloudflarestream.com/TOKEN/manifest/video.m3u8',
      thumbnail: 'https://customer-testcode1.cloudflarestream.com/TOKEN/thumbnails/thumbnail.jpg?time=12s&height=720',
    });
  });
});

describe('caption files', () => {
  it('must be WebVTT, up to 1 MB, with a language', async () => {
    expect(captionProblem('en', 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello')).toBeNull();
    expect(captionProblem('pt-BR', '﻿WEBVTT - Portuguese\n')).toBeNull();
    expect(captionProblem('english', 'WEBVTT\n')).toMatch(/language/);
    expect(captionProblem('en', '1\n00:00:00,000 --> 00:00:02,000\nHello')).toMatch(/WebVTT/); // an .srt file
    expect(captionProblem('en', `WEBVTT\n${'a'.repeat(1024 * 1024)}`)).toMatch(/1 MB/);
    const { config } = await testConfig();
    const { url, init } = captionUploadRequest(config, UID, 'en', 'WEBVTT\n');
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/stream/${UID}/captions/en`);
    expect(init.method).toBe('PUT');
    expect(init.body).toBeInstanceOf(FormData);
  });
});
