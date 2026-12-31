import { describe, expect, it } from 'vitest';
import { handle, type Deps } from '../src/index';
import type { Env, R2Bucket } from '../src/env';
import { signFile, verifyFile } from '../src/signing';

const USER = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const PROFILE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

/** A PNG header that says width × height (the checks read headers only). */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

function fakeR2() {
  const files = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const bucket: R2Bucket = {
    async get(key) {
      const f = files.get(key);
      return f ? { body: new Blob([f.bytes as Uint8Array<ArrayBuffer>]).stream(), httpEtag: '"e"', size: f.bytes.length, httpMetadata: { contentType: f.contentType } } : null;
    },
    async head(key) { const f = files.get(key); return f ? { size: f.bytes.length } : null; },
    async put(key, value, options) { files.set(key, { bytes: value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBuffer), contentType: options?.httpMetadata?.contentType }); },
    async delete() {},
  };
  return { files, bucket };
}

function setup(opts: { canUpload?: boolean; canRead?: boolean; signedIn?: boolean } = {}) {
  const r2 = fakeR2();
  const made: { width?: number; height?: number }[] = [];
  const env: Env = {
    MEDIA: r2.bucket,
    IMAGES: {
      input() {
        const t = {
          size: {} as { width?: number; height?: number },
          transform(o: { width?: number; height?: number }) { t.size = o; return t; },
          async output() { made.push(t.size); return { response: () => new Response(new Uint8Array([1, 2, 3])) }; },
        };
        return t;
      },
    },
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    APP_ORIGINS: 'https://ifc-staging.pages.dev',
    MEDIA_SIGNING_KEY: 'test-key',
  };
  const calls: { url: string; body?: string; auth?: string }[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('Authorization') ?? undefined;
    calls.push({ url, body: init?.body as string | undefined, auth });
    if (url.endsWith('/auth/v1/user')) return opts.signedIn === false ? new Response('{}', { status: 401 }) : Response.json({ id: USER });
    if (url.endsWith('/rpc/can_upload_media')) return Response.json(opts.canUpload ?? true);
    if (url.endsWith('/rpc/can_read_media')) return Response.json(opts.canRead ?? true);
    if (url.includes('/storage/v1/object/public/pictures/old/')) return new Response(new Uint8Array([4, 4]), { headers: { 'Content-Type': 'image/webp' } });
    if (url.endsWith('/storage/v1/object/sign/portfolio/old.webp?token=t')) return new Response(new Uint8Array([5]), { headers: { 'Content-Type': 'image/webp' } });
    if (url.includes('/storage/v1/object/sign/portfolio/') && url.includes('/old')) return auth === 'Bearer member' ? Response.json({ signedURL: '/object/sign/portfolio/old.webp?token=t' }) : new Response('{}', { status: 400 });
    return new Response('?', { status: 500 });
  }) as typeof fetch;
  const deps: Deps = { fetch: fetchFake, now: () => 1_800_000_000_000 };
  return { env, deps, r2, made, calls };
}

const uploadReq = (path: string, bytes: Uint8Array, token = 'member-token') =>
  new Request('https://media.example/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Upload-Path': path, Origin: 'https://ifc-staging.pages.dev' }, body: bytes as Uint8Array<ArrayBuffer> });

