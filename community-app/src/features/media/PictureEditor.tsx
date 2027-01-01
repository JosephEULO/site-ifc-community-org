/**
 * Change a banner or a profile picture (members, Spaces, events). Pick an image; it is optimised
 * for the web, uploaded (mock), then positioned in a preview of its real frame with sliders for
 * horizontal and vertical position and zoom (keyboard friendly, unlike drag-only croppers).
 * Removing the picture brings back the generated frame.
 */
import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { BACKEND, uploadAdapterFor, type PictureChoice, type ImageSlot } from '@/core/api';
import type { PictureKind } from '@/core/media';
import type { MockStill } from '@/core/types';
import { Button, Icon, MockBadge, pictureStyle, ShadeOverlay } from '@/design-system';
import { IMAGE_LIMITS, optimizeImage } from './imageOptimizer';
import { createMockUploadAdapter, formatBytes, isAudioFile, isVideoFile, kindOf, MAX_IMAGE_BYTES } from './uploadAdapter';
import { fmtNumber, useT } from '@/core/i18n';

/** Used only when a screen doesn't say whose picture it is: it stays in this browser. */
const localOnly = createMockUploadAdapter({ tickMs: 40, steps: 8 });

/** Whose banner or picture this is, so the upload goes where the database lets this person change it. */
export interface PictureOwner { kind: PictureKind; id: string }

export interface PictureEditorProps {
  slot: ImageSlot;
  /** Whose picture, for labels: "your", "Crew Call's"… */
  ownerLabel: string;
  current: MockStill;
  /** For the preview when there's no picture yet. */
  initials?: string;
  /** Members' pictures are round; Spaces' and events' are square (Joey, 2026-11-12). */
  shape?: 'round' | 'square';
  onSave: (picture: PictureChoice | null) => Promise<{ ok: boolean; errors?: string[] }>;
  /**
   * Space banners (Joey, 2026-11-12): show a gradient slider with a live preview. The current
   * strength comes from `shadeValue`; `onSaveShade` saves it when no new picture is chosen.
   */
  shadeValue?: number;
  onSaveShade?: (shade: number) => Promise<{ ok: boolean; errors?: string[] }>;
  /** A different dialog title, e.g. "Slide picture". */
  heading?: string;
  /** Whose picture it is. Without it the upload stays in this browser (mock). */
  owner?: PictureOwner;
  /** Visual style of the trigger. */
  trigger?: 'overlay' | 'button';
  /** The trigger's words, when "Change picture" or "Change banner" doesn't fit (guided setup). */
  label?: string;
  /** A banner preview's shape as a Tailwind class, when the page shows it in another shape than 4 to 1 (chapters). */
  frame?: string;
  /** A line under the preview about the best size, for pages with artwork made to measure (chapters). */
  advice?: string;
  className?: string;
}

