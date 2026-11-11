/**
 * Upload adapter interface. Phase 1 ships a MOCK adapter that simulates progress and failures
 * entirely in the browser; Phase 2 swaps in object storage (signed uploads, transcoding) behind
 * the same interface without touching the composer.
 */
export interface UploadProgress {
  loaded: number;
  total: number;
}

export interface UploadedMedia {
  /** Where the file can be shown from. For the mock adapter: a browser-local object URL. */
  url: string;
  kind: 'image' | 'video' | 'captions';
  name: string;
  size: number;
}

export interface UploadAdapter {
  upload(file: File, options: { onProgress?: (p: UploadProgress) => void; signal?: AbortSignal }): Promise<UploadedMedia>;
}

export class UploadError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

export const LIMITS = {
  imageTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  videoTypes: ['video/mp4', 'video/quicktime', 'video/webm'],
  captionExtensions: ['.vtt'],
  maxImageBytes: 20 * 1024 * 1024,
  maxVideoBytes: 500 * 1024 * 1024,
  maxImagesPerPost: 4,
  maxVideosPerPost: 1,
} as const;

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
  if ((LIMITS.imageTypes as readonly string[]).includes(file.type)) return 'image';
  if ((LIMITS.videoTypes as readonly string[]).includes(file.type)) return 'video';
  if (LIMITS.captionExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))) return 'captions';
  return null;
}

/**
 * Friendly validation before any upload starts. Returns an error message or null.
 * Members never upload audio, and only the super-admin uploads video files (allowVideo);
 * everyone else shares video and audio as links, which become players in the post.
 */
export function validateFile(file: File, { allowVideo = false }: { allowVideo?: boolean } = {}): string | null {
  if (isAudioFile(file)) return `${file.name} ${AUDIO_REFUSED}`;
  if (isVideoFile(file) && !allowVideo) return `${file.name} ${VIDEO_REFUSED}`;
  const kind = kindOf(file);
  if (!kind) return allowVideo
    ? `${file.name}: use a JPG, PNG, WebP or GIF image, an MP4, MOV or WebM video, or a .vtt captions file.`
    : `${file.name}: use a JPG, PNG, WebP or GIF image.`;
  if (kind === 'captions' && !allowVideo) return `${file.name}: captions files go with uploaded videos, which only the community super-admin can add.`;
  if (kind === 'image' && file.size > LIMITS.maxImageBytes) return `${file.name} is larger than 20 MB. Try exporting a smaller image.`;
  if (kind === 'video' && file.size > LIMITS.maxVideoBytes) return `${file.name} is larger than the 500 MB demo limit. Try a shorter clip or a lighter export.`;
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
        if (!kind) return reject(new UploadError('Unsupported file type.', false));
        const shouldFail = mockUploadSettings.failNext || /fail/i.test(file.name);
        mockUploadSettings.failNext = false;
        let step = 0;
        const timer = setInterval(() => {
          step += 1;
          onProgress?.({ loaded: Math.min(file.size, Math.round((file.size * step) / steps)), total: file.size });
          if (shouldFail && step === Math.ceil(steps * 0.6)) {
            clearInterval(timer);
            reject(new UploadError('The connection dropped during the upload (simulated).', true));
          } else if (step >= steps) {
            clearInterval(timer);
            resolve({ url: URL.createObjectURL(file), kind, name: file.name, size: file.size });
          }
        }, tickMs);
        signal?.addEventListener('abort', () => {
          clearInterval(timer);
          reject(new UploadError('Upload cancelled.', true));
        });
      });
    },
  };
}