describe('media Worker: uploads', () => {
  it('makes the three banner sizes as WebP, keeps the original, and answers like the Edge Function', async () => {
    const { env, deps, r2, made, calls } = setup();
    const res = await handle(uploadReq(`${USER}/picture/profile/${PROFILE}/banner/abcdefgh12.png`, png(3000, 1000)), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://ifc-staging.pages.dev');
    const body = await res.json() as { bucket: string; path: string; width: number; height: number; files: { path: string }[] };
    expect(body.bucket).toBe('pictures');
    expect(body.path).toBe(`profile/${PROFILE}/banner/2400/abcdefgh12.webp`);
    expect([body.width, body.height]).toEqual([2400, 800]);
    expect(made).toEqual([{ width: 2400, height: 800, fit: 'scale-down' }, { width: 1200, height: 400, fit: 'scale-down' }, { width: 640, height: 213, fit: 'scale-down' }]);
    expect([...r2.files.keys()].sort()).toEqual([
      `originals/pictures/profile/${PROFILE}/banner/abcdefgh12.png`,
      `pictures/profile/${PROFILE}/banner/1200/abcdefgh12.webp`,
      `pictures/profile/${PROFILE}/banner/2400/abcdefgh12.webp`,
      `pictures/profile/${PROFILE}/banner/640/abcdefgh12.webp`,
    ]);
    // Permission was asked with the member's own sign-in.
    const ask = calls.find((c) => c.url.endsWith('/rpc/can_upload_media'))!;
    expect(ask.auth).toBe('Bearer member-token');
    expect(JSON.parse(ask.body!)).toEqual({ path: `${USER}/picture/profile/${PROFILE}/banner/abcdefgh12.png` });
  });

  it('a post picture goes to post-images at its size cap', async () => {
    const { env, deps, r2 } = setup();
    const res = await handle(uploadReq(`${USER}/post/postpic0001.png`, png(1000, 800)), env, deps);
    const body = await res.json() as { bucket: string; path: string };
    expect(body).toMatchObject({ bucket: 'post-images', path: `${USER}/postpic0001.webp`, width: 1000, height: 800 });
    expect(r2.files.get(`post-images/${USER}/postpic0001.webp`)?.contentType).toBe('image/webp');
  });

  it('a profile photo goes to portfolio as one WebP, and only a still JPG, PNG or WebP is taken (PROFILE-PHOTOS-001)', async () => {
    const { env, deps, r2 } = setup();
    const res = await handle(uploadReq(`${USER}/portfolio/headshot01.png`, png(1600, 2000)), env, deps);
    expect(await res.json()).toMatchObject({ bucket: 'portfolio', path: `${USER}/headshot01.webp` });
    expect([...r2.files.keys()].sort()).toEqual([`originals/portfolio/${USER}/headshot01.png`, `portfolio/${USER}/headshot01.webp`]);
    const gif = new Uint8Array([...new TextEncoder().encode('GIF89a'), 2, 0, 2, 0, 0, 0, 0, 0x3b]);
    const refused = await handle(uploadReq(`${USER}/portfolio/headshot02.png`, gif), env, deps);
    expect(refused.status).toBe(415);
    expect(await refused.json()).toMatchObject({ error: 'Profile photos can be JPG, PNG or WebP.' });
    expect(r2.files.size).toBe(2);
  });

  it('refuses visitors, other members’ folders, what the database says no to, and non-images', async () => {
    let s = setup({ signedIn: false });
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(401);
    s = setup({ canUpload: false });
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(403);
    s = setup();
    expect((await handle(uploadReq(`${OTHER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(400);
    const notImage = await handle(uploadReq(`${USER}/post/postpic0001.png`, new TextEncoder().encode('<svg></svg>')), s.env, s.deps);
    expect(notImage.status).toBe(415);
    expect(s.r2.files.size).toBe(0);
  });
});

describe('media Worker: reading files', () => {
  it('serves public pictures with a long cache', async () => {
    const { env, deps, r2 } = setup();
    r2.files.set('pictures/profile/x/avatar/400/a.webp', { bytes: new Uint8Array([9]), contentType: 'image/webp' });
    const res = await handle(new Request('https://media.example/pictures/profile/x/avatar/400/a.webp'), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('Cache-Control')).toContain('immutable');
    expect((await handle(new Request('https://media.example/pictures/../originals/x.png'), env, deps)).status).toBe(404);
  });

  it('signs a private link only when the database says yes, and the link opens that one file until it runs out', async () => {
    const { env, deps, r2, calls } = setup();
    r2.files.set(`post-images/${USER}/postpic0001.webp`, { bytes: new Uint8Array([7]), contentType: 'image/webp' });
    const res = await handle(new Request('https://media.example/sign', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ bucket: 'post-images', path: `${USER}/postpic0001.webp`, ttl: 99999 }) }), env, deps);
    const { url, expiresAt } = await res.json() as { url: string; expiresAt: number };
    expect(expiresAt).toBe(1_800_000_000_000 + 3600_000); // capped at an hour
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ bucket: 'post-images', path: `${USER}/postpic0001.webp` });
    const opened = await handle(new Request(url), env, deps);
    expect(opened.status).toBe(200);
    expect(opened.headers.get('Cache-Control')).toContain('private');
    // Tampered (another file with the same signature) or expired links don't open.
    expect((await handle(new Request(url.replace('postpic0001', 'postpic0002')), env, deps)).status).toBe(403);
    expect((await handle(new Request(url), env, { ...deps, now: () => 1_800_000_000_000 + 7200_000 })).status).toBe(403);
  });

  it('says no when the database says no, and never signs public or unknown buckets', async () => {
    const s = setup({ canRead: false });
    const no = await handle(new Request('https://media.example/sign', { method: 'POST', body: JSON.stringify({ bucket: 'portfolio', path: `${USER}/a.webp` }) }), s.env, s.deps);
    expect(no.status).toBe(403);
    const visitorAsk = s.calls.at(-1)!;
    expect(visitorAsk.auth).toBe('Bearer anon');
    const ok = setup();
    for (const bucket of ['pictures', 'incoming', 'secrets']) {
      expect((await handle(new Request('https://media.example/sign', { method: 'POST', body: JSON.stringify({ bucket, path: 'a/b.webp' }) }), ok.env, ok.deps)).status).toBe(400);
    }
  });

  it('a download link names the file', async () => {
    const { env, deps, r2 } = setup();
    r2.files.set('resources/r1/v2/guide.pdf', { bytes: new Uint8Array([1]), contentType: 'application/pdf' });
    const res = await handle(new Request('https://media.example/sign', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ bucket: 'resources', path: 'r1/v2/guide.pdf', ttl: 300, download: 'Lighting "Guide".pdf' }) }), env, deps);
    const { url } = await res.json() as { url: string };
    const opened = await handle(new Request(url), env, deps);
    expect(opened.headers.get('Content-Disposition')).toBe('attachment; filename="Lighting _Guide_.pdf"');
  });
});

describe('media Worker: sign-up photos (signup/) are never served', () => {
  // Sign-up photos from the website sit in the same bucket under signup/<uuid>.jpg (PHOTO-001). Only the
  // admin card reads them, through the data service; this Worker must never hand one out or take one in.
  const KEY = '0123abcd-0123-4567-89ab-0123456789ab.jpg';
  it('no public, signed, or upload route reaches signup/, in either sign-in mode', async () => {
    for (const mode of [undefined, 'data']) {
      const { env, deps, r2 } = setup();
      if (mode) env.MEDIA_AUTH = mode;
      r2.files.set(`signup/${KEY}`, { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' });
      const get = (path: string) => handle(new Request(`https://media.example${path}`), env, deps);
      expect((await get(`/pictures/signup/${KEY}`)).status).toBe(404);
      expect((await get(`/pictures/../signup/${KEY}`)).status).toBe(404);
      expect((await get(`/pictures/%2E%2E/signup/${KEY}`)).status).toBe(404);
      const forged = await signFile('test-key', 'signup', KEY, 1_800_000_000 + 600, '');
      expect((await get(`/files/signup/${KEY}?${forged}`)).status).toBe(404);
      const signed = await handle(new Request('https://media.example/sign', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ bucket: 'signup', path: KEY }) }), env, deps);
      expect(signed.status).toBe(400);
      const before = r2.files.size;
      const up = await handle(uploadReq(`signup/${KEY}`, new Uint8Array([0xff, 0xd8, 0xff])), env, deps);
      expect(up.status).toBeGreaterThanOrEqual(400);
      expect(r2.files.size).toBe(before);
    }
  });
});

describe('media Worker: files from before the switch', () => {
  it('a public picture still only in Supabase is copied into R2 the first time it is shown', async () => {
    const { env, deps, r2 } = setup();
    const res = await handle(new Request('https://media.example/pictures/old/avatar/400/a.webp'), env, deps);
    expect(res.status).toBe(200);
    expect(r2.files.get('pictures/old/avatar/400/a.webp')?.bytes).toEqual(new Uint8Array([4, 4]));
    expect((await handle(new Request('https://media.example/pictures/missing/a.webp'), env, deps)).status).toBe(404);
  });

  it('a private file is copied with the asker’s own sign-in, so Supabase’s rules still decide', async () => {
    const { env, deps, r2 } = setup();
    const sign = (token: string) => handle(new Request('https://media.example/sign', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ bucket: 'portfolio', path: `${USER}/old.webp` }) }), env, deps);
    expect((await sign('stranger')).status).toBe(404);
    expect(r2.files.size).toBe(0);
    expect((await sign('member')).status).toBe(200);
    expect(r2.files.get(`portfolio/${USER}/old.webp`)?.contentType).toBe('image/webp');
  });
});

describe('signing', () => {
  it('a signature is tied to bucket, path, expiry and download name', async () => {
    const q = new URLSearchParams(await signFile('k', 'portfolio', 'a/b.webp', 2000, ''));
    expect(await verifyFile('k', 'portfolio', 'a/b.webp', q, 1000)).toBe(true);
    expect(await verifyFile('k', 'post-images', 'a/b.webp', q, 1000)).toBe(false);
    expect(await verifyFile('other', 'portfolio', 'a/b.webp', q, 1000)).toBe(false);
    q.set('dl', 'x.pdf');
    expect(await verifyFile('k', 'portfolio', 'a/b.webp', q, 1000)).toBe(false);
  });
});