export function PictureEditButton(props: PictureEditorProps) {
  const { t } = useT('media');
  const [open, setOpen] = useState(false);
  const label = props.label ?? (props.slot === 'banner' ? t('PictureEditor.changeBanner') : t('PictureEditor.changePicture'));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={clsx(
          'label-caps inline-flex items-center gap-1.5 px-3 py-2 transition',
          props.trigger === 'overlay' ? 'bg-black/60 text-white backdrop-blur-sm hover:bg-black/75' : 'border border-line bg-surface text-text hover:border-tungsten',
          props.className,
        )}
      >
        <Icon name="image" className="size-4" />{label}<span className="sr-only"> {t('PictureEditor.forOwner', { owner: props.ownerLabel })}</span>
      </button>
      {open && <PictureEditorDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export function PictureEditorDialog({ slot, ownerLabel, current, initials, shape = 'round', onSave, onClose, shadeValue, onSaveShade, heading, owner, frame = 'aspect-[4/1]', advice }: PictureEditorProps & { onClose: () => void }) {
  const { t } = useT('media');
  const withShade = shadeValue !== undefined;
  const [shade, setShade] = useState(shadeValue ?? 0);
  const [src, setSrc] = useState<string | null>(current.src ?? null);
  const [focusX, setFocusX] = useState(current.focusX ?? 50);
  const [focusY, setFocusY] = useState(current.focusY ?? 50);
  const [zoom, setZoom] = useState(current.zoom ?? 1);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const ids = { x: useId(), y: useId(), zoom: useId(), shade: useId() };
  const isBanner = slot === 'banner';
  // Keys come in banner/picture pairs (e.g. PictureEditor.banner.change / PictureEditor.picture.change).
  const w = (key: string) => t(`PictureEditor.${isBanner ? 'banner' : 'picture'}.${key}`);

  useEffect(() => () => abort.current?.abort(), []);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (isAudioFile(file) || isVideoFile(file) || kindOf(file) !== 'image') return setError(t('PictureEditor.notImage'));
    if (file.size > MAX_IMAGE_BYTES) return setError(t('PictureEditor.tooLarge'));
    const optimized = await optimizeImage(file, isBanner ? IMAGE_LIMITS.banner : IMAGE_LIMITS.avatar);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const adapter = owner ? uploadAdapterFor({ purpose: 'picture', kind: owner.kind, ownerId: owner.id, slot }) : localOnly;
      const uploaded = await adapter.upload(optimized.file, { signal: controller.signal, onProgress: (p) => setProgress(p.total ? p.loaded / p.total : 1) });
      setSrc(uploaded.url);
      setFocusX(50); setFocusY(50); setZoom(1);
      setNote(optimized.optimized
        ? t('AttachmentRow.optimised', { before: formatBytes(optimized.before), after: formatBytes(optimized.after), size: optimized.width ? `, ${optimized.width} × ${optimized.height}` : '' })
        : null);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t('PictureEditor.uploadFailed'));
    } finally {
      setProgress(null);
    }
  }

  async function save(picture: PictureChoice | null) {
    setSaving(true);
    const result = await onSave(picture);
    setSaving(false);
    if (!result.ok) return setError(result.errors?.[0] ?? t('PictureEditor.saveFailed'));
    onClose();
  }

  const preview: MockStill = { ...current, src: src ?? undefined, focusX, focusY, zoom };
  const slider = (id: string, label: string, value: number, set: (v: number) => void, min: number, max: number, step: number, text: string, enabled = Boolean(src)) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted"><span>{label}</span><span className="normal-case tracking-normal" aria-hidden>{text}</span></label>
      <input id={id} type="range" dir={id === ids.x ? 'ltr' : undefined /* the picture's own left and right */} min={min} max={max} step={step} value={value} aria-valuetext={text} disabled={!enabled} onChange={(e) => set(Number(e.target.value))} className="accent-[var(--color-tungsten)]" />
    </div>
  );
  const shadeChanged = withShade && shade !== shadeValue;
  const canSave = Boolean(src) || shadeChanged;
  async function saveShadeOnly() {
    if (!onSaveShade) return;
    setSaving(true);
    const result = await onSaveShade(shade);
    setSaving(false);
    if (!result.ok) return setError(result.errors?.[0] ?? t('PictureEditor.saveFailed'));
    onClose();
  }

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,620px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border">
          <Dialog.Title className="font-display text-3xl">{heading ?? w('change')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">
            {isBanner ? t('PictureEditor.bannerDescription', { owner: ownerLabel }) : t(shape === 'square' ? 'PictureEditor.squareDescription' : 'PictureEditor.roundDescription', { owner: ownerLabel })} {t('PictureEditor.optimisedNote')}
          </Dialog.Description>

          <div className="mt-5 flex justify-center">
            <div aria-hidden data-theme="dark" className={clsx('relative overflow-hidden border border-line', isBanner ? clsx(frame, 'w-full') : clsx('size-40', shape === 'round' ? 'rounded-[22%]' : 'rounded-[var(--radius-card)]'))}
              style={{ background: `linear-gradient(${current.angle ?? 135}deg, ${current.from}, ${current.to})` }}>
              {!src && !isBanner && initials && <span className="absolute inset-0 grid place-items-center font-display text-4xl text-white/90">{initials}</span>}
              {src && <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" style={pictureStyle(preview)} />}
              {withShade && shade > 0 && <ShadeOverlay shade={shade} />}
            </div>
          </div>
          <p className="mt-2 text-center text-xs text-muted">{src ? t('PictureEditor.previewNote') : w('none')}</p>
          {advice && <p className="mt-1 text-center text-xs text-muted">{advice}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()} disabled={progress !== null}>{src ? t('PictureEditor.chooseAnother') : t('PictureEditor.choose')}</Button>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="sr-only" tabIndex={-1} aria-label={w('chooseLabel')} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
            {(BACKEND === 'mock' || !owner) && <MockBadge>{t('PictureEditor.mockUpload')}</MockBadge>}
          </div>
          {progress !== null && (
            <div role="progressbar" aria-label={w('uploading')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="mt-3 h-1 w-full bg-line">
              <div className="h-full bg-tungsten" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          {note && <p className="mt-2 text-xs text-muted">{note}</p>}

          <fieldset className="mt-5 grid gap-4 sm:grid-cols-3" disabled={!src}>
            <legend className="sr-only">{t('PictureEditor.position')}</legend>
            {slider(ids.x, t('PictureEditor.leftRight'), focusX, setFocusX, 0, 100, 1, fmtNumber(focusX / 100, { style: 'percent' }))}
            {slider(ids.y, t('PictureEditor.topBottom'), focusY, setFocusY, 0, 100, 1, fmtNumber(focusY / 100, { style: 'percent' }))}
            {slider(ids.zoom, t('PictureEditor.zoom'), zoom, setZoom, 1, 3, 0.05, fmtNumber(zoom, { style: 'percent', maximumFractionDigits: 0 }))}
          </fieldset>
          {withShade && (
            <div className="mt-4">
              {slider(ids.shade, t('PictureEditor.gradient'), shade, setShade, 0, 80, 5, shade === 0 ? t('common:off') : fmtNumber(shade / 100, { style: 'percent' }), true)}
              <p className="mt-1 text-xs text-muted">{t('PictureEditor.gradientHint')}</p>
            </div>
          )}

          {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            {current.src && <Button type="button" variant="ghost" onClick={() => void save(null)} disabled={saving}>{w('remove')}</Button>}
            <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
            <Button type="button" disabled={!canSave || saving || progress !== null} onClick={() => (src ? void save({ src, focusX, focusY, zoom, ...(withShade ? { shade } : {}) }) : void saveShadeOnly())}>{saving ? t('common:saving') : src ? w('save') : t('PictureEditor.saveGradient')}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
