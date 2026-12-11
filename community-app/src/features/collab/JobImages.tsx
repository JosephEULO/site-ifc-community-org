/**
 * Images on jobs (Joey, 2026-11-28: "Allow Jobs to have images attached", then "have it on"): up to five images on a
 * job post, behind the job_images switch (it starts on). The poster adds, reorders and removes them in the job form;
 * the first shows on the job card and the job's page shows them all. They upload like post images (the 'post-images'
 * bucket, stored as {memberId}/{fileId}.webp) and show through signed links. Switch off: no controls, no images.
 * Used in every layout.
 */
import clsx from 'clsx';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { isModuleOn, uploadAdapterFor } from '@/core/api';
import { JOB_IMAGE_LIMITS, type Job } from '@/core/collab';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { IMAGE_LIMITS, optimizeImage } from '@/features/media/imageOptimizer';
import { UploadError } from '@/features/media/uploadAdapter';
import { useSignedUrl } from '@/features/media/useSignedUrl';

const BUCKET = 'post-images';
const MB = JOB_IMAGE_LIMITS.maxBytes / (1024 * 1024);

/** Whether job images are on (Admin, Modules: Images on jobs). */
export const jobImagesOn = () => isModuleOn('job_images');

/** The images a job shows: none while the switch is off. */
export const jobImages = (job: Pick<Job, 'images'>): string[] => (jobImagesOn() ? job.images ?? [] : []);

function useAlt() {
  const { t } = useT('collab');
  return (n: number, total: number, title: string) => t('JobImages.alt', { n, total, title: title.trim() || t('JobImages.thisJob') });
}

/** One stored job image through a signed link, with a quiet tile while the link loads. */
export function JobImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { url } = useSignedUrl(BUCKET, path);
  if (!url) return <span role="img" aria-label={alt} className={clsx('block animate-pulse bg-surface-2', className)} />;
  return <img src={url} alt={alt} loading="lazy" className={clsx('object-cover', className)} />;
}

/** The job's first image, for its card. Nothing when it has none or the switch is off, so the card looks as before. */
export function JobCoverImage({ job, className }: { job: Pick<Job, 'images' | 'title'>; className?: string }) {
  const alt = useAlt();
  const images = jobImages(job);
  if (!images.length) return null;
  return <JobImage path={images[0]!} alt={alt(1, images.length, job.title)} className={className} />;
}

