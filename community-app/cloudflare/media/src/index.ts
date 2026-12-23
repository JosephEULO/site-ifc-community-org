/**
 * The media Worker (Cloudflare): the R2 half of the app's media module. The app uses it when its media switch
 * is set to r2 (VITE_MEDIA_BACKEND=r2); with the switch on supabase, nothing calls it.
 *
 *   POST /upload            an image, with the member's sign-in and the incoming path (X-Upload-Path). Checks
 *                           sign-in and permission (public.can_upload_media), makes the WebP sizes, stores
 *                           them and the original, answers like the optimise-image Edge Function did.
 *   POST /sign              { bucket, path, ttl?, download? }: a time-limited link to a private file, when
 *                           public.can_read_media says the caller may see it.
 *   GET  /pictures/{path}   banners and pictures (public), cached for a year (every file name is new).
 *   GET  /files/{bucket}/{path}?exp&sig[&dl]   a private file, for whoever holds a valid link. Answers a byte range when
 *                           asked for one: Safari plays sound and video only from a server that does.
 *
 * Every file is kept in one R2 bucket per environment, under the app's bucket names as folders
 * (pictures/…, post-images/…, portfolio/…, originals/…, resources/…), so paths match Supabase Storage's.
 *
 * Files uploaded before the switch move across by themselves: the first time one is asked for and isn't in
 * R2 yet, the Worker copies it from Supabase Storage (public pictures directly, private files with the
 * asker's own sign-in, so Supabase's rules still decide), stores it in R2 and carries on.
 *
 * Who decides (MEDIA_AUTH, ./checks.ts): "supabase" (the default) asks Supabase as above; "data" asks the Cloudflare
 * data service with the member's data-service session instead, for the app on VITE_BACKEND=cloudflare. In data mode
 * nothing is copied from Supabase, and one more route and bucket are open:
 *
 *   POST /file              a Script to Screen script (PDF, 10 MB), X-Upload-Bucket: challenge-scripts and
 *                           X-Upload-Path: {challenge}/{member}/{file}.pdf, checked with the data service
 *                           (private.can_upload_challenge_script); signed links to it through /sign as for the
 *                           other private buckets (private.can_read_challenge_script).
 *                           Or a project's lookbook or pitch deck (PDF, 10 MB; Joey, Nov 28: project details),
 *                           X-Upload-Bucket: project-files and X-Upload-Path: {member}/{file}.pdf, checked with the
 *                           data service; whoever may see the project gets a signed link.
 *                           Or a voice or video message left after an unanswered call (MSG-007), X-Upload-Bucket:
 *                           call-messages and X-Upload-Path: {member}/{voice|video}-{file}.{mp4|webm|ogg}, 2 MB for a
 *                           voice message and 10 MB for a video one; its conversation's two people get a signed link.
 *                           Meeting recordings (REC-001), meeting-recordings/{host}/{id}, are only read here: the data
 *                           service stores them. Their host and the people who were in them get a signed link.
 */
import { MediaError, type MediaBucket } from '../../../supabase/functions/_shared/media';
import type { Env } from './env';
import { allowedOrigin, bearer, corsHeaders, json, viewAs } from './http';
import { optimiseOnCloudflare, type MakeWebp } from './optimise';
import { signFile, verifyFile } from './signing';
import { checkerFor, ChecksUnavailable, originAllowedByData, ViewingAs, type Checker, type FileBucket } from './checks';

const MAX_BODY = 10 * 1024 * 1024;
const PRIVATE_BUCKETS = ['post-images', 'portfolio', 'originals', 'resources'] as const;
/** Only in data mode: scripts were kept by Supabase Storage itself before, never by this Worker. */
const DATA_ONLY_BUCKETS = ['challenge-scripts', 'project-files', 'feedback-files', 'call-messages', 'meeting-recordings'] as const;
const privateBuckets = (checks: Checker): readonly string[] => (checks.mode === 'data' ? [...PRIVATE_BUCKETS, ...DATA_ONLY_BUCKETS] : PRIVATE_BUCKETS);
const SCRIPT_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{8,64}\.pdf$/;
/** A project's lookbook: {member}/{file}.pdf. */
const LOOKBOOK_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{8,64}\.pdf$/;
/** A file on a bug report or an idea (bug_report_v2, feature_suggestions): {member}/{file}.{pdf,txt,log,mp4,webm,mov}. */
const FEEDBACK_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{8,64}\.(pdf|txt|log|mp4|webm|mov)$/;
/** A voice or video message left after an unanswered call: {member}/{voice|video}-{file}.{mp4|webm|ogg}. */
const CALL_MESSAGE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(voice-[A-Za-z0-9_-]{8,64}\.(mp4|webm|ogg)|video-[A-Za-z0-9_-]{8,64}\.(mp4|webm))$/;
const MAX_VOICE = 2 * 1024 * 1024;
const isVoice = (path: string) => /\/voice-/.test(path);

