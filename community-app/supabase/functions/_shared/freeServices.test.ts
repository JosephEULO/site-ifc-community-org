/** The free services' server side (Turnstile, Cloudflare Realtime, the shape-only checks), with fakes only. */
import { describe, expect, it } from 'vitest';
import { CHECKABLE, isCheckable, missingForCheck, publicTokenCheck } from './integrations';
import type { EnvReader } from './keys';
import {
  closeTracks, describeRealtimeCheck, isMid, isSessionDescription, isSessionId, newSession, pullTracks, publishTracks, readRealtimeAnswer,
  readRealtimeConfig, renegotiate,
} from './realtime';
import { appHostnames, describeTurnstileCheck, isHumanAction, isTokenShape, readSiteverify, readTurnstileSecret, siteverifyRequest, TURNSTILE_NOT_CONNECTED } from './turnstile';

const env = (v: Record<string, string>): EnvReader => (n) => v[n];
const APP_ID = 'a'.repeat(32);
const SECRET = 'S'.repeat(40);
const config = { appId: APP_ID, appSecret: SECRET };

describe('Turnstile on the server', () => {
  it('reads only a well-formed secret key', () => {
    expect(readTurnstileSecret(env({ TURNSTILE_SECRET_KEY: '0x4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }))).toMatch(/^0x/);
    expect(readTurnstileSecret(env({ TURNSTILE_SECRET_KEY: 'nope' }))).toBeNull();
    expect(readTurnstileSecret(env({}))).toBeNull();
  });

  it('only posts and comments are server-checked actions', () => {
    expect(isHumanAction('post')).toBe(true);
    expect(isHumanAction('comment')).toBe(true);
    expect(isHumanAction('signin')).toBe(false);
  });

  it('accepts token shapes and refuses junk', () => {
    expect(isTokenShape('abc.DEF_123-xyz:1')).toBe(true);
    expect(isTokenShape('short')).toBe(false);
    expect(isTokenShape('a'.repeat(2049))).toBe(false);
    expect(isTokenShape('has space here')).toBe(false);
  });

  it('builds a form siteverify request with an idempotency key', () => {
    const r = siteverifyRequest('0xsecret', 'tok.en.value', '1.2.3.4', 'key-1');
    expect(r.url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const body = r.init.body as URLSearchParams;
    expect(body.get('secret')).toBe('0xsecret');
    expect(body.get('response')).toBe('tok.en.value');
    expect(body.get('remoteip')).toBe('1.2.3.4');
    expect(body.get('idempotency_key')).toBe('key-1');
    expect((siteverifyRequest('s', 't', null, 'k').init.body as URLSearchParams).has('remoteip')).toBe(false);
  });

  it('passes only the right action on the right site', () => {
    const hosts = ['ifc-staging.pages.dev', 'localhost'];
    expect(readSiteverify(200, { success: true, action: 'post', hostname: 'ifc-staging.pages.dev' }, { action: 'post', hostnames: hosts }).ok).toBe(true);
    expect(readSiteverify(200, { success: true, action: 'comment' }, { action: 'post' }).ok).toBe(false);
    expect(readSiteverify(200, { success: true, action: 'post', hostname: 'evil.example' }, { action: 'post', hostnames: hosts }).ok).toBe(false);
    expect(readSiteverify(200, { success: false, 'error-codes': ['timeout-or-duplicate'] }, { action: 'post' }).message).toMatch(/expired/);
    expect(readSiteverify(200, { success: false, 'error-codes': ['invalid-input-secret'] }, { action: 'post' }).message).toBe(TURNSTILE_NOT_CONNECTED);
    expect(readSiteverify(500, null, { action: 'post' }).ok).toBe(false);
  });

  it('reads the app host names from APP_ORIGIN', () => {
    expect(appHostnames('https://ifc-staging.pages.dev, https://x.example')).toEqual(['ifc-staging.pages.dev', 'x.example', 'localhost']);
    expect(appHostnames(undefined)).toEqual([]);
  });

  it('Check connection tells a good secret from a bad one', () => {
    expect(describeTurnstileCheck(200, { success: false, 'error-codes': ['invalid-input-response'] }).ok).toBe(true);
    expect(describeTurnstileCheck(200, { success: false, 'error-codes': ['invalid-input-secret'] }).ok).toBe(false);
    expect(describeTurnstileCheck(503, null).ok).toBe(false);
  });
});

describe('Cloudflare Realtime on the server', () => {
  it('reads the app ID and secret only when both look right', () => {
    expect(readRealtimeConfig(env({ CLOUDFLARE_REALTIME_APP_ID: APP_ID, CLOUDFLARE_REALTIME_APP_SECRET: SECRET }))).toEqual(config);
    expect(readRealtimeConfig(env({ CLOUDFLARE_REALTIME_APP_ID: 'xyz', CLOUDFLARE_REALTIME_APP_SECRET: SECRET }))).toBeNull();
    expect(readRealtimeConfig(env({ CLOUDFLARE_REALTIME_APP_ID: APP_ID }))).toBeNull();
  });

  it('checks session descriptions, ids and mids', () => {
    expect(isSessionDescription({ type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 0.0.0.0' }, 'offer')).toBe(true);
    expect(isSessionDescription({ type: 'answer', sdp: 'v=0\r\no=- 1 1 IN IP4 0.0.0.0' }, 'offer')).toBe(false);
    expect(isSessionDescription({ type: 'offer', sdp: 'not sdp at all' })).toBe(false);
    expect(isSessionId('abcDEF12_-')).toBe(true);
    expect(isSessionId('../../x')).toBe(false);
    expect(isMid('0')).toBe(true);
    expect(isMid('a b')).toBe(false);
  });

  it('builds each API call with the secret and the right path', () => {
    const s = newSession(config);
    expect(s.url).toBe(`https://rtc.live.cloudflare.com/v1/apps/${APP_ID}/sessions/new`);
    expect((s.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
    const offer = { type: 'offer' as const, sdp: 'v=0 offer sdp' };
    const pub = publishTracks(config, 'sess12345', offer, [{ mid: '0', trackName: 'audio' }]);
    expect(pub.url).toMatch(/\/sessions\/sess12345\/tracks\/new$/);
    expect(JSON.parse(pub.init.body as string)).toEqual({ sessionDescription: offer, tracks: [{ location: 'local', mid: '0', trackName: 'audio' }] });
    const pull = pullTracks(config, 'recv12345', [{ sessionId: 'pub123456', trackName: 'video' }]);
    expect(JSON.parse(pull.init.body as string).tracks[0]).toEqual({ location: 'remote', sessionId: 'pub123456', trackName: 'video' });
    expect(renegotiate(config, 'recv12345', { type: 'answer', sdp: 'v=0 x' }).init.method).toBe('PUT');
    expect(JSON.parse(closeTracks(config, 'recv12345', ['1', '2']).init.body as string)).toEqual({ tracks: [{ mid: '1' }, { mid: '2' }], force: true });
  });

  it('reads answers and errors in plain words', () => {
    expect(readRealtimeAnswer(401, {}).error).toMatch(/secret/);
    expect(readRealtimeAnswer(200, { errorCode: 'x' }).ok).toBe(false);
    const a = readRealtimeAnswer(200, { sessionId: 'abc12345', requiresImmediateRenegotiation: true, tracks: [{ mid: '1', trackName: 'video', errorCode: 'bad' }] });
    expect(a.ok).toBe(true);
    expect(a.requiresImmediateRenegotiation).toBe(true);
    expect(a.tracks?.[0]?.error).toBeTruthy();
    expect(describeRealtimeCheck(201, { sessionId: 'abc12345' }).ok).toBe(true);
    expect(describeRealtimeCheck(403, {}).ok).toBe(false);
  });
});

describe('Check connection for the new services', () => {
  it('all four can be checked', () => {
    for (const s of ['turnstile', 'posthog', 'cloudflare_realtime', 'cloudflare_web_analytics']) expect(isCheckable(s)).toBe(true);
    expect(CHECKABLE).toContain('cloudflare_web_analytics');
  });

  it('names what is missing', () => {
    expect(missingForCheck('turnstile', env({}))?.message).toMatch(/Turnstile secret/);
    expect(missingForCheck('cloudflare_realtime', env({}))?.message).toMatch(/app ID and app secret/);
    expect(missingForCheck('posthog', env({}))).toBeNull();
  });

  it('checks the public tokens by shape', () => {
    expect(publicTokenCheck('posthog', env({ POSTHOG_PROJECT_TOKEN: 'phc_' + 'a'.repeat(30), POSTHOG_REGION: 'eu' })).message).toMatch(/EU/);
    expect(publicTokenCheck('posthog', env({ POSTHOG_PROJECT_TOKEN: 'nope' })).ok).toBe(false);
    expect(publicTokenCheck('cloudflare_web_analytics', env({ CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'f'.repeat(32) })).ok).toBe(true);
    expect(publicTokenCheck('cloudflare_web_analytics', env({ CLOUDFLARE_WEB_ANALYTICS_TOKEN: '{"token": "x"}' })).ok).toBe(false);
  });
});
