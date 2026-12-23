/**
 * Who answers the media Worker's questions, chosen by the MEDIA_AUTH setting:
 *
 *   supabase  (the default) the member's Supabase sign-in, checked with Supabase Auth, then public.can_upload_media
 *             and public.can_read_media as that member (./supabase.ts). Files uploaded before the switch to R2 are
 *             copied from Supabase Storage the first time they're asked for.
 *   data      the member's session on the Cloudflare data service (VITE_BACKEND=cloudflare), sent on to the data
 *             service's /media/can-upload and /media/can-read, which port those two functions one for one and also
 *             say who is asking. No copying from Supabase: the data service's files start in R2.
 *
 * The data service is reached through the DATA service binding when there is one (it stays inside Cloudflare, adds
 * no public round trip and works on the free plan), otherwise at DATA_URL. Either way it is one small request per
 * check, almost no CPU (the free plan allows 10 ms per request).
 */
import type { Env } from './env';
import { askDatabase, fetchFromSupabaseStorage, userIdFor } from './supabase';

type Fetch = typeof fetch;

/** The data service couldn't be reached (or answered with a server error): the Worker answers 503, not "no". */
export class ChecksUnavailable extends Error {}

/** A Super Admin viewing the site as a member level asked for a change (an upload): the data service refuses every change
 *  while viewing, and its own words go back to the screen. */
export class ViewingAs extends Error {}

export interface UploadCheck { userId: string | null; allowed: boolean }

/** The file buckets the /file route takes, in data mode: PDFs, a bug report's or an idea's files, and the voice and video
 *  messages left after an unanswered call (MSG-007). */
export type FileBucket = 'challenge-scripts' | 'project-files' | 'feedback-files' | 'call-messages';

export interface Checker {
  mode: 'supabase' | 'data';
  /** Who is uploading, and whether they may put this file at this path. bucket is "challenge-scripts" for scripts,
   *  "project-files" for a project's lookbook or pitch deck, and "feedback-files" for a file on a bug report or an idea
   *  (data mode only). */
  upload(token: string | null, path: string, bucket?: FileBucket, viewAs?: string | null): Promise<UploadCheck>;
  /** Whether the caller (a member, or a visitor when token is null) may read this private file. */
  read(token: string | null, bucket: string, path: string, viewAs?: string | null): Promise<boolean>;
  /** A file uploaded before the switch, still only in Supabase Storage. Supabase mode only; null in data mode. */
  old(token: string | null, bucket: string, path: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null>;
}

export const authMode = (env: Env): 'supabase' | 'data' => (String(env.MEDIA_AUTH ?? '').trim().toLowerCase() === 'data' ? 'data' : 'supabase');

function supabaseChecker(env: Env, f: Fetch): Checker {
  return {
    mode: 'supabase',
    async upload(token, path, bucket) {
      const userId = await userIdFor(env, token, f);
      if (!userId) return { userId: null, allowed: false };
      // Scripts never went through the media Worker on Supabase (Storage's own rules took them), so: no.
      if (bucket) return { userId, allowed: false };
      return { userId, allowed: await askDatabase(env, token, 'can_upload_media', { path }, f) };
    },
    read: (token, bucket, path) => askDatabase(env, token, 'can_read_media', { bucket, path }, f),
    old: (token, bucket, path) => fetchFromSupabaseStorage(env, token, bucket, path, f),
  };
}

/** One question to the data service, with the member's own session (or none, for a visitor). A Super Admin's View as
 *  level goes along, so files are checked as a member of that level would be (and uploads are refused while viewing). */
async function askDataService(env: Env, f: Fetch, token: string | null, route: 'can-upload' | 'can-read', body: Record<string, string>, viewAs: string | null = null): Promise<{ allowed: boolean; user_id: string | null }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (token && viewAs) headers['X-View-As'] = viewAs;
  const base = env.DATA ? 'https://data.internal' : String(env.DATA_URL ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new ChecksUnavailable('The data service isn’t set up for the media Worker.');
  const req = new Request(`${base}/media/${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
  let res: Response;
  try { res = env.DATA ? await env.DATA.fetch(req) : await f(req); } catch { throw new ChecksUnavailable('The data service couldn’t be reached.'); }
  if (res.status >= 500) throw new ChecksUnavailable('The data service couldn’t answer.');
  if (res.status === 403) {
    const refusal = (await res.clone().json().catch(() => null)) as { error?: unknown; errors?: unknown } | null;
    if (refusal?.error === 'viewing_as') {
      const words = Array.isArray(refusal.errors) && typeof refusal.errors[0] === 'string' ? refusal.errors[0] : 'You’re viewing the site as a member. Exit View as to make changes.';
      throw new ViewingAs(words);
    }
  }
  if (!res.ok) return { allowed: false, user_id: null };
  const answer = (await res.json().catch(() => null)) as { allowed?: unknown; user_id?: unknown } | null;
  return { allowed: answer?.allowed === true, user_id: typeof answer?.user_id === 'string' ? answer.user_id : null };
}

const originCache = new Map<string, { allowed: boolean; until: number }>();
/**
 * Whether an origin outside APP_ORIGINS is one of the app's own sites, by the data service's rule (a live chapter's
 * site, https://<slug>.<base>). Remembered for a minute. No data service, or no answer: not allowed.
 */
export async function originAllowedByData(env: Env, f: Fetch, origin: string, now = Date.now()): Promise<boolean> {
  const hit = originCache.get(origin);
  if (hit && hit.until > now) return hit.allowed;
  const base = env.DATA ? 'https://data.internal' : String(env.DATA_URL ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) return false;
  let allowed = false;
  try {
    const req = new Request(`${base}/origins/allowed?origin=${encodeURIComponent(origin)}`);
    const res = env.DATA ? await env.DATA.fetch(req) : await f(req);
    allowed = res.ok && ((await res.json().catch(() => null)) as { allowed?: unknown } | null)?.allowed === true;
  } catch { return false; }
  originCache.set(origin, { allowed, until: now + 60e3 });
  return allowed;
}
export const forgetOrigins = () => originCache.clear();

function dataChecker(env: Env, f: Fetch): Checker {
  return {
    mode: 'data',
    async upload(token, path, bucket, viewAs) {
      if (!token) return { userId: null, allowed: false };
      const a = await askDataService(env, f, token, 'can-upload', bucket ? { path, bucket } : { path }, viewAs);
      return { userId: a.user_id, allowed: Boolean(a.user_id) && a.allowed };
    },
    async read(token, bucket, path, viewAs) {
      return (await askDataService(env, f, token, 'can-read', { bucket, path }, viewAs)).allowed;
    },
    old: async () => null,
  };
}

export function checkerFor(env: Env, f: Fetch): Checker {
  return authMode(env) === 'data' ? dataChecker(env, f) : supabaseChecker(env, f);
}