const ascii = (bytes: Uint8Array, from: number, to: number) => new TextDecoder().decode(bytes.slice(from, to));
const isPdf = (bytes: Uint8Array) => ascii(bytes, 0, 5) === '%PDF-';
/**
 * What a feedback file really is, from its first bytes (never the name alone), or null when it isn't the kind its name
 * says: PDF; plain text or a log (readable UTF-8 with no NUL bytes in the first 8 KB); MP4 or MOV (an "ftyp" box);
 * WebM (the EBML header). Answers the content type to store it with.
 */
export function feedbackFileType(path: string, bytes: Uint8Array): string | null {
  const ext = path.slice(path.lastIndexOf('.') + 1);
  if (ext === 'pdf') return isPdf(bytes) ? 'application/pdf' : null;
  if (ext === 'mp4' || ext === 'mov') return ascii(bytes, 4, 8) === 'ftyp' ? (ext === 'mov' ? 'video/quicktime' : 'video/mp4') : null;
  if (ext === 'webm') return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 ? 'video/webm' : null;
  if (ext === 'txt' || ext === 'log') {
    const head = bytes.slice(0, 8192);
    if (head.includes(0)) return null;
    try { new TextDecoder('utf-8', { fatal: true }).decode(head.length === bytes.length ? head : head.slice(0, head.length - 4)); } catch { return null; }
    return 'text/plain; charset=utf-8';
  }
  return null;
}

/** What a call message really is, from its first bytes: MP4, WebM or Ogg, as sound for a voice message. */
export function callMessageType(path: string, bytes: Uint8Array): string | null {
  const as = isVoice(path) ? 'audio' : 'video';
  if (path.endsWith('.mp4')) return ascii(bytes, 4, 8) === 'ftyp' ? `${as}/mp4` : null;
  if (path.endsWith('.webm')) return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 ? `${as}/webm` : null;
  return path.endsWith('.ogg') && ascii(bytes, 0, 4) === 'OggS' ? 'audio/ogg' : null;
}

/** Each file bucket: its path shape, which part is the uploader, its words, and what its bytes must be (and the most it may weigh, when that is under 10 MB). */
const FILE_BUCKETS: Record<FileBucket, { path: RegExp; owner: number; max?: (path: string) => number; tooBig: string; notPdf: string; type: (path: string, bytes: Uint8Array) => string | null }> = {
  'challenge-scripts': { path: SCRIPT_PATH, owner: 1, tooBig: 'Scripts can be up to 10 MB.', notPdf: 'Upload your script as a PDF.', type: (_p, b) => (isPdf(b) ? 'application/pdf' : null) },
  'project-files': { path: LOOKBOOK_PATH, owner: 0, tooBig: 'Lookbooks can be up to 10 MB.', notPdf: 'Upload your lookbook as a PDF.', type: (_p, b) => (isPdf(b) ? 'application/pdf' : null) },
  'feedback-files': { path: FEEDBACK_PATH, owner: 0, tooBig: 'Files can be up to 10 MB.', notPdf: 'That file isn’t the kind its name says. Use a PDF, a text or log file, or an MP4, MOV or WebM video.', type: feedbackFileType },
  'call-messages': { path: CALL_MESSAGE_PATH, owner: 0, max: (p) => (isVoice(p) ? MAX_VOICE : MAX_BODY), tooBig: 'That recording is too large to send. Record a shorter one.', notPdf: 'That recording can’t be sent. Record it again.', type: callMessageType },
};
const UNAVAILABLE = 'Files can’t be checked right now. Try again in a minute.';
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,299}$/;

const isSafePath = (p: string) => SAFE_PATH.test(p) && !p.includes('..') && !p.includes('//');

export interface Deps { fetch: typeof fetch; now: () => number; cache?: { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } }

function makeWebpWith(env: Env): MakeWebp {
  return async (bytes, width, height, quality) => {
    const result = await env.IMAGES.input(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream())
      .transform({ width, height, fit: 'scale-down' })
      .output({ format: 'image/webp', quality, anim: false });
    return new Uint8Array(await result.response().arrayBuffer());
  };
}

