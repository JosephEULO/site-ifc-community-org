/**
 * "Edit slides", next to "Change banner" (Joey, 2026-11-12). Add a picture or video slide, edit,
 * reorder with up and down buttons (keyboard friendly, not drag-only), remove, and choose how the
 * slider moves. Every change saves straight away and goes in the audit log.
 * Super Admins also get the Slider Revolution Anywhere option.
 */
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import {
  addHeroSlide, canEditHero, getHero, moveHeroSlide, removeHeroSlide, setHeroSettings, updateHeroSlide,
  type HeroOwner,
} from '@/core/api';
import type { WriteResult } from '@/core/profile/schema';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import {
  DEFAULT_SLIDE_SHADE, HERO_INTERVAL, HERO_LIMITS, MAX_HERO_SLIDES, MAX_SLIDE_SHADE, heroVideoLink, parseSliderRevolutionEmbed,
  type HeroSlideInput,
} from '@/core/hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill, Viewer } from '@/core/types';
import { Button, Icon, MockBadge, Switch } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { PictureEditorDialog, type PictureOwner } from '@/features/media/PictureEditor';
import { createMockUploadAdapter, formatBytes, isVideoFile, validateFile } from '@/features/media/uploadAdapter';
import { SlidePreview } from './HeroBanner';

const videoAdapter = createMockUploadAdapter({ tickMs: 40, steps: 8 });

/**
 * Where a banner's slides are read and saved. Most banners use the community's own (heroApiFor); the front site's
 * header brings its own (Admin, Front site), so the same editor serves both.
 */
export interface HeroSlidesApi {
  get: () => HeroSlider;
  canEdit: (viewer: Viewer) => boolean;
  add: (viewer: Viewer, input: HeroSlideInput) => Promise<WriteResult<HeroSlider>>;
  update: (viewer: Viewer, slideId: string, input: HeroSlideInput) => Promise<WriteResult<HeroSlider>>;
  remove: (viewer: Viewer, slideId: string) => Promise<WriteResult<HeroSlider>>;
  move: (viewer: Viewer, slideId: string, direction: 'up' | 'down') => Promise<WriteResult<HeroSlider>>;
  setSettings: (viewer: Viewer, settings: HeroSettings) => Promise<WriteResult<HeroSlider>>;
}

export function heroApiFor(owner: HeroOwner): HeroSlidesApi {
  return {
    get: () => getHero(owner),
    canEdit: (viewer) => canEditHero(viewer, owner),
    add: (viewer, input) => addHeroSlide(viewer, owner, input),
    update: (viewer, id, input) => updateHeroSlide(viewer, owner, id, input),
    remove: (viewer, id) => removeHeroSlide(viewer, owner, id),
    move: (viewer, id, direction) => moveHeroSlide(viewer, owner, id, direction),
    setSettings: (viewer, settings) => setHeroSettings(viewer, owner, settings),
  };
}

export interface HeroSlidesButtonProps {
  /** A community banner. Give this or `api`. */
  owner?: HeroOwner;
  /** Somewhere else to keep the slides (the front site's header). */
  api?: HeroSlidesApi;
  /** Where slide pictures upload to. Without it they stay in this browser (as on community banners for now). */
  pictureOwner?: PictureOwner;
  /** False hides "Upload a video file" (the front site: uploaded videos wait for the video service). */
  allowVideoUpload?: boolean;
  /** For labels: "Crew Call’s", "the Home page’s". */
  ownerLabel: string;
  /** The banner picture today (the starting point for the first slide). */
  banner: MockStill;
  bannerShade?: number;
  /** The page shows its own title over the banner, so slide words start hidden. */
  pageHasTitle?: boolean;
  /** Called with every saved change, to refresh the page. */
  onChanged: (result: WriteResult<HeroSlider>) => Promise<unknown>;
  /** "overlay" sits on a banner; "button" sits in an Admin panel. */
  trigger?: 'overlay' | 'button';
  className?: string;
}

