import { describe, expect, it, vi } from 'vitest';
import { mediaConfig, pictureUrl, picturePath, pictureSrcSetFor, signWithWorker } from './provider';
import { createR2UploadAdapter } from './r2Upload';
import { publicPictureUrl } from './upload';
import { SignedUrlCache } from './signedUrls';

const SUPA = 'https://proj.supabase.co';
const WORKER = 'https://ifc-media-staging.example.workers.dev';
const USER = '11111111-2222-4333-8444-555555555555';
const PATH = `space/${USER}/banner/2400/abcdefgh12.webp`;

describe('media switch', () => {
  it('stays on Supabase unless it is set to r2 with a Worker address', () => {
    expect(mediaConfig({ VITE_SUPABASE_URL: SUPA }).backend).toBe('supabase');
    expect(mediaConfig({ VITE_SUPABASE_URL: SUPA, VITE_MEDIA_BACKEND: 'r2' }).backend).toBe('supabase');
    expect(mediaConfig({ VITE_SUPABASE_URL: SUPA, VITE_MEDIA_BACKEND: 'r2', VITE_MEDIA_URL: `${WORKER}/` })).toEqual({ backend: 'r2', supabaseUrl: SUPA, mediaUrl: WORKER });
  });

  it('builds picture addresses for wherever pictures live, and reads addresses from both places back to paths', () => {
    const supa = mediaConfig({ VITE_SUPABASE_URL: SUPA });
    const r2 = mediaConfig({ VITE_SUPABASE_URL: SUPA, VITE_MEDIA_BACKEND: 'r2', VITE_MEDIA_URL: WORKER });
    expect(pictureUrl(supa, PATH)).toBe(publicPictureUrl(SUPA, PATH));
    expect(pictureUrl(r2, PATH)).toBe(`${WORKER}/pictures/${PATH}`);
    // Pictures picked before the switch still save as paths.
    expect(picturePath(r2, publicPictureUrl(SUPA, PATH))).toBe(PATH);
    expect(picturePath(r2, `${WORKER}/pictures/${PATH}`)).toBe(PATH);
    expect(picturePath(r2, `${WORKER}/pictures/../originals/x.png`)).toBeNull();
    expect(picturePath(r2, 'https://elsewhere.example/a.webp')).toBeNull();
    expect(pictureSrcSetFor(r2, PATH)).toBe([2400, 1200, 640].map((w) => `${WORKER}/pictures/space/${USER}/banner/${w}/abcdefgh12.webp ${w}w`).join(', '));
  });

  it('asks the Worker for private links with the member’s sign-in', async () => {
    const r2 = mediaConfig({ VITE_MEDIA_BACKEND: 'r2', VITE_MEDIA_URL: WORKER });
    const f = vi.fn(async () => Response.json({ url: `${WORKER}/files/portfolio/x.webp?exp=1&sig=s`, expiresAt: 5000 }));
    expect(await signWithWorker(r2, 'tok', 'portfolio', 'x.webp', 600, undefined, f as unknown as typeof fetch)).toEqual({ url: `${WORKER}/files/portfolio/x.webp?exp=1&sig=s`, expiresAt: 5000 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${WORKER}/sign`);
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual({ bucket: 'portfolio', path: 'x.webp', ttl: 600 });
    const no = vi.fn(async () => new Response('{}', { status: 403 }));
    await expect(signWithWorker(r2, null, 'portfolio', 'x.webp', 600, undefined, no as unknown as typeof fetch)).rejects.toThrow('can’t be shown');
  });
});

describe('uploading to Cloudflare R2', () => {
  const cfg = mediaConfig({ VITE_SUPABASE_URL: SUPA, VITE_MEDIA_BACKEND: 'r2', VITE_MEDIA_URL: WORKER });
  const signed = new SignedUrlCache(async (bucket, path) => ({ url: `signed:${bucket}/${path}`, expiresAt: Date.now() + 3_600_000 }));
  const session = async () => ({ userId: USER, token: 'tok' });
  const image = () => new File([new Uint8Array(2000)], 'still.webp', { type: 'image/webp' });

  it('sends the image with the incoming path and hands back the public picture address', async () => {
    const f = vi.fn(async () => Response.json({ bucket: 'pictures', path: PATH, width: 2400, height: 800, animated: false, files: [] }));
    const adapter = createR2UploadAdapter({ cfg, target: { purpose: 'picture', kind: 'space', ownerId: USER, slot: 'banner' }, session, signed, fetch: f as unknown as typeof fetch, newId: () => 'abcdefgh12' });
    const out = await adapter.upload(image(), {});
    expect(out).toMatchObject({ url: `${WORKER}/pictures/${PATH}`, path: PATH, bucket: 'pictures', width: 2400, height: 800, kind: 'image' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${WORKER}/upload`);
    const headers = new Headers(init.headers);
    expect(headers.get('X-Upload-Path')).toBe(`${USER}/picture/space/${USER}/banner/abcdefgh12.webp`);
    expect(headers.get('Authorization')).toBe('Bearer tok');
  });

  it('private images come back as signed links', async () => {
    const f = vi.fn(async () => Response.json({ bucket: 'post-images', path: `${USER}/p.webp`, width: 10, height: 10, animated: false, files: [] }));
    const adapter = createR2UploadAdapter({ cfg, target: { purpose: 'post' }, session, signed, fetch: f as unknown as typeof fetch });
    expect((await adapter.upload(image(), {})).url).toBe(`signed:post-images/${USER}/p.webp`);
  });

  it('says plainly what went wrong', async () => {
    const make = (res: Response) => createR2UploadAdapter({ cfg, target: { purpose: 'post' }, session, signed, fetch: (async () => res) as unknown as typeof fetch });
    await expect(make(new Response('{}', { status: 403 })).upload(image(), {})).rejects.toThrow('You can’t upload that here.');
    await expect(make(Response.json({ error: 'That image is too large to use (over 50 megapixels).' }, { status: 413 })).upload(image(), {})).rejects.toThrow('over 50 megapixels');
    const signedOut = createR2UploadAdapter({ cfg, target: { purpose: 'post' }, session: async () => null, signed });
    await expect(signedOut.upload(image(), {})).rejects.toThrow('Sign in to upload.');
    await expect(make(Response.json({})).upload(new File(['x'], 'a.mp3', { type: 'audio/mpeg' }), {})).rejects.toThrow('Only images');
  });
});
