/**
 * The media Worker with MEDIA_AUTH=data: the member's data-service session goes to the data service's
 * /media/can-upload and /media/can-read (through the DATA binding, or DATA_URL), nothing is asked of Supabase and
 * nothing is copied from it, and Script to Screen scripts can be uploaded and signed.
 */
import { describe, expect, it } from 'vitest';
import { handle, rangeOf, type Deps } from '../src/index';
import type { Env, R2Bucket } from '../src/env';

const USER = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const PROFILE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CHALLENGE = 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const TOKEN = 'data-session-token-0123456789abcdefghijklmnop';

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}
const pdf = () => new TextEncoder().encode('%PDF-1.7\n% a script\n');

function fakeR2() {
  const files = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const bucket: R2Bucket = {
    async get(key, options) {
      const f = files.get(key);
      const r = options?.range;
      return f ? { body: new Blob([(r ? f.bytes.slice(r.offset, r.offset + r.length) : f.bytes) as Uint8Array<ArrayBuffer>]).stream(), httpEtag: '"e"', size: f.bytes.length, httpMetadata: { contentType: f.contentType } } : null;
    },
    async head(key) { const f = files.get(key); return f ? { size: f.bytes.length } : null; },
    async put(key, value, options) { files.set(key, { bytes: value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBuffer), contentType: options?.httpMetadata?.contentType }); },
    async delete() {},
  };
  return { files, bucket };
}

interface Answer { allowed: boolean; user_id: string | null }
type Asked = { url: string; auth: string | null; body: Record<string, string> };

function setup(opts: { binding?: boolean; dataUrl?: string; mode?: string; upload?: Answer; read?: boolean; status?: number; down?: boolean; viewingAs?: boolean } = {}) {
  const r2 = fakeR2();
  const asked: Asked[] = [];
  const viewing: (string | null)[] = [];
  const outside: string[] = [];
  const answer = async (req: Request): Promise<Response> => {
    if (opts.down) throw new Error('unreachable');
    const body = (await req.json()) as Record<string, string>;
    asked.push({ url: req.url, auth: req.headers.get('Authorization'), body });
    viewing.push(req.headers.get('X-View-As'));
    if (opts.viewingAs && req.url.endsWith('/media/can-upload')) return Response.json({ error: 'viewing_as', errors: ["You're viewing the site as a member. Exit View as to make changes."] }, { status: 403 });
    if (opts.status) return new Response('{}', { status: opts.status });
    if (req.url.endsWith('/media/can-upload')) return Response.json(opts.upload ?? { allowed: true, user_id: USER });
    if (req.url.endsWith('/media/can-read')) return Response.json({ allowed: opts.read ?? true, user_id: USER });
    return new Response('?', { status: 404 });
  };
  const env: Env = {
    MEDIA: r2.bucket,
    IMAGES: {
      input() {
        const t = {
          transform() { return t; },
          async output() { return { response: () => new Response(new Uint8Array([1, 2, 3])) }; },
        };
        return t;
      },
    },
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    APP_ORIGINS: 'https://ifc-staging.pages.dev',
    MEDIA_SIGNING_KEY: 'test-key',
    MEDIA_AUTH: opts.mode ?? 'data',
    ...(opts.binding === false ? {} : { DATA: { fetch: answer } }),
    ...(opts.dataUrl ? { DATA_URL: opts.dataUrl } : {}),
  };
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    if (opts.dataUrl && req.url.startsWith(opts.dataUrl)) return answer(req);
    outside.push(req.url);
    return new Response('?', { status: 500 });
  }) as typeof fetch;
  const deps: Deps = { fetch: fetchFake, now: () => 1_800_000_000_000 };
  return { env, deps, r2, asked, outside, viewing };
}