/** The "Edit slides" button. Shows only for people who can change this banner. */
export function HeroSlidesButton(props: HeroSlidesButtonProps) {
  const { t } = useT('hero');
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  const api = props.api ?? (props.owner ? heroApiFor(props.owner) : null);
  if (!api || !api.canEdit(viewer)) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('HeroSlidesButton.label', { owner: props.ownerLabel })}
        className={clsx('label-caps inline-flex items-center gap-1.5 px-3 py-2 transition',
          props.trigger === 'button' ? 'border border-line bg-surface text-text hover:border-tungsten' : 'bg-black/60 text-white backdrop-blur-sm hover:bg-black/75', props.className)}>
        <Icon name="film" className="size-4" />{t('HeroSlidesButton.edit')}
      </button>
      {open && <HeroSlidesDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

type View = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; slide: HeroSlide; position: number };

export function HeroSlidesDialog({ owner, api: given, pictureOwner, allowVideoUpload, ownerLabel, banner, bannerShade, pageHasTitle, onChanged, onClose }: HeroSlidesButtonProps & { onClose: () => void }) {
  const [api] = useState<HeroSlidesApi>(() => given ?? heroApiFor(owner!));
  const { t } = useT('hero');
  const { viewer } = useViewer();
  const superAdmin = isSuperAdmin(viewer);
  const [hero, setHero] = useState<HeroSlider>(() => api.get());
  const [view, setView] = useState<View>({ kind: 'list' });
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const slides = hero.slides;

  async function run(action: () => Promise<WriteResult<HeroSlider>>, done: string): Promise<boolean> {
    setBusy(true);
    setErrors([]);
    const result = await action();
    setBusy(false);
    if (!result.ok) { setErrors(result.errors); return false; }
    setHero(result.value);
    setStatus(done);
    await onChanged(result);
    return true;
  }

  const firstFromBanner = () => {
    const { shade: _shade, ...picture } = banner;
    return run(() => api.add(viewer, { kind: 'picture', picture, shade: bannerShade ?? DEFAULT_SLIDE_SHADE }), t('HeroSlidesDialog.addedBanner'));
  };

  return (
    <AdminDialog title={view.kind === 'list' ? t('HeroSlidesDialog.title') : view.kind === 'add' ? t('HeroSlidesDialog.addTitle') : t('HeroSlidesDialog.editTitle', { n: view.position })}
      description={t('HeroSlidesDialog.description', { owner: ownerLabel })}
      onClose={onClose}>
      <p role="status" aria-live="polite" className="sr-only">{status}</p>
      {view.kind === 'list' ? (
        <div className="mt-5 flex flex-col gap-6">
          {hero.settings.mode === 'slider_revolution' && (
            <p className="border border-tungsten/50 bg-tungsten-soft px-3 py-2 text-sm">
              {t('HeroSlidesDialog.srNotice')}
            </p>
          )}
          <section aria-labelledby="slides-heading" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="slides-heading" className="label-caps text-tungsten">{t('HeroSlidesDialog.slidesCount', { n: slides.length, max: MAX_HERO_SLIDES })}</h3>
              <Button type="button" variant="secondary" disabled={busy || slides.length >= MAX_HERO_SLIDES} onClick={() => { setErrors([]); setView({ kind: 'add' }); }}>
                <Icon name="plus" className="size-4" />{t('HeroSlidesDialog.addSlide')}
              </Button>
            </div>
            {slides.length === 0 ? (
              <div className="border border-dashed border-line p-4 text-sm text-muted">
                <p>{t('HeroSlidesDialog.empty')}</p>
                <Button type="button" variant="ghost" className="mt-2 px-3 py-1.5" disabled={busy} onClick={() => void firstFromBanner()}>{t('HeroSlidesDialog.useBanner')}</Button>
              </div>
            ) : (
              <ol className="flex flex-col gap-2">
                {slides.map((slide, i) => (
                  <li key={slide.id} className="flex flex-wrap items-center gap-3 border border-line bg-surface-2 p-2">
                    <SlidePreview slide={slide} banner={banner} showText={false} className="h-12 w-28 shrink-0" />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-medium">{t('HeroSlidesDialog.slideRow', { n: i + 1, kind: slide.kind === 'video' ? (slide.videoFile ? t('HeroSlidesDialog.uploadedVideo') : heroVideoLink(slide.videoUrl ?? '')?.site ? t('HeroSlidesDialog.siteVideo', { site: heroVideoLink(slide.videoUrl ?? '')!.site }) : t('HeroSlidesDialog.videoVideo')) : t('HeroSlidesDialog.picture') })}</span>
                      {slide.headline && <span className="block truncate text-xs text-muted">{slide.headline}</span>}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy || i === 0} aria-label={t('HeroSlidesDialog.moveUp', { n: i + 1 })}
                        onClick={() => void run(() => api.move(viewer, slide.id, 'up'), t('HeroSlidesDialog.movedUp', { n: i + 1, to: i }))}>
                        <Icon name="chevron" className="size-4 rotate-180" />
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy || i === slides.length - 1} aria-label={t('HeroSlidesDialog.moveDown', { n: i + 1 })}
                        onClick={() => void run(() => api.move(viewer, slide.id, 'down'), t('HeroSlidesDialog.movedDown', { n: i + 1, to: i + 2 }))}>
                        <Icon name="chevron" className="size-4" />
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy} aria-label={t('HeroSlidesDialog.editTitle', { n: i + 1 })} onClick={() => { setErrors([]); setView({ kind: 'edit', slide, position: i + 1 }); }}>
                        {t('common:edit')}
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5 text-danger" disabled={busy} aria-label={t('HeroSlidesDialog.removeSlide', { n: i + 1 })}
                        onClick={() => void run(() => api.remove(viewer, slide.id), t('HeroSlidesDialog.removed', { n: i + 1 }))}>
                        {t('common:remove')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <Errors errors={errors} />
          <SettingsForm settings={hero.settings} pageHasTitle={pageHasTitle} busy={busy}
            onSave={(next) => run(() => api.setSettings(viewer, next), t('HeroSlidesDialog.savedSettings'))} />
          {superAdmin && (
            <SliderRevolutionForm settings={hero.settings} busy={busy}
              onSave={(next) => run(() => api.setSettings(viewer, next), next.mode === 'slider_revolution' ? t('HeroSlidesDialog.srNowShows') : t('HeroSlidesDialog.saved'))} />
          )}
          <div className="flex justify-end"><Button type="button" variant="ghost" onClick={onClose}>{t('common:done')}</Button></div>
        </div>
      ) : (
        <SlideForm
          initial={view.kind === 'edit' ? view.slide : undefined}
          banner={banner}
          showText={hero.settings.showText}
          canUploadVideo={superAdmin && allowVideoUpload !== false}
          pictureOwner={pictureOwner}
          busy={busy}
          errors={errors}
          onCancel={() => { setErrors([]); setView({ kind: 'list' }); }}
          onSubmit={async (input) => {
            const ok = view.kind === 'edit'
              ? await run(() => api.update(viewer, view.slide.id, input), t('HeroSlidesDialog.savedSlide', { n: view.position }))
              : await run(() => api.add(viewer, input), t('HeroSlidesDialog.addedSlide'));
            if (ok) setView({ kind: 'list' });
          }}
        />
      )}
    </AdminDialog>
  );
}

function SettingsForm({ settings, pageHasTitle, busy, onSave }: { settings: HeroSettings; pageHasTitle?: boolean; busy: boolean; onSave: (s: HeroSettings) => Promise<boolean> }) {
  const { t } = useT('hero');
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);
  const ids = { interval: useId(), textHint: useId(), zoomHint: useId() };
  const changed = JSON.stringify(draft) !== JSON.stringify(settings);
  return (
    <form className="flex flex-col gap-4 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); void onSave(draft); }}>
      <h3 className="label-caps text-tungsten">{t('SettingsForm.heading')}</h3>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={clsx(labelClass, 'mb-2')}>{t('SettingsForm.transition')}</legend>
        {(['fade', 'slide'] as const).map((tr) => (
          <label key={tr} className="inline-flex items-center gap-2">
            <input type="radio" name="hero-transition" value={tr} checked={draft.transition === tr} onChange={() => setDraft({ ...draft, transition: tr })} className="accent-[var(--color-tungsten)]" />
            {tr === 'fade' ? t('SettingsForm.fade') : t('SettingsForm.slideAcross')}
          </label>
        ))}
      </fieldset>
      <SwitchRow label={t('SettingsForm.autoplay')} checked={draft.autoplay} onChange={(v) => setDraft({ ...draft, autoplay: v })}
        hint={t('SettingsForm.autoplayHint')} />
      <label htmlFor={ids.interval} className={labelClass}>
        {t('SettingsForm.seconds')}
        <input id={ids.interval} type="number" min={HERO_INTERVAL.min} max={HERO_INTERVAL.max} step={1} value={draft.intervalSeconds}
          onChange={(e) => setDraft({ ...draft, intervalSeconds: Number(e.target.value) })} className={clsx(inputClass, 'w-28')} />
      </label>
      <SwitchRow label={t('SettingsForm.zoom')} checked={draft.kenBurns} onChange={(v) => setDraft({ ...draft, kenBurns: v })}
        hint={t('SettingsForm.zoomHint')} />
      <SwitchRow label={t('SettingsForm.showText')} checked={draft.showText} onChange={(v) => setDraft({ ...draft, showText: v })}
        hint={pageHasTitle ? t('SettingsForm.showTextHintTitle') : t('SettingsForm.showTextHint')} />
      <p className="text-xs text-muted">{t('SettingsForm.reducedMotion')}</p>
      <div><Button type="submit" variant="secondary" disabled={busy || !changed}>{t('SettingsForm.save')}</Button></div>
    </form>
  );
}

function SwitchRow({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint: string }) {
  const hintId = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="min-w-0 break-words text-sm"><span className="block">{label}</span><span id={hintId} className="block text-xs text-muted">{hint}</span></span>
      <Switch label={label} checked={checked} onChange={onChange} describedBy={hintId} />
    </div>
  );
}

function SliderRevolutionForm({ settings, busy, onSave }: { settings: HeroSettings; busy: boolean; onSave: (s: HeroSettings) => Promise<boolean> }) {
  const { t } = useT('hero');
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const embedId = useId();
  const key = pasted.trim() ? parseSliderRevolutionEmbed(pasted) : null;
  const on = settings.mode === 'slider_revolution';
  return (
    <section aria-labelledby="sr-heading" className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 id="sr-heading" className="label-caps text-tungsten">{/* i18n-ignore: product name */}Slider Revolution Anywhere <span className="normal-case tracking-normal text-muted">{t('SliderRevolutionForm.superOnly')}</span></h3>
      <p className="text-xs text-muted">{t('SliderRevolutionForm.intro')}</p>
      <p className="text-sm">{on ? t('SliderRevolutionForm.on') : t('SliderRevolutionForm.off')}{settings.sliderRevolutionKey ? ` ${t('SliderRevolutionForm.saved')}` : ''}</p>
      <label htmlFor={embedId} className={labelClass}>
        {t('SliderRevolutionForm.embedLine')}
        <textarea id={embedId} rows={2} value={pasted} onChange={(e) => { setPasted(e.target.value); setProblem(null); }}
          /* i18n-ignore: code sample */ placeholder={'<script src="https://embed.sliderrevolution.com/i/…/embed.js"></script>'} className={clsx(inputClass, 'font-mono text-xs')} />
      </label>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={busy || !pasted.trim()} onClick={async () => {
          if (!key) return setProblem(t('SliderRevolutionForm.notEmbed'));
          if (await onSave({ ...settings, mode: 'slider_revolution', sliderRevolutionKey: key })) setPasted('');
        }}>{t('SliderRevolutionForm.use')}</Button>
        {on && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, mode: 'native' })}>{t('SliderRevolutionForm.switchBack')}</Button>}
        {!on && settings.sliderRevolutionKey && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, mode: 'slider_revolution' })}>{t('SliderRevolutionForm.useSaved')}</Button>}
        {settings.sliderRevolutionKey && !on && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, sliderRevolutionKey: undefined })}>{t('SliderRevolutionForm.forget')}</Button>}
      </div>
    </section>
  );
}