async function upload(req: Request, env: Env, checks: Checker, cors: Record<string, string>): Promise<Response> {
  const token = bearer(req);
  const path = req.headers.get('X-Upload-Path') ?? '';
  const { userId, allowed } = await checks.upload(token, path, undefined, viewAs(req));
  if (!userId) return json({ error: 'Sign in to upload.' }, 401, cors);
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY) return json({ error: 'Images can be up to 10 MB. Try exporting a smaller one.' }, 413, cors);
  if (!allowed) return json({ error: 'You can’t upload that here.' }, 403, cors);
  const bytes = new Uint8Array(await req.arrayBuffer());
  try {
    const done = await optimiseOnCloudflare(path, bytes, userId, makeWebpWith(env), async (bucket, key, body, contentType) => {
      await env.MEDIA.put(`${bucket}/${key}`, body, { httpMetadata: { contentType } });
    });
    return json(done, 200, cors);
  } catch (e) {
    if (e instanceof MediaError) return json({ error: e.message }, e.status, cors);
    return json({ error: 'The image couldn’t be processed. Try again.' }, 500, cors);
  }
}

/** A Script to Screen script, a project's lookbook, or a bug report's or idea's file (data mode): their own file of the
 *  bucket's kind (checked from its bytes), at most 10 MB, never over another file. */
async function uploadFile(req: Request, env: Env, checks: Checker, cors: Record<string, string>): Promise<Response> {
  const token = bearer(req);
  const bucket = req.headers.get('X-Upload-Bucket') ?? '';
  const path = req.headers.get('X-Upload-Path') ?? '';
  if (!Object.hasOwn(FILE_BUCKETS, bucket)) return json({ error: 'You can’t upload that here.' }, 403, cors);
  const rule = FILE_BUCKETS[bucket as FileBucket];
  const { userId, allowed } = await checks.upload(token, path, bucket as FileBucket, viewAs(req));
  if (!userId) return json({ error: 'Sign in to upload.' }, 401, cors);
  const max = rule.max?.(path) ?? MAX_BODY;
  if (Number(req.headers.get('Content-Length') ?? 0) > max) return json({ error: rule.tooBig }, 413, cors);
  if (!rule.path.test(path) || path.split('/')[rule.owner] !== userId) return json({ error: 'That upload can’t be used.' }, 400, cors);
  if (!allowed) return json({ error: 'You can’t upload that here.' }, 403, cors);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > max) return json({ error: rule.tooBig }, 413, cors);
  const contentType = rule.type(path, bytes);
  if (!contentType) return json({ error: rule.notPdf }, 415, cors);
  if (await env.MEDIA.head(`${bucket}/${path}`)) return json({ error: 'That file is already there.' }, 409, cors);
  await env.MEDIA.put(`${bucket}/${path}`, bytes, { httpMetadata: { contentType } });
  return json({ bucket, path, size: bytes.length }, 200, cors);
}

async function sign(req: Request, env: Env, deps: Deps, checks: Checker, cors: Record<string, string>): Promise<Response> {
  let body: { bucket?: unknown; path?: unknown; ttl?: unknown; download?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Send JSON.' }, 400, cors); }
  const bucket = String(body.bucket ?? '');
  const path = String(body.path ?? '');
  if (!privateBuckets(checks).includes(bucket) || !isSafePath(path)) return json({ error: 'That file can’t be shown.' }, 400, cors);
  const token = bearer(req);
  if (!(await checks.read(token, bucket, path, viewAs(req)))) return json({ error: 'That file can’t be shown.' }, 403, cors);
  if (!(await ensureInR2(env, checks, bucket, path, token))) return json({ error: 'That file can’t be found.' }, 404, cors);
  const ttl = Math.min(Math.max(Math.round(Number(body.ttl) || 3600), 60), 3600);
  const exp = Math.floor(deps.now() / 1000) + ttl;
  const dl = typeof body.download === 'string' ? body.download.replace(/[^\w .()-]/g, '_').slice(0, 120) : '';
  const q = await signFile(env.MEDIA_SIGNING_KEY, bucket, path, exp, dl);
  const url = `${new URL(req.url).origin}/files/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}?${q}`;
  return json({ url, expiresAt: exp * 1000 }, 200, cors);
}

function fileResponse(obj: { body: ReadableStream; httpEtag: string; httpMetadata?: { contentType?: string } }, cacheControl: string, extra: Record<string, string> = {}): Response {
  return new Response(obj.body, {
    headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': cacheControl, ETag: obj.httpEtag, 'X-Content-Type-Options': 'nosniff', ...extra },
  });
}

/** Makes sure the file is in R2, copying it from Supabase Storage when it was uploaded before the switch (Supabase mode only). */
async function ensureInR2(env: Env, checks: Checker, bucket: string, path: string, token: string | null): Promise<boolean> {
  if (await env.MEDIA.head(`${bucket}/${path}`)) return true;
  const old = await checks.old(token, bucket, path);
  if (!old) return false;
  await env.MEDIA.put(`${bucket}/${path}`, old.bytes, { httpMetadata: { contentType: old.contentType } });
  return true;
}

async function picture(req: Request, env: Env, deps: Deps, checks: Checker, path: string): Promise<Response> {
  if (!isSafePath(path)) return new Response('Not found', { status: 404 });
  const cached = await deps.cache?.match(req);
  if (cached) return cached;
  let obj = await env.MEDIA.get(`pictures/${path}`);
  if (!obj && (await ensureInR2(env, checks, 'pictures', path, null))) obj = await env.MEDIA.get(`pictures/${path}`);
  if (!obj) return new Response('Not found', { status: 404 });
  const res = fileResponse(obj, 'public, max-age=31536000, immutable');
  if (deps.cache) await deps.cache.put(req, res.clone());
  return res;
}

/** The bytes a Range header asks for ("bytes=0-", "bytes=0-1", "bytes=-500"), as from and to; null when it isn't one range
 *  this Worker answers, which gets the whole file; 'none' when it starts past the end. */
export function rangeOf(header: string | null, size: number): { from: number; to: number } | 'none' | null {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return Number(m[2]) === 0 || size === 0 ? 'none' : { from: Math.max(0, size - Number(m[2])), to: size - 1 };
  const from = Number(m[1]);
  const to = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[2] && Number(m[2]) < from) return null;
  return from >= size ? 'none' : { from, to };
}