const uploadReq = (path: string, bytes: Uint8Array, token: string | null = TOKEN) =>
  new Request('https://media.example/upload', { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Upload-Path': path }, body: bytes as Uint8Array<ArrayBuffer> });
const fileReq = (path: string, bytes: Uint8Array, bucket = 'challenge-scripts', token: string | null = TOKEN) =>
  new Request('https://media.example/file', { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Upload-Bucket': bucket, 'X-Upload-Path': path, Origin: 'https://ifc-staging.pages.dev' }, body: bytes as Uint8Array<ArrayBuffer> });
const signReq = (bucket: string, path: string, token: string | null = TOKEN) =>
  new Request('https://media.example/sign', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ bucket, path }) });

describe('media Worker, data mode: uploads', () => {
  it('asks the data service once, with the member’s own session, and files the picture under the id it gives', async () => {
    const { env, deps, r2, asked, outside } = setup();
    const path = `${USER}/picture/profile/${PROFILE}/avatar/abcdefgh12.png`;
    const res = await handle(uploadReq(path, png(1000, 1000)), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ bucket: 'pictures', path: `profile/${PROFILE}/avatar/800/abcdefgh12.webp` });
    expect(asked).toEqual([{ url: 'https://data.internal/media/can-upload', auth: `Bearer ${TOKEN}`, body: { path } }]);
    expect(outside).toEqual([]);
    expect(r2.files.has(`originals/pictures/profile/${PROFILE}/avatar/abcdefgh12.png`)).toBe(true);
  });

  it('refuses visitors without asking, and says no when the data service does', async () => {
    let s = setup();
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10), null), s.env, s.deps)).status).toBe(401);
    expect(s.asked).toEqual([]);
    s = setup({ upload: { allowed: false, user_id: null } });
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(401);
    s = setup({ upload: { allowed: false, user_id: USER } });
    const no = await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps);
    expect(no.status).toBe(403);
    expect(await no.json()).toEqual({ error: 'You can’t upload that here.' });
    s = setup({ status: 401 });
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(401);
    s = setup({ upload: { allowed: true, user_id: OTHER } });
    expect((await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps)).status).toBe(400);
    expect(s.r2.files.size).toBe(0);
  });

  it('uses DATA_URL when there is no binding', async () => {
    const { env, deps, asked } = setup({ binding: false, dataUrl: 'https://api-dev.example.org/' });
    const res = await handle(uploadReq(`${USER}/post/postpic0001.png`, png(100, 100)), env, deps);
    expect(res.status).toBe(200);
    expect(asked[0]!.url).toBe('https://api-dev.example.org/media/can-upload');
  });

  it('answers 503, not no, when the data service can’t be reached or isn’t set up', async () => {
    for (const s of [setup({ down: true }), setup({ status: 500 }), setup({ binding: false })]) {
      const res = await handle(uploadReq(`${USER}/post/postpic0001.png`, png(10, 10)), s.env, s.deps);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'Files can’t be checked right now. Try again in a minute.' });
    }
  });

  it('MEDIA_AUTH picks the mode: "data" in any case, Supabase otherwise', async () => {
    const upper = setup({ mode: 'DATA' });
    expect((await handle(new Request('https://media.example/'), upper.env, upper.deps)).headers.get('Content-Type')).toBe('application/json');
    expect(await (await handle(new Request('https://media.example/'), upper.env, upper.deps)).json()).toMatchObject({ auth: 'data' });
    const other = setup({ mode: 'r2' });
    expect(await (await handle(new Request('https://media.example/'), other.env, other.deps)).json()).toMatchObject({ auth: 'supabase' });
  });
});

