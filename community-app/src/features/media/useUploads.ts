import { useCallback, useMemo, useRef, useState } from 'react';
import { IMAGE_LIMITS, optimizeImage } from './imageOptimizer';
import { uploadAdapterFor } from '@/core/api';
import { t } from '@/core/i18n';
import { kindOf, LIMITS, mockUploadSettings, UploadError, validateFile, type MediaBucket, type UploadAdapter } from './uploadAdapter';

export type AttachmentStatus = 'uploading' | 'done' | 'error';

export interface Attachment {
  id: string;
  file: File;
  kind: 'image' | 'video' | 'captions';
  status: AttachmentStatus;
  progress: number;
  error?: string;
  /** Local preview shown immediately; never leaves the browser. */
  previewUrl: string;
  /** Where the adapter says the file can be shown from (mock: a local object URL; live: a public or signed address). */
  url?: string;
  /** Live backend: where the optimised image is stored. A post keeps this, never the address. */
  path?: string;
  bucket?: MediaBucket;
  /** The Super Admin's video on Cloudflare Stream (mock until Stream is connected). */
  streamUid?: string;
  alt: string;
  /** Set once an image has been optimised for the web before upload. */
  optimized?: { before: number; after: number; width?: number; height?: number };
  /** Demo only: make this upload fail once, to show the retry path. */
  simulateFailure?: boolean;
}

let seq = 0;

/**
 * Manages files attached in the composer: validation, web optimisation of images, progress,
 * cancel and retry. Video files are accepted only when allowVideo (the super-admin).
 */
export function useUploads({ adapter: given, allowVideo = false }: { adapter?: UploadAdapter; allowVideo?: boolean } = {}) {
  // Posts' uploads: images to storage (mock or Supabase), the Super Admin's videos to Cloudflare Stream (mock).
  const adapter = useMemo(() => given ?? uploadAdapterFor({ purpose: 'post' }), [given]);
  const [items, setItems] = useState<Attachment[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const itemsRef = useRef<Attachment[]>([]);
  itemsRef.current = items;

  const patch = (id: string, changes: Partial<Attachment>) => setItems((list) => list.map((a) => (a.id === id ? { ...a, ...changes } : a)));

  const start = useCallback(async (att: Attachment) => {
    const controller = new AbortController();
    controllers.current.set(att.id, controller);
    let file = att.file;
    if (att.kind === 'image' && !att.optimized) {
      const result = await optimizeImage(att.file, IMAGE_LIMITS.post);
      if (controller.signal.aborted) return;
      if (result.optimized) {
        file = result.file;
        patch(att.id, { file, optimized: { before: result.before, after: result.after, width: result.width, height: result.height } });
      }
    }
    if (att.simulateFailure) { mockUploadSettings.failNext = true; patch(att.id, { simulateFailure: false }); }
    adapter
      .upload(file, {
        signal: controller.signal,
        onProgress: ({ loaded, total }) => patch(att.id, { progress: total ? loaded / total : 1 }),
      })
      .then((uploaded) => patch(att.id, { status: 'done', progress: 1, url: uploaded.url, path: uploaded.path, bucket: uploaded.bucket, streamUid: uploaded.streamUid }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        patch(att.id, { status: 'error', error: err instanceof UploadError ? err.message : t('media:useUploads.failed') });
      })
      .finally(() => controllers.current.delete(att.id));
  }, [adapter]);

  const add = useCallback((files: File[], { simulateFailure = false }: { simulateFailure?: boolean } = {}) => {
    const errors: string[] = [];
    const accepted: Attachment[] = [];
    const current = [...itemsRef.current];
    for (const file of files) {
      const problem = validateFile(file, { allowVideo });
      if (problem) { errors.push(problem); continue; }
      const kind = kindOf(file)!;
      const all = [...current, ...accepted];
      const images = all.filter((a) => a.kind === 'image').length;
      const videos = all.filter((a) => a.kind === 'video').length;
      if (kind === 'image' && videos > 0) { errors.push(t('media:useUploads.notBoth', { count: LIMITS.maxImagesPerPost })); continue; }
      if (kind === 'video' && (images > 0 || videos >= LIMITS.maxVideosPerPost)) { errors.push(t('media:useUploads.oneVideo', { count: LIMITS.maxImagesPerPost })); continue; }
      if (kind === 'image' && images >= LIMITS.maxImagesPerPost) { errors.push(t('media:useUploads.maxImages', { count: LIMITS.maxImagesPerPost })); continue; }
      if (kind === 'captions' && (videos === 0 || all.some((a) => a.kind === 'captions'))) { errors.push(t('media:useUploads.captionsAfterVideo')); continue; }
      accepted.push({ id: `att-${++seq}`, file, kind, status: 'uploading', progress: 0, previewUrl: URL.createObjectURL(file), alt: '', simulateFailure: simulateFailure && accepted.length === 0 });
    }
    if (accepted.length) {
      setItems((list) => [...list, ...accepted]);
      accepted.forEach(start);
    }
    setRejections(errors);
  }, [start, allowVideo]);

  const retry = useCallback((id: string) => {
    const target = itemsRef.current.find((a) => a.id === id);
    if (!target) return;
    const reset: Attachment = { ...target, status: 'uploading', progress: 0, error: undefined };
    setItems((list) => list.map((a) => (a.id === id ? reset : a)));
    start(reset);
  }, [start]);

  const remove = useCallback((id: string) => {
    controllers.current.get(id)?.abort();
    setItems((list) => {
      const target = list.find((a) => a.id === id);
      // Removing the video also drops its captions file.
      return list.filter((a) => a.id !== id && !(target?.kind === 'video' && a.kind === 'captions'));
    });
  }, []);

  const setAlt = useCallback((id: string, alt: string) => patch(id, { alt }), []);

  const reset = useCallback(() => {
    controllers.current.forEach((c) => c.abort());
    controllers.current.clear();
    setItems([]);
    setRejections([]);
  }, []);

  const summary = useMemo(() => ({
    uploading: items.some((a) => a.status === 'uploading'),
    failed: items.some((a) => a.status === 'error'),
    images: items.filter((a) => a.kind === 'image'),
    video: items.find((a) => a.kind === 'video'),
    captions: items.find((a) => a.kind === 'captions'),
  }), [items]);

  return { items, rejections, add, retry, remove, setAlt, reset, ...summary };
}