async function privateFile(env: Env, deps: Deps, checks: Checker, bucket: string, path: string, q: URLSearchParams, asked: string | null): Promise<Response> {
  if (!privateBuckets(checks).includes(bucket) || !isSafePath(path)) return new Response('Not found', { status: 404 });
  if (!(await verifyFile(env.MEDIA_SIGNING_KEY, bucket, path, q, Math.floor(deps.now() / 1000)))) return new Response('This link has run out. Reload the page.', { status: 403 });
  const dl = q.get('dl');
  if (asked) {
    const head = await env.MEDIA.head(`${bucket}/${path}`);
    if (!head) return new Response('Not found', { status: 404 });
    const range = rangeOf(asked, head.size);
    if (range === 'none') return new Response('That part of the file doesn’t exist.', { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
    if (range) {
      const length = range.to - range.from + 1;
      const part = await env.MEDIA.get(`${bucket}/${path}`, { range: { offset: range.from, length } });
      if (!part) return new Response('Not found', { status: 404 });
      const whole = fileResponse(part, 'private, max-age=300', { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${range.from}-${range.to}/${head.size}`, 'Content-Length': String(length) });
      return new Response(whole.body, { status: 206, headers: whole.headers });
    }
  }
  const obj = await env.MEDIA.get(`${bucket}/${path}`);
  if (!obj) return new Response('Not found', { status: 404 });
  return fileResponse(obj, 'private, max-age=300', dl ? { 'Accept-Ranges': 'bytes', 'Content-Disposition': `attachment; filename="${dl.replace(/"/g, '')}"` } : { 'Accept-Ranges': 'bytes' });
}

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin');
  const checks = checkerFor(env, deps.fetch);
  // A live chapter's own site (https://<slug>.<base>) is one of the app's sites too; the data service knows which.
  const chapterSite = Boolean(origin) && !allowedOrigin(origin, env.APP_ORIGINS) && checks.mode === 'data' && (await originAllowedByData(env, deps.fetch, origin!));
  const cors = corsHeaders(origin, env.APP_ORIGINS, chapterSite);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const decoded = (p: string) => { try { return p.split('/').map(decodeURIComponent).join('/'); } catch { return ''; } };
  try {
    if (req.method === 'POST' && url.pathname === '/upload') return await upload(req, env, checks, cors);
    if (req.method === 'POST' && url.pathname === '/file' && checks.mode === 'data') return await uploadFile(req, env, checks, cors);
    if (req.method === 'POST' && url.pathname === '/sign') return await sign(req, env, deps, checks, cors);
  } catch (e) {
    if (e instanceof ChecksUnavailable) return json({ error: UNAVAILABLE }, 503, cors);
    if (e instanceof ViewingAs) return json({ error: e.message, code: 'viewing_as' }, 403, cors);
    throw e;
  }
  if (req.method === 'GET' && url.pathname.startsWith('/pictures/')) return picture(req, env, deps, checks, decoded(url.pathname.slice('/pictures/'.length)));
  if (req.method === 'GET' && url.pathname.startsWith('/files/')) {
    const rest = url.pathname.slice('/files/'.length);
    const slash = rest.indexOf('/');
    return privateFile(env, deps, checks, rest.slice(0, slash), decoded(rest.slice(slash + 1)), url.searchParams, req.headers.get('Range'));
  }
  if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'ifc-media', auth: checks.mode }, 200, cors);
  return json({ error: 'Not found' }, 404, cors);
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    const cache = (globalThis as unknown as { caches?: { default: Deps['cache'] } }).caches?.default;
    return handle(req, env, { fetch: (...a) => fetch(...a), now: Date.now, cache });
  },
};

export type { MediaBucket };
