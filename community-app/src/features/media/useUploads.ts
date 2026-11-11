import { useCallback, useMemo, useRef, useState } from 'react';
import { createMockUploadAdapter, kindOf, LIMITS, UploadError, validateFile, type UploadAdapter } from './uploadAdapter';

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
  /** Where the adapter says the file now lives (mock: a local object URL). */
  url?: string;
  alt: string;
}

let seq = 0;

/** Manages files attached in the composer: validation, progress, cancel and retry. */
export function useUploads(adapter: UploadAdapter = defaultAdapter) {
  const [items, setItems] = useState<Attachment[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const itemsRef = useRef<Attachment[]>([]);
  itemsRef.current = items;

  const patch = (id: string, changes: Partial<Attachment>) => setItems((list) => list.map((a) => (a.id === id ? { ...a, ...changes } : a)));

  const start = useCallback((att: Attachment) => {
    const controller = new AbortController();
    controllers.current.set(att.id, controller);
    adapter
      .upload(att.file, {
        signal: controller.signal,
        onProgress: ({ loaded, total }) => patch(att.id, { progress: total ? loaded / total : 1 }),
      })
      .then((uploaded) => patch(att.id, { status: 'done', progress: 1, url: uploaded.url }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        patch(att.id, { status: 'error', error: err instanceof UploadError ? err.message : 'The upload failed.' });
      })
      .finally(() => controllers.current.delete(att.id));
  }, [adapter]);

  const add = useCallback((files: File[]) => {
    const errors: string[] = [];
    const accepted: Attachment[] = [];
    const current = [...itemsRef.current];
    for (const file of files) {
      const problem = validateFile(file);
      if (problem) { errors.push(problem); continue; }
      const kind = kindOf(file)!;
      const all = [...current, ...accepted];
      const images = all.filter((a) => a.kind === 'image').length;
      const videos = all.filter((a) => a.kind === 'video').length;
      if (kind === 'image' && videos > 0) { errors.push('A post can have up to 4 images or one video, not both.'); continue; }
      if (kind === 'video' && (images > 0 || videos >= LIMITS.maxVideosPerPost)) { errors.push('A post can have one video, or up to 4 images.'); continue; }
      if (kind === 'image' && images >= LIMITS.maxImagesPerPost) { errors.push('You can attach up to 4 images per post.'); continue; }
      if (kind === 'captions' && (videos === 0 || all.some((a) => a.kind === 'captions'))) { errors.push('Add a video first, then one .vtt captions file.'); continue; }
      accepted.push({ id: `att-${++seq}`, file, kind, status: 'uploading', progress: 0, previewUrl: URL.createObjectURL(file), alt: '' });
    }
    if (accepted.length) {
      setItems((list) => [...list, ...accepted]);
      accepted.forEach(start);
    }
    setRejections(errors);
  }, [start]);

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

const defaultAdapter = createMockUploadAdapter();