describe('media Worker, data mode: reading', () => {
  it('asks can-read with the member’s session (none for a visitor), and copies nothing from Supabase', async () => {
    const { env, deps, r2, asked, outside } = setup();
    r2.files.set(`post-images/${USER}/postpic0001.webp`, { bytes: new Uint8Array([7]), contentType: 'image/webp' });
    const ok = await handle(signReq('post-images', `${USER}/postpic0001.webp`), env, deps);
    expect(ok.status).toBe(200);
    const { url } = (await ok.json()) as { url: string };
    expect((await handle(new Request(url), env, deps)).status).toBe(200);
    expect(asked.at(-1)).toEqual({ url: 'https://data.internal/media/can-read', auth: `Bearer ${TOKEN}`, body: { bucket: 'post-images', path: `${USER}/postpic0001.webp` } });
    await handle(signReq('portfolio', `${USER}/a.webp`, null), env, deps);
    expect(asked.at(-1)!.auth).toBeNull();
    expect((await handle(signReq('portfolio', `${USER}/old.webp`), env, deps)).status).toBe(404);
    expect((await handle(new Request('https://media.example/pictures/old/avatar/400/a.webp'), env, deps)).status).toBe(404);
    expect(outside).toEqual([]);
  });

  it('says no when the data service does', async () => {
    const { env, deps } = setup({ read: false });
    expect((await handle(signReq('resources', 'r1/v2/guide.pdf'), env, deps)).status).toBe(403);
  });
});

describe('media Worker, data mode: Script to Screen scripts', () => {
  const path = `${CHALLENGE}/${USER}/Abcdefgh1234.pdf`;

  it('stores their own PDF and signs links to it', async () => {
    const { env, deps, r2, asked } = setup();
    const res = await handle(fileReq(path, pdf()), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://ifc-staging.pages.dev');
    expect(await res.json()).toEqual({ bucket: 'challenge-scripts', path, size: pdf().length });
    expect(asked[0]!.body).toEqual({ path, bucket: 'challenge-scripts' });
    expect(r2.files.get(`challenge-scripts/${path}`)?.contentType).toBe('application/pdf');
    expect((await handle(fileReq(path, pdf()), env, deps)).status).toBe(409);
    const signed = await handle(signReq('challenge-scripts', path), env, deps);
    expect(signed.status).toBe(200);
    expect((await handle(new Request(((await signed.json()) as { url: string }).url), env, deps)).status).toBe(200);
  });

  it('refuses what isn’t theirs, isn’t a PDF, or isn’t allowed', async () => {
    let s = setup();
    expect((await handle(fileReq(path, new TextEncoder().encode('<html>')), s.env, s.deps)).status).toBe(415);
    expect((await handle(fileReq(`${CHALLENGE}/${OTHER}/Abcdefgh1234.pdf`, pdf()), s.env, s.deps)).status).toBe(400);
    expect((await handle(fileReq(`${CHALLENGE}/${USER}/short.pdf`, pdf()), s.env, s.deps)).status).toBe(400);
    expect((await handle(fileReq(path, pdf(), 'resources'), s.env, s.deps)).status).toBe(403);
    expect((await handle(fileReq(path, pdf(), 'challenge-scripts', null), s.env, s.deps)).status).toBe(401);
    expect(s.r2.files.size).toBe(0);
    s = setup({ upload: { allowed: false, user_id: USER } });
    expect((await handle(fileReq(path, pdf()), s.env, s.deps)).status).toBe(403);
  });

  it('in Supabase mode there is no script upload and no scripts bucket', async () => {
    const s = setup({ mode: 'supabase' });
    expect((await handle(fileReq(path, pdf()), s.env, s.deps)).status).toBe(404);
    expect((await handle(signReq('challenge-scripts', path), s.env, s.deps)).status).toBe(400);
  });
});

describe('media Worker, data mode: a project\'s lookbook or pitch deck (Joey, Nov 28: project details)', () => {
  const path = `${USER}/Lookbook12345.pdf`;

  it('stores their own PDF in project-files and signs links to it', async () => {
    const { env, deps, r2, asked } = setup();
    const res = await handle(fileReq(path, pdf(), 'project-files'), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bucket: 'project-files', path, size: pdf().length });
    expect(asked[0]!.body).toEqual({ path, bucket: 'project-files' });
    expect(r2.files.get(`project-files/${path}`)?.contentType).toBe('application/pdf');
    expect((await handle(fileReq(path, pdf(), 'project-files'), env, deps)).status).toBe(409);
    const signed = await handle(signReq('project-files', path), env, deps);
    expect(signed.status).toBe(200);
  });

  it('refuses someone else\'s folder, a script-shaped path, a non-PDF or a no from the data service', async () => {
    let s = setup();
    expect((await handle(fileReq(`${OTHER}/Lookbook12345.pdf`, pdf(), 'project-files'), s.env, s.deps)).status).toBe(400);
    expect((await handle(fileReq(`${CHALLENGE}/${USER}/Abcdefgh1234.pdf`, pdf(), 'project-files'), s.env, s.deps)).status).toBe(400);
    const notPdf = await handle(fileReq(path, new TextEncoder().encode('<html>'), 'project-files'), s.env, s.deps);
    expect(notPdf.status).toBe(415);
    expect(await notPdf.json()).toEqual({ error: 'Upload your lookbook as a PDF.' });
    expect(s.r2.files.size).toBe(0);
    s = setup({ upload: { allowed: false, user_id: USER } });
    expect((await handle(fileReq(path, pdf(), 'project-files'), s.env, s.deps)).status).toBe(403);
  });

  it('in Supabase mode there is no project-files bucket', async () => {
    const s = setup({ mode: 'supabase' });
    expect((await handle(fileReq(path, pdf(), 'project-files'), s.env, s.deps)).status).toBe(404);
    expect((await handle(signReq('project-files', path), s.env, s.deps)).status).toBe(400);
  });
});