function SlideForm({ initial, banner, showText, canUploadVideo, pictureOwner, busy, errors, onCancel, onSubmit }: {
  initial?: HeroSlide; banner: MockStill; showText: boolean; canUploadVideo: boolean; pictureOwner?: PictureOwner; busy: boolean; errors: string[];
  onCancel: () => void; onSubmit: (input: HeroSlideInput) => Promise<void>;
}) {
  const { t } = useT('hero');
  const [kind, setKind] = useState<HeroSlide['kind']>(initial?.kind ?? 'picture');
  const [picture, setPicture] = useState<MockStill | undefined>(initial?.picture);
  const [videoUrl, setVideoUrl] = useState(initial?.videoUrl ?? '');
  const [videoFile, setVideoFile] = useState(initial?.videoFile ?? '');
  const [fileName, setFileName] = useState<string | null>(null);
  const [headline, setHeadline] = useState(initial?.headline ?? '');
  const [text, setText] = useState(initial?.text ?? '');
  const [buttonLabel, setButtonLabel] = useState(initial?.button?.label ?? '');
  const [buttonHref, setButtonHref] = useState(initial?.button?.href ?? '');
  const [shade, setShade] = useState(initial?.shade ?? DEFAULT_SLIDE_SHADE);
  const [choosing, setChoosing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const ids = { url: useId(), file: useId(), headline: useId(), text: useId(), label: useId(), href: useId(), shade: useId(), hrefHint: useId() };
  const base: MockStill = { from: banner.from, to: banner.to, angle: banner.angle, alt: banner.alt };
  const previewSlide: HeroSlide = {
    id: 'preview', kind, picture, shade,
    ...(kind === 'video' && videoUrl.trim() && heroVideoLink(videoUrl) ? { videoUrl: heroVideoLink(videoUrl)!.href } : {}),
    ...(headline.trim() ? { headline: headline.trim() } : {}),
    ...(text.trim() ? { text: text.trim() } : {}),
    ...(buttonLabel.trim() && buttonHref.trim() ? { button: { label: buttonLabel.trim(), href: buttonHref.trim() } } : {}),
  };

  async function pickVideo(file: File | undefined) {
    setLocalError(null);
    if (!file) return;
    const problem = validateFile(file, { allowVideo: true }) ?? (isVideoFile(file) ? null : t('SlideForm.chooseVideo', { name: file.name }));
    if (problem) return setLocalError(problem);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const uploaded = await videoAdapter.upload(file, { signal: controller.signal, onProgress: (p) => setProgress(p.total ? p.loaded / p.total : 1) });
      setVideoFile(uploaded.url);
      setFileName(`${uploaded.name} (${formatBytes(uploaded.size)})`);
      setVideoUrl('');
    } catch (e) {
      if (!controller.signal.aborted) setLocalError(e instanceof Error ? e.message : t('SlideForm.uploadFailed'));
    } finally {
      setProgress(null);
    }
  }

  return (
    <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => {
      e.preventDefault();
      void onSubmit({
        kind, picture: picture ?? null, shade,
        videoUrl: kind === 'video' && !videoFile ? videoUrl : undefined,
        videoFile: kind === 'video' && videoFile ? videoFile : undefined,
        headline, text, buttonLabel, buttonHref,
      });
    }}>
      <SlidePreview slide={previewSlide} banner={banner} showText className="letterbox w-full border border-line" />
      <p className="-mt-2 text-center text-xs text-muted">{showText ? t('SlideForm.preview') : t('SlideForm.previewHidden')}</p>

      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={clsx(labelClass, 'mb-2')}>{t('SlideForm.kind')}</legend>
        {(['picture', 'video'] as const).map((k) => (
          <label key={k} className="inline-flex items-center gap-2">
            <input type="radio" name="slide-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="accent-[var(--color-tungsten)]" />
            {k === 'picture' ? t('SlideForm.aPicture') : t('SlideForm.aVideo')}
          </label>
        ))}
      </fieldset>

      {kind === 'video' && (
        <div className="flex flex-col gap-3">
          <label htmlFor={ids.url} className={labelClass}>
            {t('SlideForm.videoLink')}
            <input id={ids.url} type="url" inputMode="url" value={videoUrl} disabled={Boolean(videoFile)} onChange={(e) => setVideoUrl(e.target.value)}
              /* i18n-ignore: example address */ placeholder="https://www.youtube.com/watch?v=…" className={inputClass} />
          </label>
          {canUploadVideo ? (
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.file} className={labelClass}>
                {t('SlideForm.uploadVideo')}
                <input id={ids.file} type="file" accept="video/mp4,video/quicktime,video/webm" disabled={progress !== null}
                  onChange={(e) => { void pickVideo(e.target.files?.[0]); e.target.value = ''; }} className={inputClass} />
              </label>
              {progress !== null && (
                <div role="progressbar" aria-label={t('SlideForm.uploading')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-1 w-full bg-line">
                  <div className="h-full bg-tungsten" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
              {videoFile && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{t('SlideForm.videoFile', { name: fileName ?? t('SlideForm.uploaded') })}</span>
                  <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => { setVideoFile(''); setFileName(null); }}>{t('SlideForm.removeFile')}</Button>
                  <MockBadge>{t('SlideForm.streamBadge')}</MockBadge>
                </p>
              )}
            </div>
          ) : (
            videoFile
              ? <p className="text-xs text-muted">{t('SlideForm.adminVideo')}</p>
              : <p className="text-xs text-muted">{t('SlideForm.membersLink')}</p>
          )}
          <p className="text-xs text-muted">{t('SlideForm.mutedNote')}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={() => setChoosing(true)}>
          {picture?.src ? t('SlideForm.changePicture') : t('SlideForm.choosePicture')}
        </Button>
        <span className="text-xs text-muted">{kind === 'video' ? t('SlideForm.stillHint') : t('SlideForm.pictureHint')}</span>
        {picture && <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => setPicture(undefined)}>{t('SlideForm.removePicture')}</Button>}
      </div>
      {choosing && (
        <PictureEditorDialog slot="banner" heading={t('SlideForm.pictureHeading')} ownerLabel={t('SlideForm.pictureOwner')} current={picture ?? base} owner={pictureOwner}
          onClose={() => setChoosing(false)}
          onSave={async (choice) => {
            setPicture(choice ? { ...base, src: choice.src, focusX: Math.round(choice.focusX), focusY: Math.round(choice.focusY), zoom: Math.round(choice.zoom * 100) / 100 } : undefined);
            return { ok: true };
          }} />
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.shade} className="flex flex-wrap justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          <span>{t('SlideForm.gradient')}</span><span className="normal-case tracking-normal" aria-hidden>{shade === 0 ? t('common:off') : `${shade}%`}</span>
        </label>
        <input id={ids.shade} type="range" min={0} max={MAX_SLIDE_SHADE} step={5} value={shade} aria-valuetext={shade === 0 ? t('common:off') : `${shade}%`}
          onChange={(e) => setShade(Number(e.target.value))} className="accent-[var(--color-tungsten)]" />
      </div>

      <label htmlFor={ids.headline} className={labelClass}>
        {t('SlideForm.headline')}
        <input id={ids.headline} value={headline} maxLength={HERO_LIMITS.headline} onChange={(e) => setHeadline(e.target.value)} className={inputClass} />
      </label>
      <label htmlFor={ids.text} className={labelClass}>
        {t('SlideForm.text')}
        <textarea id={ids.text} rows={2} value={text} maxLength={HERO_LIMITS.text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={ids.label} className={labelClass}>
          {t('SlideForm.buttonLabel')}
          <input id={ids.label} value={buttonLabel} maxLength={HERO_LIMITS.buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} className={inputClass} />
        </label>
        <label htmlFor={ids.href} className={labelClass}>
          {t('SlideForm.buttonLink')}
          <input id={ids.href} value={buttonHref} maxLength={HERO_LIMITS.buttonHref} aria-describedby={ids.hrefHint} onChange={(e) => setButtonHref(e.target.value)}
            placeholder={t('SlideForm.buttonLinkPlaceholder')} className={inputClass} />
        </label>
      </div>
      <p id={ids.hrefHint} className="-mt-2 text-xs text-muted">{t('SlideForm.buttonLinkHint')}</p>

      {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
      <Errors errors={errors} />
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onCancel}>{t('SlideForm.back')}</Button>
        <Button type="submit" disabled={busy || progress !== null}>{busy ? t('common:saving') : initial ? t('SlideForm.save') : t('HeroSlidesDialog.addSlide')}</Button>
      </div>
    </form>
  );
}
