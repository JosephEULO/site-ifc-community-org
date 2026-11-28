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

export interface UploadCheck { userId: string | null; allowed: boolean }

/** The PDF buckets the /file route takes, in data mode. */
export type FileBucket = 'challenge-scripts' | 'project-files';

export interface Checker {
  mode: 'supabase' | 'data';
  /** Who is uploading, and whether they may put this file at this path. bucket is "challenge-scripts" for scripts and
   *  "project-files" for a project's lookbook or pitch deck (data mode only). */
  upload(token: string | null, path: string, bucket?: FileBucket): Promise<UploadCheck>;
  /** Whether the caller (a member, or a visitor when token is null) may read this private file. */
  read(token: string | null, bucket: string, path: string): Promise<boolean>;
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

/** One question to the data service, with the member's own session (or none, for a visitor). */
async function askDataService(env: Env, f: Fetch, token: string | null, route: 'can-upload' | 'can-read', body: Record<string, string>): Promise<{ allowed: boolean; user_id: string | null }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const base = env.DATA ? 'https://data.internal' : String(env.DATA_URL ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new ChecksUnavailable('The data service isn’t set up for the media Worker.');
  const req = new Request(`${base}/media/${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
  let res: Response;
  try { res = env.DATA ? await env.DATA.fetch(req) : await f(req); } catch { throw new ChecksUnavailable('The data service couldn’t be reached.'); }
  if (res.status >= 500) throw new ChecksUnavailable('The data service couldn’t answer.');
  if (!res.ok) return { allowed: false, user_id: null };
  const answer = (await res.json().catch(() => null)) as { allowed?: unknown; user_id?: unknown } | null;
  return { allowed: answer?.allowed === true, user_id: typeof answer?.user_id === 'string' ? answer.user_id : null };
}

function dataChecker(env: Env, f: Fetch): Checker {
  return {
    mode: 'data',
    async upload(token, path, bucket) {
      if (!token) return { userId: null, allowed: false };
      const a = await askDataService(env, f, token, 'can-upload', bucket ? { path, bucket } : { path });
      return { userId: a.user_id, allowed: Boolean(a.user_id) && a.allowed };
    },
    async read(token, bucket, path) {
      return (await askDataService(env, f, token, 'can-read', { bucket, path })).allowed;
    },
    old: async () => null,
  };
}

export function checkerFor(env: Env, f: Fetch): Checker {
  return authMode(env) === 'data' ? dataChecker(env, f) : supabaseChecker(env, f);
}
