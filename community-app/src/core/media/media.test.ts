/**
 * Milestone 4, the app side: upload paths, the Supabase upload adapter (with a stand-in client), signed
 * links renewed before they run out, and the Cloudflare Stream adapter (mock, and the real one with a
 * stand-in client). Nothing here talks to Supabase or Cloudflare.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCloudflareStreamAdapter, createMockStreamAdapter, createSupabaseUploadAdapter, incomingPath, newFileId, pictureSrcSet,
  picturePathFromUrl, publicPictureUrl, SignedUrlCache, STREAM_NOT_CONNECTED, streamUploadAdapter, type StorageClient, type UploadTarget,
} from '@/core/media';

const ME = '11111111-2222-4333-8444-555555555555';
const SPACE = '99999999-8888-4777-8666-555555555555';
const BASE = 'https://project.supabase.co';
const file = (name: string, type: string, size = 2048, body?: string) => new File([body ?? new Uint8Array(size)], name, { type });

afterEach(() => { vi.useRealTimers(); });

describe('upload paths', () => {
  it('match the storage rules for each purpose', () => {
    expect(incomingPath({ purpose: 'post' }, ME, 'abcdefgh12', 'jpg')).toBe(`${ME}/post/abcdefgh12.jpg`);
    expect(incomingPath({ purpose: 'portfolio' }, ME, 'abcdefgh12', 'png')).toBe(`${ME}/portfolio/abcdefgh12.png`);
    expect(incomingPath({ purpose: 'picture', kind: 'space', ownerId: SPACE, slot: 'banner' }, ME, 'abcdefgh12', 'webp')).toBe(`${ME}/picture/space/${SPACE}/banner/abcdefgh12.webp`);
    expect(newFileId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('turn public pictures into addresses and back, with a srcset for each size', () => {
    const path = `space/${SPACE}/banner/2400/abcdefgh12.webp`;
    const url = publicPictureUrl(`${BASE}/`, path);
    expect(url).toBe(`${BASE}/storage/v1/object/public/pictures/${path}`);
    expect(picturePathFromUrl(BASE, url)).toBe(path);
    expect(picturePathFromUrl(BASE, 'https://elsewhere.example/a.webp')).toBeNull();
    expect(picturePathFromUrl(BASE, 'blob:test/1')).toBeNull();
    expect(pictureSrcSet(BASE, path)).toBe([2400, 1200, 640].map((w) => `${BASE}/storage/v1/object/public/pictures/space/${SPACE}/banner/${w}/abcdefgh12.webp ${w}w`).join(', '));
  });
});

function fakeClient(opts: { user?: string | null; uploadError?: string; fnError?: { message: string; body?: unknown }; result?: unknown } = {}) {
  const calls: { uploads: [string, string, string][]; removed: string[][]; invoked: [string, unknown][] } = { uploads: [], removed: [], invoked: [] };
  const client: StorageClient = {
    auth: { getUser: async () => ({ data: { user: opts.user === null ? null : { id: opts.user ?? ME } } }) },
    storage: {
      from: (bucket) => ({
        upload: async (path, _file, o) => { calls.uploads.push([bucket, path, o.contentType]); return { error: opts.uploadError ? { message: opts.uploadError } : null }; },
        remove: async (paths) => { calls.removed.push(paths); return {}; },
      }),
    },
    functions: {
      invoke: async (name, o) => {
        calls.invoked.push([name, o.body]);
        if (opts.fnError) return { data: null, error: { message: opts.fnError.message, context: { json: async () => opts.fnError!.body } } };
        return { data: opts.result, error: null };
      },
    },
  };
  return { client, calls };
}

const signedFor = () => new SignedUrlCache(async (bucket, path, ttl) => ({ url: `${BASE}/sign/${bucket}/${path}?token=t`, expiresAt: Date.now() + ttl * 1000 }));

describe('the Supabase upload adapter', () => {
  const post: UploadTarget = { purpose: 'post' };

  it('puts the image in incoming, has the Edge Function optimise it, and returns a signed link to the result', async () => {
    const { client, calls } = fakeClient({ result: { bucket: 'post-images', path: `${ME}/abcdefgh12.webp`, width: 2560, height: 1440, animated: false, files: [] } });
    const adapter = createSupabaseUploadAdapter({ client, target: post, supabaseUrl: BASE, signed: signedFor(), newId: () => 'abcdefgh12' });
    const progress: number[] = [];
    const out = await adapter.upload(file('set.jpg', 'image/jpeg'), { onProgress: (p) => progress.push(p.loaded / p.total) });
    expect(calls.uploads).toEqual([['incoming', `${ME}/post/abcdefgh12.jpg`, 'image/jpeg']]);
    expect(calls.invoked).toEqual([['optimise-image', { path: `${ME}/post/abcdefgh12.jpg` }]]);
    expect(out).toMatchObject({ kind: 'image', path: `${ME}/abcdefgh12.webp`, bucket: 'post-images', width: 2560, url: `${BASE}/sign/post-images/${ME}/abcdefgh12.webp?token=t` });
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
  });

  it('gives banners and pictures their public address', async () => {
    const path = `profile/${ME}/avatar/800/abcdefgh12.webp`;
    const { client, calls } = fakeClient({ result: { bucket: 'pictures', path, width: 800, height: 800, animated: false, files: [] } });
    const adapter = createSupabaseUploadAdapter({ client, target: { purpose: 'picture', kind: 'profile', ownerId: ME, slot: 'avatar' }, supabaseUrl: BASE, signed: signedFor(), newId: () => 'abcdefgh12' });
    const out = await adapter.upload(file('me.png', 'image/png'), {});
    expect(calls.uploads[0]![1]).toBe(`${ME}/picture/profile/${ME}/avatar/abcdefgh12.png`);
    expect(out.url).toBe(publicPictureUrl(BASE, path));
  });

  it('refuses video, audio and images over 10 MB before anything is sent', async () => {
    const { client, calls } = fakeClient();
    const adapter = createSupabaseUploadAdapter({ client, target: post, supabaseUrl: BASE, signed: signedFor() });
    await expect(adapter.upload(file('clip.mp4', 'video/mp4'), {})).rejects.toThrow(/Only images/);
    await expect(adapter.upload(file('song.mp3', 'audio/mpeg'), {})).rejects.toThrow(/Only images/);
    await expect(adapter.upload(file('huge.jpg', 'image/jpeg', 10 * 1024 * 1024 + 1), {})).rejects.toThrow(/10 MB/);
    expect(calls.uploads).toEqual([]);
  });

  it('says plainly when the rules refuse, when signed out, and what the Edge Function said', async () => {
    const refused = fakeClient({ uploadError: 'new row violates row-level security policy' });
    await expect(createSupabaseUploadAdapter({ client: refused.client, target: post, supabaseUrl: BASE, signed: signedFor() }).upload(file('a.jpg', 'image/jpeg'), {}))
      .rejects.toMatchObject({ message: 'You can’t upload that here.', retryable: false });
    const signedOut = fakeClient({ user: null });
    await expect(createSupabaseUploadAdapter({ client: signedOut.client, target: post, supabaseUrl: BASE, signed: signedFor() }).upload(file('a.jpg', 'image/jpeg'), {}))
      .rejects.toThrow(/Sign in/);
    const bad = fakeClient({ fnError: { message: 'Edge Function returned a non-2xx status code', body: { error: 'That file isn’t a JPG, PNG, WebP, GIF or AVIF image.' } } });
    await expect(createSupabaseUploadAdapter({ client: bad.client, target: post, supabaseUrl: BASE, signed: signedFor() }).upload(file('a.jpg', 'image/jpeg'), {}))
      .rejects.toThrow(/isn’t a JPG/);
  });

  it('cancels: the incoming file is removed and nothing is processed', async () => {
    const { client, calls } = fakeClient();
    const controller = new AbortController();
    const adapter = createSupabaseUploadAdapter({ client, target: post, supabaseUrl: BASE, signed: signedFor(), newId: () => 'abcdefgh12' });
    const pending = adapter.upload(file('a.jpg', 'image/jpeg'), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow(/cancelled/);
    expect(calls.removed).toEqual([[`${ME}/post/abcdefgh12.jpg`]]);
    expect(calls.invoked).toEqual([]);
  });
});

describe('signed links for private images', () => {
  function cache() {
    vi.useFakeTimers({ now: new Date('2026-11-12T10:00:00Z') });
    let n = 0;
    const signer = vi.fn(async (_b: string, path: string, ttl: number) => ({ url: `https://signed/${path}?v=${++n}`, expiresAt: Date.now() + ttl * 1000 }));
    return { signer, cache: new SignedUrlCache(signer, { ttlSeconds: 600, refreshBeforeSeconds: 60 }) };
  }

  it('reuses a link while it has time left, and asks once for many readers', async () => {
    const { signer, cache: c } = cache();
    const [a, b] = await Promise.all([c.get('post-images', 'p/1.webp'), c.get('post-images', 'p/1.webp')]);
    expect(a).toBe(b);
    expect(await c.get('post-images', 'p/1.webp')).toBe(a);
    expect(signer).toHaveBeenCalledTimes(1);
    expect(signer).toHaveBeenCalledWith('post-images', 'p/1.webp', 600);
    vi.setSystemTime(Date.now() + 545_000); // under a minute left: time for a new one
    expect(await c.get('post-images', 'p/1.webp')).not.toBe(a);
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it('renews a link on screen before it runs out, and stops when nobody is watching', async () => {
    const { signer, cache: c } = cache();
    const seen: string[] = [];
    const stop = c.watch('post-images', 'p/2.webp', (url) => seen.push(url));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual(['https://signed/p/2.webp?v=1']);
    await vi.advanceTimersByTimeAsync(539_000);
    expect(seen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000); // 540 s: 60 s before the 600 s link expires
    expect(seen).toEqual(['https://signed/p/2.webp?v=1', 'https://signed/p/2.webp?v=2']);
    stop();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it('tells the screen when a link can’t be had (the reader may no longer see the post)', async () => {
    const c = new SignedUrlCache(async () => { throw new Error('Object not found'); });
    const onError = vi.fn();
    c.watch('post-images', 'p/3.webp', () => {}, onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  });
});

describe('Cloudflare Stream', () => {
  it('the mock says it isn’t connected, makes Stream-like ids and keeps the video in this browser', async () => {
    const stream = createMockStreamAdapter({ tickMs: 1, steps: 2 });
    expect(stream.connected).toBe(false);
    expect(stream.label).toBe(STREAM_NOT_CONNECTED);
    expect(STREAM_NOT_CONNECTED).toBe('Not connected yet: Cloudflare Stream');
    const { uid, uploadUrl } = await stream.createUpload({ title: 'Rough Cuts recap' });
    expect(uid).toMatch(/^[a-f0-9]{32}$/);
    const progress: number[] = [];
    await stream.uploadVideo(uploadUrl, file('recap.mp4', 'video/mp4'), { onProgress: (p) => progress.push(p.loaded / p.total) });
    expect(progress.at(-1)).toBe(1);
    expect((await stream.playback(uid)).src).toMatch(/^blob:/);
    expect(await stream.thumbnailUrl(uid)).toBeUndefined();
    await expect(stream.createUpload({ title: '  ' })).rejects.toThrow(/title/);
    await expect(stream.playback('f'.repeat(32))).rejects.toThrow(/can’t be found/);
  });

  it('the mock takes WebVTT captions in a language, and nothing else', async () => {
    const stream = createMockStreamAdapter({ tickMs: 1, steps: 1 });
    const { uid } = await stream.createUpload({ title: 'Recap' });
    await expect(stream.addCaptions(uid, 'en', file('subs.srt', 'text/plain', 0, '1\n00:00:00,000 --> 00:00:02,000\nHi'))).rejects.toThrow(/WebVTT/);
    await expect(stream.addCaptions(uid, 'English', file('subs.vtt', 'text/vtt', 0, 'WEBVTT\n'))).rejects.toThrow(/language/);
    await stream.addCaptions(uid, 'en', file('subs.vtt', 'text/vtt', 0, 'WEBVTT\n\n00:00.000 --> 00:02.000\nHi'));
    expect(stream.captionsOf(uid)).toEqual(['en']);
  });

  it('Super Admin uploads come back with their Stream id', async () => {
    const out = await streamUploadAdapter(createMockStreamAdapter({ tickMs: 1, steps: 1 })).upload(file('night.mov', 'video/quicktime'), {});
    expect(out).toMatchObject({ kind: 'video', name: 'night.mov' });
    expect(out.streamUid).toMatch(/^[a-f0-9]{32}$/);
    expect(out.url).toMatch(/^blob:/);
  });

  it('the real adapter goes only through the stream-video Edge Function, and only to Stream’s upload host', async () => {
    const invoked: [string, unknown][] = [];
    const client = { functions: { invoke: async (name: string, o: { body: unknown }) => { invoked.push([name, o.body]); return { data: { uid: 'a'.repeat(32), uploadUrl: `https://upload.videodelivery.net/${'a'.repeat(32)}` }, error: null }; } } };
    const posted: string[] = [];
    const fetcher = (async (url: string) => { posted.push(url); return new Response(null, { status: 200 }); }) as unknown as typeof fetch;
    const stream = createCloudflareStreamAdapter(client, fetcher);
    const { uploadUrl } = await stream.createUpload({ title: 'Recap' });
    await stream.uploadVideo(uploadUrl, file('r.mp4', 'video/mp4'));
    await expect(stream.uploadVideo('https://evil.example/upload', file('r.mp4', 'video/mp4'))).rejects.toThrow(/can’t be used/);
    await stream.addCaptions('a'.repeat(32), 'en', file('en.vtt', 'text/vtt', 0, 'WEBVTT\n'));
    expect(invoked).toEqual([
      ['stream-video', { action: 'create-upload', title: 'Recap' }],
      ['stream-video', { action: 'add-captions', uid: 'a'.repeat(32), language: 'en', vtt: 'WEBVTT\n' }],
    ]);
    expect(posted).toEqual([`https://upload.videodelivery.net/${'a'.repeat(32)}`]);
  });

  it('the real adapter says "not connected yet" when Stream isn’t switched on', async () => {
    const client = { functions: { invoke: async () => ({ data: null, error: { message: 'Edge Function returned 503: Not connected yet: Cloudflare Stream' } }) } };
    await expect(createCloudflareStreamAdapter(client).playback('a'.repeat(32))).rejects.toThrow(STREAM_NOT_CONNECTED);
  });
});
