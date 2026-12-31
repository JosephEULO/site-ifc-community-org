/**
 * Real photos in the Headshots and Gallery sections (Tony, Dec 31, 2026: "you can build the headshot upload"; switch
 * headshot_uploads, PROFILE-PHOTOS-001, off until the Super Admin turns it on). A member uploads their own JPG, PNG or
 * WebP (up to 10 MB); it goes to the private portfolio bucket as {memberId}/{fileId}.webp and shows through a signed
 * link, like post pictures. The entry keeps the path. While the switch is off the placeholder frame stays, as before.
 */
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { isModuleOn, uploadAdapterFor } from '@/core/api';
import { useT } from '@/core/i18n';
import { MAX_IMAGE_BYTES } from '@/core/media';
import { Button, Still } from '@/design-system';
import { IMAGE_LIMITS, optimizeImage } from '@/features/media/imageOptimizer';
import { UploadError } from '@/features/media/uploadAdapter';
import { useSignedUrl } from '@/features/media/useSignedUrl';

export const PHOTO_BUCKET = 'portfolio';
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const MB = MAX_IMAGE_BYTES / (1024 * 1024);

/** Whether members can upload photos to their portfolio (Admin › Modules: Photo uploads on profiles). */
export const photoUploadsOn = () => isModuleOn('headshot_uploads');

/** A stored photo (the live site's path) or this browser's preview (the demo's blob: address). */
export const isPhotoValue = (v: string | undefined): v is string => Boolean(v && (v.startsWith('blob:') || /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.webp$/.test(v)));

/** One portfolio photo through a signed link, with a quiet tile while the link loads. */
export function PortfolioPhoto({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { url, failed } = useSignedUrl(PHOTO_BUCKET, path);
  if (!url) return <span role="img" aria-label={alt} className={clsx('block bg-surface-2', !failed && 'animate-pulse', className)} />;
  return <img src={url} alt={alt} loading="lazy" className={clsx('object-cover', className)} />;
}

/**
 * The upload control in Edit profile: the photo (or the empty frame), then Upload, Replace and Remove. Only the member
 * uploads their own photos; staff editing a profile see them and can remove one, nothing more.
 */
export function PhotoField({ value, onChange, label, itemLabel, canUpload }: {
  value: string; onChange: (v: string) => void; label: string; itemLabel: string; canUpload: boolean;
}) {
  const { t } = useT('profiles');
  const inputId = useId();
  const hintId = useId();
  const [state, setState] = useState<{ status: 'idle' | 'uploading' | 'error'; preview?: string; error?: string }>({ status: 'idle' });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const has = isPhotoValue(value);
  const alt = t('PhotoField.alt', { item: itemLabel });

  async function upload(file: File) {
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return setState({ status: 'error', error: t('PhotoField.wrongType', { name: file.name }) });
    if (file.size > MAX_IMAGE_BYTES) return setState({ status: 'error', error: t('PhotoField.tooBig', { name: file.name, mb: MB }) });
    const preview = URL.createObjectURL(file);
    setState({ status: 'uploading', preview });
    try {
      const optimized = await optimizeImage(file, IMAGE_LIMITS.post);
      const uploaded = await uploadAdapterFor({ purpose: 'portfolio' }).upload(optimized.file, {});
      if (!alive.current) return;
      // The live site keeps the stored path; the demo keeps the photo in this browser, by its local address.
      onChange(uploaded.path ?? uploaded.url);
      setState({ status: 'idle' });
    } catch (err: unknown) {
      if (alive.current) setState({ status: 'error', error: err instanceof UploadError ? err.message : t('PhotoField.failed') });
    } finally {
      URL.revokeObjectURL(preview);
    }
  }

  return (
    <div className="sm:col-span-2">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}<span className="sr-only"> {t('FieldInput.srFor', { item: itemLabel })}</span></p>
      <div className="flex flex-wrap items-start gap-3 border border-line p-3">
        {state.status === 'uploading' && state.preview
          ? <img src={state.preview} alt={alt} className="aspect-[4/5] w-24 shrink-0 object-cover opacity-60" />
          : has ? <PortfolioPhoto path={value} alt={alt} className="aspect-[4/5] w-24 shrink-0" />
            : <Still still={{ from: '#3a3226', to: '#0b0b0d', alt: '' }} decorative className="aspect-[4/5] w-24 shrink-0" />}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {canUpload
            ? <p id={hintId} className="text-xs text-muted">{t('PhotoField.hint', { mb: MB })}</p>
            : <p id={hintId} className="text-xs text-muted">{t('PhotoField.ownOnly')}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {canUpload && state.status !== 'uploading' && (
              <label htmlFor={inputId} className="inline-flex min-h-11 cursor-pointer items-center border border-line px-3 py-2 text-sm font-medium hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
                {has ? t('PhotoField.replace') : t('PhotoField.upload')}<span className="sr-only"> {t('FieldInput.srFor', { item: itemLabel })}</span>
                <input id={inputId} type="file" accept={PHOTO_TYPES.join(',')} aria-describedby={hintId} className="sr-only"
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
              </label>
            )}
            {has && state.status !== 'uploading' && (
              <Button type="button" variant="ghost" className="min-h-11 px-3" onClick={() => { onChange(''); setState({ status: 'idle' }); }}>
                {t('PhotoField.remove')}<span className="sr-only"> {t('FieldInput.srFor', { item: itemLabel })}</span>
              </Button>
            )}
          </div>
          {state.status === 'uploading' && <p role="status" className="text-xs text-muted">{t('PhotoField.uploading')}</p>}
          {state.status === 'error' && <p role="alert" className="break-words text-xs text-danger">{state.error}</p>}
        </div>
      </div>
    </div>
  );
}
