/**
 * The real upload path (VITE_BACKEND=supabase), behind the same UploadAdapter interface as the mock:
 *   1. put the image (already optimised in the browser) in the private incoming bucket, at a path the
 *      storage rules let this member use for this target;
 *   2. ask the optimise-image Edge Function to check it and make the WebP and AVIF versions (it keeps the
 *      original for the Super Admin and removes the incoming file);
 *   3. hand back where it ended up: a public address for banners and pictures, a signed link for private
 *      images (the post itself keeps the path, and readers get their own signed links).
 * Video never goes here: the Super Admin's videos go to Cloudflare Stream (./stream.ts).
 */
import { imageExtension, incomingPath, kindOf, MAX_IMAGE_BYTES, newFileId, publicPictureUrl, UploadError, type MediaBucket, type UploadAdapter, type UploadTarget } from './upload';
import type { SignedUrlCache } from './signedUrls';

/** The few parts of the Supabase client this needs, so tests can pass a stand-in. */
export interface StorageClient {
  auth: { getUser(): Promise<{ data: { user: { id: string } | null } }> };
  storage: {
    from(bucket: string): {
      upload(path: string, file: Blob, options: { contentType: string; upsert: boolean }): Promise<{ error: { message: string; statusCode?: string } | null }>;
      remove(paths: string[]): Promise<unknown>;
    };
  };
  functions: { invoke(name: string, options: { body: unknown }): Promise<{ data: unknown; error: { message: string; context?: unknown } | null }> };
}

export interface OptimiseResponse {
  bucket: MediaBucket;
  path: string;
  width: number;
  height: number;
  animated: boolean;
  files: { path: string; width: number; height: number }[];
}

export function isOptimiseResponse(x: unknown): x is OptimiseResponse {
  const r = x as Partial<OptimiseResponse> | null;
  return Boolean(r && typeof r.path === 'string' && (r.bucket === 'post-images' || r.bucket === 'portfolio' || r.bucket === 'pictures'));
}

/** What the Edge Function said went wrong, when it said (its answers carry { error }). */
async function functionError(error: { message: string; context?: unknown }): Promise<string> {
  const ctx = error.context as { json?: () => Promise<{ error?: string }> } | undefined;
  try {
    const body = ctx?.json ? await ctx.json() : null;
    if (body?.error) return body.error;
  } catch { /* fall through */ }
  return 'The image couldn’t be processed. Try again.';
}

export function createSupabaseUploadAdapter(deps: { client: StorageClient; target: UploadTarget; supabaseUrl: string; signed: SignedUrlCache; newId?: () => string }): UploadAdapter {
  const { client, target, supabaseUrl, signed } = deps;
  return {
    async upload(file, { onProgress, signal }) {
      if (kindOf(file) !== 'image') throw new UploadError('Only images can be uploaded here. Share video and audio as a link.', false);
      if (file.size > MAX_IMAGE_BYTES) throw new UploadError(`${file.name} is larger than 10 MB. Try exporting a smaller image.`, false);
      const ext = imageExtension(file);
      if (!ext) throw new UploadError('Use a JPG, PNG, WebP, GIF or AVIF image.', false);
      const { data } = await client.auth.getUser();
      if (!data.user) throw new UploadError('Sign in to upload.', false);
      const path = incomingPath(target, data.user.id, (deps.newId ?? newFileId)(), ext);
      const total = file.size;
      onProgress?.({ loaded: 0, total });

      const { error } = await client.storage.from('incoming').upload(path, file, { contentType: file.type, upsert: false });
      if (error) {
        const refused = /row-level security|not authorized|unauthorized|403/i.test(`${error.message} ${error.statusCode ?? ''}`);
        throw new UploadError(refused ? 'You can’t upload that here.' : 'The upload didn’t finish. Check your connection and try again.', !refused);
      }
      if (signal?.aborted) {
        await client.storage.from('incoming').remove([path]);
        throw new UploadError('Upload cancelled.', true);
      }
      onProgress?.({ loaded: Math.round(total * 0.7), total });

      const result = await client.functions.invoke('optimise-image', { body: { path } });
      if (result.error) throw new UploadError(await functionError(result.error), true);
      if (!isOptimiseResponse(result.data)) throw new UploadError('The image couldn’t be processed. Try again.', true);
      const done = result.data;
      if (signal?.aborted) throw new UploadError('Upload cancelled.', true);
      onProgress?.({ loaded: total, total });
      const url = done.bucket === 'pictures' ? publicPictureUrl(supabaseUrl, done.path) : await signed.get(done.bucket, done.path);
      return { url, kind: 'image', name: file.name, size: file.size, path: done.path, bucket: done.bucket, width: done.width, height: done.height };
    },
  };
}
