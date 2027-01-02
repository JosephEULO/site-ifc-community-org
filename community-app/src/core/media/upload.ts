/**
 * Uploads (plan, section 2f). One interface, two backends:
 * - the MOCK adapter (preview and tests) simulates progress and failures entirely in the browser;
 * - the Supabase adapter (./supabaseUpload.ts, used when VITE_BACKEND=supabase) puts the image in the private
 *   incoming bucket and has the optimise-image Edge Function make the WebP and AVIF versions.
 * Screens get the right one from '@/core/api' (uploadAdapterFor) and never know which answers.
 */
import { t } from '@/core/i18n';
export interface UploadProgress {
  loaded: number;
  total: number;
}

export interface UploadedMedia {
  /**
   * Where the file can be shown from right now. Mock: a browser-local object URL. Supabase: a public address
   * for banners and pictures, or a time-limited signed link for private images (the post keeps `path`).
   */
  url: string;
  kind: 'image' | 'video' | 'captions';
  name: string;
  size: number;
  /** Supabase: where the optimised image is stored, in `bucket`. This is what a post or picture keeps. */
  path?: string;
  bucket?: MediaBucket;
  width?: number;
  height?: number;
  /** A Super Admin video on Cloudflare Stream (mock until Stream is connected). */
  streamUid?: string;
}

export type MediaBucket = 'post-images' | 'portfolio' | 'pictures';

/** Whose banner or picture an upload is for (the database checks who may change it, plan 2f). */
export type PictureKind = 'profile' | 'space' | 'event' | 'project' | 'hero' | 'site' | 'resource' | 'rough_cut_event' | 'chapter';
export type PictureSlot = 'banner' | 'avatar';

/** What an upload is for. It decides the size cap, where the file goes and who may read it. */
export type UploadTarget =
  | { purpose: 'post' }
  | { purpose: 'portfolio' }
  | { purpose: 'poster' }
  | { purpose: 'picture'; kind: PictureKind; ownerId: string; slot: PictureSlot };

export interface UploadAdapter {
  upload(file: File, options: { onProgress?: (p: UploadProgress) => void; signal?: AbortSignal }): Promise<UploadedMedia>;
}

export class UploadError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

/** 10 MB per image (plan, section 3), the same as every storage bucket. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const LIMITS = {
  imageTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
  videoTypes: ['video/mp4', 'video/quicktime', 'video/webm'],
  captionExtensions: ['.vtt'],
  maxImageBytes: MAX_IMAGE_BYTES,
  maxVideoBytes: 500 * 1024 * 1024,
  maxImagesPerPost: 4,
  maxVideosPerPost: 1,
} as const;

export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,.jpg,.jpeg,.png,.webp,.gif,.avif';

const IMAGE_MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
};

const IMAGE_EXT_TO_EXT: Record<string, string> = {
  jpg: 'jpg',
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
  avif: 'avif',
};

function normalizedImageMime(type: string | undefined): string {
  const lower = (type ?? '').trim().toLowerCase();
  return IMAGE_MIME_ALIASES[lower] ?? lower;
}

function imageExtFromName(name: string | undefined): string | null {
  if (!name) return null;
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? (IMAGE_EXT_TO_EXT[m[1]!.toLowerCase()] ?? null) : null;
}

const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|aif|aiff)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|avi|mkv)$/i;

export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_EXT.test(file.name);
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT.test(file.name);
}

export const AUDIO_REFUSED = 'can’t be uploaded: audio is shared as a link. Paste a SoundCloud, Spotify or Bandcamp link, or a link to the audio file, on its own line in your post.';
export const VIDEO_REFUSED = 'can’t be uploaded: video is shared as a link. Paste a YouTube or Vimeo link, or a link to the video file, on its own line in your post.';

export function kindOf(file: File): 'image' | 'video' | 'captions' | null {
  const mime = normalizedImageMime(file.type);
  if ((LIMITS.imageTypes as readonly string[]).includes(mime)) return 'image';
  if ((!mime || mime === 'application/octet-stream') && imageExtFromName(file.name)) return 'image';
  if ((LIMITS.videoTypes as readonly string[]).includes(file.type.trim().toLowerCase())) return 'video';
  if (LIMITS.captionExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))) return 'captions';
  return null;
}

/**
 * Friendly validation before any upload starts. Returns an error message or null.
 * Members never upload audio, and only the super-admin uploads video files (allowVideo);
 * everyone else shares video and audio as links, which become players in the post.
 */
