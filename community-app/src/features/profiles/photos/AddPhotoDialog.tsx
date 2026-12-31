import { useEffect, useId, useRef, useState } from 'react';
import { uploadAdapterFor } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { MAX_IMAGE_BYTES } from '@/core/media/upload';
import { addPhoto, type PhotoDetails } from '@/core/profilePhotos';
import { useAfterWrite } from '@/core/useAfterWrite';
import { Button, Icon } from '@/design-system';
import { AdminDialog, Errors } from '@/features/admin/AdminDialog';
import { cleanPhoto, PHOTO_TYPES } from './cleanPhoto';
import { PhotoFields } from './PhotoFields';

/**
 * Add a photo to your own profile. Nothing leaves the device until "Add photo" is pressed, and what leaves is a redrawn copy
 * without the location and camera details (cleanPhoto).
 */
export function AddPhotoDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT('mod_profile_photos');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const fileId = useId();
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [details, setDetails] = useState<PhotoDetails>({ description: '', collection: 'on_set', visibleTo: 'everyone' });
  const [progress, setProgress] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  /** The uploaded copy of the chosen photo, so trying again after a refusal doesn't upload it twice. */
  const uploaded = useRef<{ path: string; src?: string } | null>(null);
  const sending = useRef<AbortController | null>(null);

  useEffect(() => () => sending.current?.abort(), []);
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);

  function choose(file: File | undefined) {
    if (!file) return;
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return setErrors([t('errors.type')]);
    if (file.size > MAX_IMAGE_BYTES) return setErrors([t('errors.size')]);
    uploaded.current = null;
    setErrors([]);
    setPicked({ file, url: URL.createObjectURL(file) });
  }

  async function add() {
    if (!picked) return setErrors([t('errors.choose')]);
    const stop = new AbortController();
    sending.current = stop;
    setErrors([]);
    setProgress(0);
    try {
      if (!uploaded.current) {
        const clean = await cleanPhoto(picked.file);
        if (stop.signal.aborted) return;
        if (!clean) return setErrors([t('errors.redraw')]);
        const media = await uploadAdapterFor({ purpose: 'portfolio' }).upload(clean, { signal: stop.signal, onProgress: (p) => setProgress(p.total ? p.loaded / p.total : 1) });
        // The preview has no storage: its picture stays in this tab.
        uploaded.current = media.path ? { path: media.path } : { path: media.url, src: media.url };
      }
      const r = await addPhoto(viewer, { ...details, ...uploaded.current });
      if (!r.ok) return setErrors(r.errors.length ? r.errors : [t('common:error')]);
      await afterWrite();
      onClose();
    } catch (e) {
      if (!stop.signal.aborted) setErrors([e instanceof Error && e.message ? e.message : t('common:error')]);
    } finally {
      if (!stop.signal.aborted) setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <AdminDialog title={t('add.title')} description={t('add.help')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="flex flex-col gap-2">
          {picked && <img src={picked.url} alt={t('add.preview')} className="max-h-64 w-full rounded-lg bg-black object-contain" />}
          <input id={fileId} type="file" accept={PHOTO_TYPES.join(',')} disabled={busy} aria-describedby={`${fileId}-h`} className="peer sr-only"
            onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          <label htmlFor={fileId} className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-tungsten/70 px-4 py-3 text-sm font-semibold text-tungsten hover:bg-tungsten/10 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-tungsten peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
            <Icon name="image" className="size-5" />{picked ? t('add.chooseAnother') : t('add.choose')}
          </label>
          <p id={`${fileId}-h`} className="text-xs text-muted">{t('add.fileHint')} {t('add.location')}</p>
        </div>
        <PhotoFields value={details} onChange={setDetails} />
        <Errors errors={errors} />
        <p role="status" className="text-sm text-muted empty:hidden">{busy ? t('add.sending', { percent: Math.round(progress * 100) }) : ''}</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{busy ? t('add.adding') : t('add.submit')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