/** Every image on the job, for its page: the first one large, the rest beside it. Each opens full size. */
export function JobGallery({ job, className }: { job: Pick<Job, 'images' | 'title'>; className?: string }) {
  const { t } = useT('collab');
  const alt = useAlt();
  const headingId = useId();
  const images = jobImages(job);
  if (!images.length) return null;
  return (
    <section aria-labelledby={headingId} className={clsx('flex flex-col gap-2', className)}>
      <h2 id={headingId} className="sr-only">{t('JobImages.gallery')}</h2>
      <ul className={clsx('grid gap-2', images.length > 1 && 'grid-cols-2 sm:grid-cols-4')}>
        {images.map((path, i) => (
          <li key={path} className={clsx(i === 0 && images.length > 1 && 'col-span-2 row-span-2')}>
            <GalleryImage path={path} alt={alt(i + 1, images.length, job.title)} label={t('JobImages.open', { n: i + 1 })} large={i === 0} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function GalleryImage({ path, alt, label, large }: { path: string; alt: string; label: string; large: boolean }) {
  const { url } = useSignedUrl(BUCKET, path);
  const image = <JobImage path={path} alt={alt} className={clsx('w-full rounded-lg', large ? 'aspect-[4/3]' : 'aspect-square')} />;
  if (!url) return image;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten" title={label}>
      {image}
    </a>
  );
}

// The job form's images ---------------------------------------------------------------------------------------

interface Item { key: string; path?: string; preview?: string; status: 'uploading' | 'done' | 'error'; error?: string }
let seq = 0;

/**
 * The images part of the job form: add (PNG, JPG or WebP, up to 5 MB each, up to five in all), move left or right,
 * remove. Calls onChange with the stored paths, in order, and whether an upload is still going or failed.
 */
export function JobImagesField({ initial, title, onChange }: { initial: string[]; title: string; onChange: (paths: string[], busy: boolean) => void }) {
  const { t } = useT('collab');
  const alt = useAlt();
  const inputId = useId();
  const hintId = useId();
  const [items, setItems] = useState<Item[]>(() => initial.map((path) => ({ key: `img-${++seq}`, path, status: 'done' })));
  const [problems, setProblems] = useState<string[]>([]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const notify = useRef(onChange);
  notify.current = onChange;
  useEffect(() => {
    notify.current(items.filter((i) => i.status === 'done' && i.path).map((i) => i.path!), items.some((i) => i.status !== 'done'));
  }, [items]);

  const patch = (key: string, changes: Partial<Item>) => { if (alive.current) setItems((list) => list.map((i) => (i.key === key ? { ...i, ...changes } : i))); };

  const upload = useCallback(async (key: string, file: File) => {
    try {
      const optimized = await optimizeImage(file, IMAGE_LIMITS.post);
      const uploaded = await uploadAdapterFor({ purpose: 'post' }).upload(optimized.file, {});
      // The live site stores the path; the demo keeps the image in this browser and shows it from its local address.
      patch(key, { status: 'done', path: uploaded.path ?? uploaded.url, preview: undefined });
    } catch (err: unknown) {
      patch(key, { status: 'error', error: err instanceof UploadError ? err.message : t('JobImages.failed') });
    }
  }, [t]);

  const add = (files: File[]) => {
    const errors: string[] = [];
    const room = JOB_IMAGE_LIMITS.max - items.length;
    const accepted: { item: Item; file: File }[] = [];
    for (const file of files) {
      if (!(JOB_IMAGE_LIMITS.types as readonly string[]).includes(file.type)) { errors.push(t('JobImages.wrongType', { name: file.name })); continue; }
      if (file.size > JOB_IMAGE_LIMITS.maxBytes) { errors.push(t('JobImages.tooBig', { name: file.name, mb: MB })); continue; }
      if (accepted.length >= room) { errors.push(t('JobImages.tooMany', { max: JOB_IMAGE_LIMITS.max })); break; }
      accepted.push({ item: { key: `img-${++seq}`, preview: URL.createObjectURL(file), status: 'uploading' }, file });
    }
    setProblems(errors);
    if (!accepted.length) return;
    setItems((list) => [...list, ...accepted.map((a) => a.item)]);
    accepted.forEach((a) => void upload(a.item.key, a.file));
  };

  const move = (index: number, by: -1 | 1) => setItems((list) => {
    const next = [...list];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved!);
    return next;
  });
  const remove = (key: string) => setItems((list) => list.filter((i) => i.key !== key));
  const full = items.length >= JOB_IMAGE_LIMITS.max;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{t('JobImages.label')}</legend>
      <p id={hintId} className="text-xs text-muted">{t('JobImages.hint', { max: JOB_IMAGE_LIMITS.max, mb: MB })}</p>
      {items.length > 0 && (
        <ol className="flex flex-wrap gap-3">
          {items.map((item, i) => {
            const label = alt(i + 1, items.length, title);
            return (
              <li key={item.key} className="flex w-28 flex-col gap-1.5">
                <div className="relative">
                  {item.preview && item.status !== 'done'
                    ? <img src={item.preview} alt={label} className={clsx('aspect-square w-28 rounded-lg object-cover', item.status === 'uploading' && 'opacity-60')} />
                    : item.path ? <JobImage path={item.path} alt={label} className="aspect-square w-28 rounded-lg" /> : null}
                  {i === 0 && item.status === 'done' && <span className="absolute start-1 top-1 rounded bg-ink/85 px-1.5 py-0.5 text-[11px] font-medium text-tungsten">{t('JobImages.cover')}</span>}
                </div>
                {item.status === 'uploading' && <p role="status" className="text-xs text-muted">{t('JobImages.uploading')}</p>}
                {item.status === 'error' && <p role="alert" className="break-words text-xs text-danger">{item.error ?? t('JobImages.failed')}</p>}
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('JobImages.moveLeft', { n: i + 1 })} title={t('JobImages.moveLeft', { n: i + 1 })}
                    className="grid size-8 place-items-center rounded-md border border-line hover:border-tungsten disabled:opacity-40 disabled:hover:border-line">
                    <Icon name="chevron" className="size-4 rotate-90 rtl:-rotate-90" />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t('JobImages.moveRight', { n: i + 1 })} title={t('JobImages.moveRight', { n: i + 1 })}
                    className="grid size-8 place-items-center rounded-md border border-line hover:border-tungsten disabled:opacity-40 disabled:hover:border-line">
                    <Icon name="chevron" className="size-4 -rotate-90 rtl:rotate-90" />
                  </button>
                  <button type="button" onClick={() => remove(item.key)} aria-label={t('JobImages.remove', { n: i + 1 })} title={t('JobImages.remove', { n: i + 1 })}
                    className="ms-auto grid size-8 place-items-center rounded-md border border-line text-lg leading-none hover:border-danger hover:text-danger">
                    <span aria-hidden>×</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {!full && (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
            <Icon name="image" className="size-4" />{t('JobImages.add')}
            <input id={inputId} type="file" multiple accept={JOB_IMAGE_LIMITS.types.join(',')} aria-describedby={hintId} className="sr-only"
              onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          </label>
          <span className="text-xs text-muted">{t('JobImages.count', { n: items.length, max: JOB_IMAGE_LIMITS.max })}</span>
        </div>
      )}
      {problems.length > 0 && <ul role="alert" className="text-sm text-danger">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </fieldset>
  );
}