export function validateFile(file: File, { allowVideo = false }: { allowVideo?: boolean } = {}): string | null {
  const name = file.name;
  if (isAudioFile(file)) return t('core:Upload.audioRefused', { name });
  if (isVideoFile(file) && !allowVideo) return t('core:Upload.videoRefused', { name });
  const kind = kindOf(file);
  if (!kind) return allowVideo ? t('core:Upload.typeWithVideo', { name }) : t('core:Upload.type', { name });
  if (kind === 'captions' && !allowVideo) return t('core:Upload.captionsAdmin', { name });
  if (kind === 'image' && file.size > LIMITS.maxImageBytes) return t('core:Upload.imageSize', { name });
  if (kind === 'video' && file.size > LIMITS.maxVideoBytes) return t('core:Upload.videoSize', { name });
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Shared switch the composer uses to demonstrate the failure and retry path. */
export const mockUploadSettings = { failNext: false };

export function createMockUploadAdapter(opts: { tickMs?: number; steps?: number } = {}): UploadAdapter {
  const tickMs = opts.tickMs ?? 120;
  const steps = opts.steps ?? 14;
  return {
    upload(file, { onProgress, signal }) {
      const kind = kindOf(file);
      return new Promise<UploadedMedia>((resolve, reject) => {
        if (!kind) return reject(new UploadError(t('core:Upload.unsupported'), false));
        const shouldFail = mockUploadSettings.failNext || /fail/i.test(file.name);
        mockUploadSettings.failNext = false;
        let step = 0;
        const timer = setInterval(() => {
          step += 1;
          onProgress?.({ loaded: Math.min(file.size, Math.round((file.size * step) / steps)), total: file.size });
          if (shouldFail && step === Math.ceil(steps * 0.6)) {
            clearInterval(timer);
            reject(new UploadError(t('core:Upload.dropped'), true));
          } else if (step >= steps) {
            clearInterval(timer);
            resolve({ url: URL.createObjectURL(file), kind, name: file.name, size: file.size });
          }
        }, tickMs);
        signal?.addEventListener('abort', () => {
          clearInterval(timer);
          reject(new UploadError(t('core:Upload.cancelled'), true));
        });
      });
    },
  };
}

// Where uploads go (the same paths as supabase/functions/_shared/media.ts and the storage rules) --------

/** A random file id the storage rules accept. */
export function newFileId(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`;
  return random.replace(/[^A-Za-z0-9]/g, '').slice(0, 32).padEnd(12, '0');
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

/** The image's extension from its type (or filename when the browser omits the type), or null when it isn't one of the five image types. */
export function imageExtension(file: { type: string; name?: string }): string | null {
  const mime = normalizedImageMime(file.type);
  return EXT[mime] ?? ((!mime || mime === 'application/octet-stream') ? imageExtFromName(file.name) : null);
}

/** The path in the private incoming bucket that the storage rules let this member upload to. */
export function incomingPath(target: UploadTarget, userId: string, fileId: string, ext: string): string {
  if (target.purpose === 'picture') return `${userId}/picture/${target.kind}/${target.ownerId}/${target.slot}/${fileId}.${ext}`;
  return `${userId}/${target.purpose}/${fileId}.${ext}`;
}

/** Banners and pictures are public: their plain address in the pictures bucket. */
export function publicPictureUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/pictures/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** The public address back to its path, or null for anything else (an outside address, a blob: preview). */
export function picturePathFromUrl(supabaseUrl: string, url: string): string | null {
  const prefix = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/pictures/`;
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(path) && !path.includes('..') ? path : null;
}

/** Banners and pictures are kept in a few widths ({kind}/{owner}/{slot}/{width}/{file}): a srcset for them. */
export function pictureSrcSet(supabaseUrl: string, path: string): string | undefined {
  const m = /^([^/]+\/[^/]+\/(banner|avatar))\/(\d+)\/([^/]+\.webp)$/.exec(path);
  if (!m) return undefined;
  const widths = m[2] === 'banner' ? [2400, 1200, 640] : [800, 400, 160];
  return widths.map((w) => `${publicPictureUrl(supabaseUrl, `${m[1]}/${w}/${m[4]}`)} ${w}w`).join(', ');
}
