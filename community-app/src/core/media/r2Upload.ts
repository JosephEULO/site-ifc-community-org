/**
 * The upload path when media is on Cloudflare (VITE_MEDIA_BACKEND=r2), behind the same UploadAdapter interface
 * as Supabase's (./supabaseUpload.ts): the image (already made smaller in the browser) goes straight to the
 * media Worker with the member's sign-in and the same incoming path the storage rules use. The Worker checks
 * sign-in and permission with the database, makes the WebP sizes and stores them in R2, then this hands back a
 * public address for banners and pictures, or a signed link for private images.
 */
import { imageExtension, incomingPath, kindOf, MAX_IMAGE_BYTES, newFileId, UploadError, type UploadAdapter, type UploadTarget } from './upload';
import { isOptimiseResponse } from './supabaseUpload';
import { pictureUrl, type MediaConfig } from './provider';
import type { SignedUrlCache } from './signedUrls';

export interface R2UploadDeps {
  cfg: MediaConfig;
  target: UploadTarget;
  /** The signed-in member: their id and current sign-in token, or null. */
  session: () => Promise<{ userId: string; token: string } | null>;
  signed: SignedUrlCache;
  fetch?: typeof fetch;
  newId?: () => string;
}

export function createR2UploadAdapter(deps: R2UploadDeps): UploadAdapter {
  const f = deps.fetch ?? fetch;
  return {
    async upload(file, { onProgress, signal }) {
      if (kindOf(file) !== 'image') throw new UploadError('Only images can be uploaded here. Share video and audio as a link.', false);
      if (file.size > MAX_IMAGE_BYTES) throw new UploadError(`${file.name} is larger than 10 MB. Try exporting a smaller image.`, false);
      const ext = imageExtension(file);
      if (!ext) throw new UploadError('Use a JPG, PNG, WebP, GIF or AVIF image.', false);
      const session = await deps.session();
      if (!session) throw new UploadError('Sign in to upload.', false);
      const path = incomingPath(deps.target, session.userId, (deps.newId ?? newFileId)(), ext);
      const total = file.size;
      onProgress?.({ loaded: 0, total });

      let res: Response;
      try {
        res = await f(`${deps.cfg.mediaUrl}/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}`, 'X-Upload-Path': path, 'Content-Type': file.type },
          body: file,
          signal,
        });
      } catch {
        if (signal?.aborted) throw new UploadError('Upload cancelled.', true);
        throw new UploadError('The upload didn’t finish. Check your connection and try again.', true);
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        if (res.status === 401 || res.status === 403) throw new UploadError(res.status === 401 ? 'Sign in to upload.' : 'You can’t upload that here.', false);
        throw new UploadError(body?.error ?? 'The image couldn’t be processed. Try again.', res.status >= 500);
      }
      const done = await res.json().catch(() => null);
      if (!isOptimiseResponse(done)) throw new UploadError('The image couldn’t be processed. Try again.', true);
      if (signal?.aborted) throw new UploadError('Upload cancelled.', true);
      onProgress?.({ loaded: total, total });
      const url = done.bucket === 'pictures' ? pictureUrl(deps.cfg, done.path) : await deps.signed.get(done.bucket, done.path);
      return { url, kind: 'image', name: file.name, size: file.size, path: done.path, bucket: done.bucket, width: done.width, height: done.height };
    },
  };
}
