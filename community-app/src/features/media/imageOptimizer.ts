/**
 * Web optimisation for uploaded images, done in the browser before the upload starts:
 * - resized so the long edge is at most the size it will be shown at (sharp on retina screens),
 * - saved as WebP at high quality (0.9), which looks the same as the original to the eye,
 * - re-drawn from the pixels, so camera metadata (GPS location, device, time) is dropped,
 * - turned upright if the camera saved it rotated.
 * Animated GIFs are left as they are (re-drawing would freeze them).
 * Phase 2 repeats this on the server (and makes AVIF copies), so a modified client can't skip it;
 * the untouched original is kept for the super-admin only.
 */

export const IMAGE_LIMITS = {
  /** Post images and project covers. */
  post: 2560,
  /** Profile, event and Space banners. */
  banner: 2400,
  /** Profile, event and Space pictures. */
  avatar: 800,
  /** A video's custom thumbnail (shown at most full-HD width). */
  poster: 1920,
} as const;

export const WEBP_QUALITY = 0.9;

export interface OptimizedImage {
  file: File;
  optimized: boolean;
  before: number;
  after: number;
  width?: number;
  height?: number;
}

/** Size that fits inside max × max, never enlarging. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function webpName(name: string): string {
  return name.replace(/\.[^.]+$/, '') + '.webp';
}

export async function optimizeImage(file: File, max: number = IMAGE_LIMITS.post): Promise<OptimizedImage> {
  const keep: OptimizedImage = { file, optimized: false, before: file.size, after: file.size };
  if (file.type === 'image/gif' || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return keep;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return keep;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY));
    if (!blob || blob.type !== 'image/webp') return keep;
    const out = new File([blob], webpName(file.name), { type: 'image/webp', lastModified: Date.now() });
    return { file: out, optimized: true, before: file.size, after: out.size, width, height };
  } catch {
    return keep;
  }
}

/**
 * A video's custom thumbnail (the composer's "Upload a still"): optimised like every other image,
 * then given a local address for the preview and the post. Falls back to the file as chosen when
 * the browser can't re-draw it.
 */
export async function optimizedPosterUrl(file: File): Promise<string> {
  const { file: out } = await optimizeImage(file, IMAGE_LIMITS.poster);
  return URL.createObjectURL(out);
}
