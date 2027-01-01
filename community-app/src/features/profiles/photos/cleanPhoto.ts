/**
 * Draws a photo again from its pixels before it leaves the device, which leaves behind everything else in the file: where
 * and when it was taken, and the camera or phone. The media service keeps the file it is sent, so this has to happen here.
 * optimizeImage (features/media) does the same for posts but hands back the untouched file when the browser can't save WebP
 * (Safari). This one saves a JPG there, and answers null when it can't draw the photo at all: then nothing is sent.
 */
import { fitWithin, IMAGE_LIMITS, WEBP_QUALITY } from '@/features/media/imageOptimizer';

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

async function pixelsOf(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: b, width: b.width, height: b.height, done: () => b.close?.() };
    } catch { /* an older browser: load it as a picture instead */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
const save = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, WEBP_QUALITY));

export async function cleanPhoto(file: File): Promise<File | null> {
  try {
    const photo = await pixelsOf(file);
    const { width, height } = fitWithin(photo.width, photo.height, IMAGE_LIMITS.post);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || !width || !height) { photo.done(); return null; }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo.source, 0, 0, width, height);
    photo.done();
    // Named by us: the file's own name can say who or where, too.
    const webp = await save(canvas, 'image/webp');
    if (webp?.type === 'image/webp') return new File([webp], 'photo.webp', { type: 'image/webp' });
    // A JPG can't be see-through, so a transparent picture gets a white background instead of a black one.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    const jpg = await save(canvas, 'image/jpeg');
    return jpg?.type === 'image/jpeg' ? new File([jpg], 'photo.jpg', { type: 'image/jpeg' }) : null;
  } catch {
    return null;
  }
}
