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
import { t } from '@/core/i18n';

export interface R2UploadDeps {
  cfg: MediaConfig;
  target: UploadTarget;
  /** The signed-in member: their id and current sign-in token, or null. */
  session: () => Promise<{ userId: string; token: string } | null>;
  signed: SignedUrlCache;
  fetch?: typeof fetch;
  newId?: () => string;
  /** Extra headers for the upload: X-View-As while a Super Admin views the site as a member level, so the Worker refuses it. */
  headers?: () => Record<string, string>;
}

export function createR2UploadAdapter(deps: R2UploadDeps): UploadAdapter {
  const f = deps.fetch ?? fetch;
  return {
    async upload(file, { onProgress, signal }) {
      if (kindOf(file) !== 'image') throw new UploadError(t('core:Upload.imagesOnly'), false);
      if (file.size > MAX_IMAGE_BYTES) throw new UploadError(t('core:Upload.imageSize', { name: file.name }), false);
      const ext = imageExtension(file);
      if (!ext) throw new UploadError(t('core:Upload.imageType'), false);
      const session = await deps.session();
      if (!session) throw new UploadError(t('core:Upload.signIn'), false);
      const path = incomingPath(deps.target, session.userId, (deps.newId ?? newFileId)(), ext);
      const total = file.size;
      onProgress?.({ loaded: 0, total });

      let res: Response;
      try {
        res = await f(`${deps.cfg.mediaUrl}/upload`, {
          method: 'POST',
          headers: { ...(deps.headers?.() ?? {}), Authorization: `Bearer ${session.token}`, 'X-Upload-Path': path, 'Content-Type': file.type },
          body: file,
          signal,
        });
      } catch {
        if (signal?.aborted) throw new UploadError(t('core:Upload.cancelled'), true);
        throw new UploadError(t('core:Upload.unfinished'), true);
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        // Viewing the site as a member level: the Worker's own words ("Exit View as to make changes").
        if (res.status === 403 && body?.code === 'viewing_as' && body.error) throw new UploadError(body.error, false);
        if (res.status === 401 || res.status === 403) throw new UploadError(res.status === 401 ? t('core:Upload.signIn') : t('core:Upload.refused'), false);
        throw new UploadError(body?.error ?? t('core:Upload.processing'), res.status >= 500);
      }
      const done = await res.json().catch(() => null);
      if (!isOptimiseResponse(done)) throw new UploadError(t('core:Upload.processing'), true);
      if (signal?.aborted) throw new UploadError(t('core:Upload.cancelled'), true);
      onProgress?.({ loaded: total, total });
      const url = done.bucket === 'pictures' ? pictureUrl(deps.cfg, done.path) : await deps.signed.get(done.bucket, done.path);
      return { url, kind: 'image', name: file.name, size: file.size, path: done.path, bucket: done.bucket, width: done.width, height: done.height };
    },
  };
}