// Report a bug and Suggest a feature (owner, Dec 2026): a member's own files on a bug report or an idea, checked by bytes.
describe('media Worker, data mode: a bug report\'s or an idea\'s files', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const mp4 = () => new Uint8Array([0, 0, 0, 24, ...enc('ftypisom'), 0, 0, 0, 0]);
  const webm = () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);

  it('stores a PDF, a log and a short video of their own, each with its real type', async () => {
    const { env, deps, r2, asked } = setup();
    const cases: [string, Uint8Array, string][] = [
      [`${USER}/Notes1234567.pdf`, pdf(), 'application/pdf'],
      [`${USER}/Console12345.log`, enc('Error: Save failed at 12:01\n'), 'text/plain; charset=utf-8'],
      [`${USER}/Clip12345678.mp4`, mp4(), 'video/mp4'],
      [`${USER}/Clip12345678.webm`, webm(), 'video/webm'],
    ];
    for (const [path, bytes, type] of cases) {
      const res = await handle(fileReq(path, bytes, 'feedback-files'), env, deps);
      expect(res.status, path).toBe(200);
      expect(r2.files.get(`feedback-files/${path}`)?.contentType).toBe(type);
    }
    expect(asked[0]!.body).toEqual({ path: cases[0]![0], bucket: 'feedback-files' });
    expect((await handle(signReq('feedback-files', cases[0]![0]), env, deps)).status).toBe(200);
  });

  it('refuses a file that isn\'t what its name says, someone else\'s folder, an unknown kind, or a no', async () => {
    let s = setup();
    const fake = await handle(fileReq(`${USER}/Clip12345678.mp4`, enc('<html>not a video'), 'feedback-files'), s.env, s.deps);
    expect(fake.status).toBe(415);
    expect((await handle(fileReq(`${USER}/Binary123456.txt`, new Uint8Array([65, 0, 66]), 'feedback-files'), s.env, s.deps)).status).toBe(415);
    expect((await handle(fileReq(`${OTHER}/Notes1234567.pdf`, pdf(), 'feedback-files'), s.env, s.deps)).status).toBe(400);
    expect((await handle(fileReq(`${USER}/Tool12345678.exe`, pdf(), 'feedback-files'), s.env, s.deps)).status).toBe(400);
    expect(s.r2.files.size).toBe(0);
    s = setup({ upload: { allowed: false, user_id: USER } });
    expect((await handle(fileReq(`${USER}/Notes1234567.pdf`, pdf(), 'feedback-files'), s.env, s.deps)).status).toBe(403);
  });

  it('in Supabase mode there is no feedback-files bucket', async () => {
    const s = setup({ mode: 'supabase' });
    expect((await handle(signReq('feedback-files', `${USER}/Notes1234567.pdf`), s.env, s.deps)).status).toBe(400);
  });
});

