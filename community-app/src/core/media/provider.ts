/**
 * The media module's switch (Joey, 2026-11-14: "I want everything as a module"). Where the app's images and
 * files live is one setting, so storage can move from Supabase to Cloudflare on its own, and back:
 *
 *   VITE_MEDIA_BACKEND=supabase   (the default) Supabase Storage and the optimise-image Edge Function.
 *   VITE_MEDIA_BACKEND=r2         Cloudflare R2 through the media Worker (cloudflare/media), whose address is
 *                                 VITE_MEDIA_URL. Without that address the app stays on Supabase.
 *
 * Files are kept under the same bucket names and paths in both places, and the database stores paths, not
 * addresses, so switching needs no database change once the files are copied across.
 */
import { publicPictureUrl, picturePathFromUrl as supabasePicturePath } from './upload';
import type { SignedLink } from './signedUrls';

export type MediaBackend = 'supabase' | 'r2';

export interface MediaConfig {
  backend: MediaBackend;
  /** The Supabase project's address (for Supabase Storage, and to read old addresses). */
  supabaseUrl: string;
  /** The media Worker's address, when backend is r2. */
  mediaUrl: string;
}

const trim = (s: string | undefined) => (s ?? '').trim().replace(/\/$/, '');

export function mediaConfig(env: Record<string, unknown> = import.meta.env): MediaConfig {
  const str = (k: string) => (typeof env[k] === 'string' ? (env[k] as string) : undefined);
  const mediaUrl = trim(str('VITE_MEDIA_URL'));
  const backend: MediaBackend = str('VITE_MEDIA_BACKEND') === 'r2' && /^https?:\/\//.test(mediaUrl) ? 'r2' : 'supabase';
  return { backend, supabaseUrl: trim(str('VITE_SUPABASE_URL')), mediaUrl };
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** The public address of a banner or picture, wherever pictures live now. */
export function pictureUrl(cfg: MediaConfig, path: string): string {
  if (cfg.backend === 'r2') return `${cfg.mediaUrl}/pictures/${encodePath(path)}`;
  return cfg.supabaseUrl ? publicPictureUrl(cfg.supabaseUrl, path) : '';
}

/** One of our own picture addresses (from either place) back to its path, or null for anything else. */
export function picturePath(cfg: MediaConfig, url: string): string | null {
  if (cfg.supabaseUrl) {
    const fromSupabase = supabasePicturePath(cfg.supabaseUrl, url);
    if (fromSupabase) return fromSupabase;
  }
  if (cfg.mediaUrl) {
    const prefix = `${cfg.mediaUrl}/pictures/`;
    if (url.startsWith(prefix)) {
      try {
        const path = url.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
        return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(path) && !path.includes('..') ? path : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Banners and pictures in their kept widths ({kind}/{owner}/{slot}/{width}/{file}): a srcset. */
export function pictureSrcSetFor(cfg: MediaConfig, path: string): string | undefined {
  const m = /^([^/]+\/[^/]+\/(banner|avatar))\/(\d+)\/([^/]+\.webp)$/.exec(path);
  if (!m) return undefined;
  const widths = m[2] === 'banner' ? [2400, 1200, 640] : [800, 400, 160];
  return widths.map((w) => `${pictureUrl(cfg, `${m[1]}/${w}/${m[4]}`)} ${w}w`).join(', ');
}

/**
 * A time-limited link to a private file from the media Worker, which asks the database whether the caller
 * may see it (public.can_read_media). token is the member's sign-in, or null for a visitor.
 */
/** extraHeaders: X-View-As while a Super Admin views the site as a member level (cloudflareMedia.ts), so the link is
 *  only given when that level may see the file. */
export async function signWithWorker(cfg: MediaConfig, token: string | null, bucket: string, path: string, ttlSeconds: number, download?: string, f: typeof fetch = fetch, extraHeaders: Record<string, string> = {}): Promise<SignedLink> {
  const res = await f(`${cfg.mediaUrl}/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}`, ...extraHeaders } : {}) },
    body: JSON.stringify({ bucket, path, ttl: ttlSeconds, ...(download ? { download } : {}) }),
  });
  if (!res.ok) throw new Error('That file can’t be shown.');
  const link = (await res.json()) as Partial<SignedLink>;
  if (typeof link.url !== 'string' || typeof link.expiresAt !== 'number') throw new Error('That file can’t be shown.');
  return { url: link.url, expiresAt: link.expiresAt };
}
