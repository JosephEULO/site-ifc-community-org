/**
 * One uploaded image, made ready on Cloudflare. The rules come from the same shared code the Supabase Edge
 * Function uses (supabase/functions/_shared/media.ts): which paths are allowed, the byte checks (type, 10 MB,
 * 50 megapixels), the sizes, and where each file goes. Only the pixel work is different: Cloudflare Images
 * makes the WebP sizes, so there's no 2-second CPU limit any more. WebP output drops all camera data (GPS
 * included) and turns the picture upright from its camera orientation.
 *
 * Kept as they are, like before: animated GIFs and WebPs. Also kept as is: AVIF, which Cloudflare Images
 * can't read on this plan (the app already turns photos into WebP in the browser, so this is rare).
 */
import { checkUpload, fitWithin, jpegOrientation, MediaError, parseIncomingPath, planOutputs, WEBP_QUALITY, type MediaBucket } from '../../../supabase/functions/_shared/media';

export const ALREADY_THERE = 'That file is already there.';

/** Makes one WebP that fits inside width × height, upright and without metadata. */
export type MakeWebp = (bytes: Uint8Array, width: number, height: number, quality: number) => Promise<Uint8Array>;
/** Stores one file: bucket is the app's bucket name, a folder in the R2 bucket. */
export type PutFile = (bucket: MediaBucket | 'originals', path: string, bytes: Uint8Array, contentType: string) => Promise<void>;

/** Whether an upload with this name is already stored: the original's path up to its ending, so any ending counts. */
export type NameTaken = (originalUpToEnding: string) => Promise<boolean>;

export interface Optimised {
  bucket: MediaBucket;
  path: string;
  width: number;
  height: number;
  animated: boolean;
  files: { path: string; width: number; height: number }[];
}

export async function optimiseOnCloudflare(path: string, bytes: Uint8Array, userId: string, makeWebp: MakeWebp, put: PutFile, taken: NameTaken): Promise<Optimised> {
  const upload = parseIncomingPath(path);
  if (!upload || upload.owner !== userId) throw new MediaError('That upload can’t be used.', 400);
  const check = checkUpload(bytes);
  if (!check.ok) throw new MediaError(check.error, check.status);
  if (check.animated && upload.purpose === 'poster') throw new MediaError('Use a still image for a video thumbnail.', 422);

  const keepAsIs = check.animated || check.type === 'avif';
  const plan = planOutputs(upload, { ...check, animated: keepAsIs });

  // Every upload has a name of its own, and a stored file is never written over.
  if (await taken(plan.original.path.slice(0, plan.original.path.lastIndexOf('.') + 1))) throw new MediaError(ALREADY_THERE, 409);

  await put('originals', plan.original.path, bytes, plan.original.contentType);

  if (keepAsIs) {
    const file = plan.files[0]!;
    await put(file.bucket, file.path, bytes, file.contentType);
    return { bucket: plan.bucket, path: plan.main, width: check.width, height: check.height, animated: check.animated, files: [{ path: file.path, width: check.width, height: check.height }] };
  }

  // The size the picture has once it's upright (orientations 5 to 8 swap width and height).
  const turned = check.type === 'jpeg' && jpegOrientation(bytes) >= 5;
  const upright = turned ? { width: check.height, height: check.width } : { width: check.width, height: check.height };
  const files: Optimised['files'] = [];
  let main = upright;
  for (const file of plan.files) {
    const size = fitWithin(upright.width, upright.height, file.width);
    const out = await makeWebp(bytes, size.width, size.height, WEBP_QUALITY);
    await put(file.bucket, file.path, out, file.contentType);
    files.push({ path: file.path, ...size });
    if (file.path === plan.main) main = size;
  }
  return { bucket: plan.bucket, path: plan.main, ...main, animated: false, files };
}