// View as (Joey, Nov 29: "Do it then"): a Super Admin viewing the site as a member level gets files as that level would.
describe('media Worker, data mode: View as', () => {
  const withView = (req: Request, tier: string) => { const r = new Request(req); r.headers.set('X-View-As', tier); return r; };

  it('passes the level on to can-read, so private files are checked as that level', async () => {
    const { env, deps, r2, viewing } = setup({ read: false });
    r2.files.set(`resources/r1/v2/guide.pdf`, { bytes: new Uint8Array([7]) });
    expect((await handle(withView(signReq('resources', 'r1/v2/guide.pdf'), 'community'), env, deps)).status).toBe(403);
    expect(viewing.at(-1)).toBe('community');
    await handle(signReq('resources', 'r1/v2/guide.pdf'), env, deps);
    expect(viewing.at(-1)).toBeNull();
  });

  it('drops a header that isn\'t a plain level name, and never sends one for a visitor', async () => {
    const { env, deps, viewing } = setup();
    await handle(withView(signReq('resources', 'r1/v2/guide.pdf'), 'studio, admin'), env, deps);
    expect(viewing.at(-1)).toBeNull();
    await handle(withView(signReq('resources', 'r1/v2/guide.pdf', null), 'studio'), env, deps);
    expect(viewing.at(-1)).toBeNull();
  });

  it('refuses uploads while viewing with the data service\'s own words, and stores nothing', async () => {
    const { env, deps, r2, viewing } = setup({ viewingAs: true });
    const res = await handle(withView(uploadReq(`posts/${USER}/x1y2z3w4.png`, png(10, 10)), 'studio'), env, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You're viewing the site as a member. Exit View as to make changes.", code: 'viewing_as' });
    expect(viewing.at(-1)).toBe('studio');
    const file = await handle(withView(fileReq(`${CHALLENGE}/${USER}/script0001.pdf`, pdf()), 'talent'), env, deps);
    expect(file.status).toBe(403);
    expect(r2.files.size).toBe(0);
  });

  it('lets the browser send the header (CORS)', async () => {
    const { env, deps } = setup();
    const res = await handle(new Request('https://media.example/sign', { method: 'OPTIONS', headers: { Origin: 'https://ifc-staging.pages.dev' } }), env, deps);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('X-View-As');
  });
});

describe('voice and video messages left after a call (MSG-007)', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const mp4 = () => new Uint8Array([0, 0, 0, 24, ...enc('ftypisom'), ...new Array(40).fill(7)]);
  const webm = () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);

  it('stores what its bytes say it is, as sound for a voice message and as a video for a video message', async () => {
    const { env, deps, r2, asked } = setup();
    for (const [name, bytes, type] of [
      ['voice-Aa345678.mp4', mp4(), 'audio/mp4'], ['voice-Ab345678.webm', webm(), 'audio/webm'], ['voice-Ac345678.ogg', enc('OggS....'), 'audio/ogg'],
      ['video-Ad345678.mp4', mp4(), 'video/mp4'], ['video-Ae345678.webm', webm(), 'video/webm'],
    ] as const) {
      expect((await handle(fileReq(`${USER}/${name}`, bytes, 'call-messages'), env, deps)).status).toBe(200);
      expect(r2.files.get(`call-messages/${USER}/${name}`)?.contentType).toBe(type);
    }
    expect(asked[0]!.body).toEqual({ path: `${USER}/voice-Aa345678.mp4`, bucket: 'call-messages' });
  });

  it('refuses the wrong bytes, the wrong name, somebody else’s folder, a voice message over 2 MB, and a no from the data service', async () => {
    const s = setup();
    const send = async (path: string, bytes: Uint8Array) => (await handle(fileReq(path, bytes, 'call-messages'), s.env, s.deps)).status;
    expect(await send(`${USER}/voice-Aa345678.mp4`, enc('<html>not sound</html>'))).toBe(415);
    expect(await send(`${USER}/video-Aa345678.ogg`, enc('OggS....'))).toBe(400);
    expect(await send(`${USER}/clip-Aa3456789.mp4`, mp4())).toBe(400);
    expect(await send(`${OTHER}/voice-Aa345678.mp4`, mp4())).toBe(400);
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(mp4());
    expect(await send(`${USER}/voice-Big45678.mp4`, big)).toBe(413);
    expect(await send(`${USER}/video-Big45678.mp4`, big)).toBe(200);
    const no = setup({ upload: { allowed: false, user_id: USER } });
    expect((await handle(fileReq(`${USER}/voice-Aa345678.mp4`, mp4(), 'call-messages'), no.env, no.deps)).status).toBe(403);
  });

  it('plays through a signed link only, with the byte ranges Safari asks for', async () => {
    const { env, deps, r2 } = setup();
    r2.files.set(`call-messages/${USER}/voice-Aa345678.mp4`, { bytes: enc('0123456789'), contentType: 'audio/mp4' });
    const { url } = (await (await handle(signReq('call-messages', `${USER}/voice-Aa345678.mp4`), env, deps)).json()) as { url: string };
    const get = (range?: string, address = url) => handle(new Request(address, range ? { headers: { Range: range } } : {}), env, deps);
    const whole = await get();
    expect([whole.status, whole.headers.get('Accept-Ranges'), await whole.text()]).toEqual([200, 'bytes', '0123456789']);
    const two = await get('bytes=0-1');
    expect([two.status, two.headers.get('Content-Range'), two.headers.get('Content-Length'), two.headers.get('Content-Type'), await two.text()]).toEqual([206, 'bytes 0-1/10', '2', 'audio/mp4', '01']);
    const rest = await get('bytes=4-');
    expect([rest.status, rest.headers.get('Content-Range'), await rest.text()]).toEqual([206, 'bytes 4-9/10', '456789']);
    const past = await get('bytes=10-');
    expect([past.status, past.headers.get('Content-Range')]).toEqual([416, 'bytes */10']);
    expect((await get('bytes=0-1', url.replace(/sig=[^&]+/, 'sig=nope'))).status).toBe(403);
    const no = setup({ read: false });
    expect((await handle(signReq('call-messages', `${USER}/voice-Aa345678.mp4`), no.env, no.deps)).status).toBe(403);
  });

  it('a meeting’s recording: watched through a signed link, never uploaded here (REC-001)', async () => {
    const path = `${USER}/3f0c1a52-6d1b-4a55-9b53-0f1f5b8f2a11.mp4`;
    const { env, deps, r2 } = setup();
    r2.files.set(`meeting-recordings/${path}`, { bytes: enc('0123456789'), contentType: 'video/mp4' });
    const { url } = (await (await handle(signReq('meeting-recordings', path), env, deps)).json()) as { url: string };
    const part = await handle(new Request(url, { headers: { Range: 'bytes=2-5' } }), env, deps);
    expect([part.status, part.headers.get('Content-Type'), await part.text()]).toEqual([206, 'video/mp4', '2345']);
    expect((await handle(fileReq(path, mp4(), 'meeting-recordings'), env, deps)).status).toBeGreaterThanOrEqual(400);
    const no = setup({ read: false });
    expect((await handle(signReq('meeting-recordings', path), no.env, no.deps)).status).toBe(403);
  });

  it('reads a Range header', () => {
    expect(rangeOf('bytes=-3', 10)).toEqual({ from: 7, to: 9 });
    expect(rangeOf('bytes=2-99', 10)).toEqual({ from: 2, to: 9 });
    for (const odd of [null, '', 'bytes=-', 'bytes=0-1,4-5', 'bytes=5-2', 'items=0-1']) expect(rangeOf(odd, 10)).toBeNull();
  });
});
