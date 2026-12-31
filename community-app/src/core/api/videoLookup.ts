/**
 * A pasted video's public title and length (video_autofill, REEL-002): asked by the data service from YouTube or Vimeo,
 * never by this page. The preview answers with sample details and calls nobody; Supabase has none.
 */
import { BACKEND } from './backend';
import { call } from './cloudflareClient';

export type VideoLookup =
  | { found: true; title: string | null; seconds: number | null }
  /** hidden: private, removed or not allowed on other sites. unavailable: couldn't be asked just now. */
  | { found: false; reason: 'hidden' | 'unavailable' };

const UNAVAILABLE: VideoLookup = { found: false, reason: 'unavailable' };

export async function lookUpVideo(url: string): Promise<VideoLookup> {
  if (BACKEND === 'mock') {
    return /vimeo\.com/.test(url) ? { found: true, title: 'Sample Vimeo video', seconds: 95 } : { found: true, title: 'Sample YouTube video', seconds: null };
  }
  if (BACKEND !== 'cloudflare') return UNAVAILABLE;
  const r = await call<{ found?: unknown; title?: unknown; seconds?: unknown; reason?: unknown }>('/m/video-autofill/lookup', { body: { url } });
  if (!r.ok || !r.value) return UNAVAILABLE;
  const { found, title, seconds, reason } = r.value;
  if (found !== true) return { found: false, reason: reason === 'hidden' ? 'hidden' : 'unavailable' };
  return { found: true, title: typeof title === 'string' && title ? title : null, seconds: typeof seconds === 'number' ? seconds : null };
}
