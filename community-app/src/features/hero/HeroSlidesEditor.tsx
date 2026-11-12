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
import {
  DEFAULT_SLIDE_SHADE, HERO_INTERVAL, HERO_LIMITS, MAX_HERO_SLIDES, MAX_SLIDE_SHADE, heroVideoLink, parseSliderRevolutionEmbed,
  type HeroSlideInput,
} from '@/core/hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '@/core/types';
import { Button, Icon, MockBadge, Switch } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { PictureEditorDialog } from '@/features/media/PictureEditor';
import { createMockUploadAdapter, formatBytes, isVideoFile, validateFile } from '@/features/media/uploadAdapter';
import { SlidePreview } from './HeroBanner';

const videoAdapter = createMockUploadAdapter({ tickMs: 40, steps: 8 });

export interface HeroSlidesButtonProps {
  owner: HeroOwner;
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
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  if (!canEditHero(viewer, props.owner)) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Edit slides for ${props.ownerLabel} banner`}
        className={clsx('label-caps inline-flex items-center gap-1.5 px-3 py-2 transition',
          props.trigger === 'button' ? 'border border-line bg-surface text-text hover:border-tungsten' : 'bg-black/60 text-white backdrop-blur-sm hover:bg-black/75', props.className)}>
        <Icon name="film" className="size-4" />Edit slides
      </button>
      {open && <HeroSlidesDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

type View = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; slide: HeroSlide; position: number };

export function HeroSlidesDialog({ owner, ownerLabel, banner, bannerShade, pageHasTitle, onChanged, onClose }: HeroSlidesButtonProps & { onClose: () => void }) {
  const { viewer } = useViewer();
  const superAdmin = isSuperAdmin(viewer);
  const [hero, setHero] = useState<HeroSlider>(() => getHero(owner));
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
    return run(() => addHeroSlide(viewer, owner, { kind: 'picture', picture, shade: bannerShade ?? DEFAULT_SLIDE_SHADE }), 'Added the banner picture as slide 1.');
  };

  return (
    <AdminDialog title={view.kind === 'list' ? 'Banner slides' : view.kind === 'add' ? 'Add a slide' : `Edit slide ${view.position}`}
      description={`Slides take the place of ${ownerLabel} banner picture and play one after another. With no slides, the banner picture shows on its own, as it does now.`}
      onClose={onClose}>
      <p role="status" aria-live="polite" className="sr-only">{status}</p>
      {view.kind === 'list' ? (
        <div className="mt-5 flex flex-col gap-6">
          {hero.settings.mode === 'slider_revolution' && (
            <p className="border border-tungsten/50 bg-tungsten-soft px-3 py-2 text-sm">
              This banner shows a Slider Revolution module. The slides below show only if it can’t load.
            </p>
          )}
          <section aria-labelledby="slides-heading" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="slides-heading" className="label-caps text-tungsten">Slides ({slides.length} of {MAX_HERO_SLIDES})</h3>
              <Button type="button" variant="secondary" disabled={busy || slides.length >= MAX_HERO_SLIDES} onClick={() => { setErrors([]); setView({ kind: 'add' }); }}>
                <Icon name="plus" className="size-4" />Add slide
              </Button>
            </div>
            {slides.length === 0 ? (
              <div className="border border-dashed border-line p-4 text-sm text-muted">
                <p>No slides yet: the banner picture shows on its own.</p>
                <Button type="button" variant="ghost" className="mt-2 px-3 py-1.5" disabled={busy} onClick={() => void firstFromBanner()}>Use the banner picture as the first slide</Button>
              </div>
            ) : (
              <ol className="flex flex-col gap-2">
                {slides.map((slide, i) => (
                  <li key={slide.id} className="flex flex-wrap items-center gap-3 border border-line bg-surface-2 p-2">
                    <SlidePreview slide={slide} banner={banner} showText={false} className="h-12 w-28 shrink-0" />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-medium">Slide {i + 1}: {slide.kind === 'video' ? (slide.videoFile ? 'Uploaded video' : `${heroVideoLink(slide.videoUrl ?? '')?.site ?? 'Video'} video`) : 'Picture'}</span>
                      {slide.headline && <span className="block truncate text-xs text-muted">{slide.headline}</span>}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy || i === 0} aria-label={`Move slide ${i + 1} up`}
                        onClick={() => void run(() => moveHeroSlide(viewer, owner, slide.id, 'up'), `Moved slide ${i + 1} up. It is now slide ${i}.`)}>
                        <Icon name="chevron" className="size-4 rotate-180" />
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy || i === slides.length - 1} aria-label={`Move slide ${i + 1} down`}
                        onClick={() => void run(() => moveHeroSlide(viewer, owner, slide.id, 'down'), `Moved slide ${i + 1} down. It is now slide ${i + 2}.`)}>
                        <Icon name="chevron" className="size-4" />
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5" disabled={busy} aria-label={`Edit slide ${i + 1}`} onClick={() => { setErrors([]); setView({ kind: 'edit', slide, position: i + 1 }); }}>
                        Edit
                      </Button>
                      <Button type="button" variant="ghost" className="px-2 py-1.5 text-danger" disabled={busy} aria-label={`Remove slide ${i + 1}`}
                        onClick={() => void run(() => removeHeroSlide(viewer, owner, slide.id), `Removed slide ${i + 1}.`)}>
                        Remove
                      </Button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <Errors errors={errors} />
          <SettingsForm settings={hero.settings} pageHasTitle={pageHasTitle} busy={busy}
            onSave={(next) => run(() => setHeroSettings(viewer, owner, next), 'Saved the slide settings.')} />
          {superAdmin && (
            <SliderRevolutionForm settings={hero.settings} busy={busy}
              onSave={(next) => run(() => setHeroSettings(viewer, owner, next), next.mode === 'slider_revolution' ? 'This banner now shows the Slider Revolution module.' : 'Saved.')} />
          )}
          <div className="flex justify-end"><Button type="button" variant="ghost" onClick={onClose}>Done</Button></div>
        </div>
      ) : (
        <SlideForm
          initial={view.kind === 'edit' ? view.slide : undefined}
          banner={banner}
          showText={hero.settings.showText}
          canUploadVideo={superAdmin}
          busy={busy}
          errors={errors}
          onCancel={() => { setErrors([]); setView({ kind: 'list' }); }}
          onSubmit={async (input) => {
            const ok = view.kind === 'edit'
              ? await run(() => updateHeroSlide(viewer, owner, view.slide.id, input), `Saved slide ${view.position}.`)
              : await run(() => addHeroSlide(viewer, owner, input), 'Added a slide.');
            if (ok) setView({ kind: 'list' });
          }}
        />
      )}
    </AdminDialog>
  );
}

function SettingsForm({ settings, pageHasTitle, busy, onSave }: { settings: HeroSettings; pageHasTitle?: boolean; busy: boolean; onSave: (s: HeroSettings) => Promise<boolean> }) {
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);
  const ids = { interval: useId(), textHint: useId(), zoomHint: useId() };
  const changed = JSON.stringify(draft) !== JSON.stringify(settings);
  return (
    <form className="flex flex-col gap-4 border-t border-line pt-5" onSubmit={(e) => { e.preventDefault(); void onSave(draft); }}>
      <h3 className="label-caps text-tungsten">How the slides move</h3>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={clsx(labelClass, 'mb-2')}>Change between slides with</legend>
        {(['fade', 'slide'] as const).map((t) => (
          <label key={t} className="inline-flex items-center gap-2">
            <input type="radio" name="hero-transition" value={t} checked={draft.transition === t} onChange={() => setDraft({ ...draft, transition: t })} className="accent-[var(--color-tungsten)]" />
            {t === 'fade' ? 'A fade' : 'A slide across'}
          </label>
        ))}
      </fieldset>
      <SwitchRow label="Play the slides on their own" checked={draft.autoplay} onChange={(v) => setDraft({ ...draft, autoplay: v })}
        hint="They pause while someone points at or tabs into the banner, and there’s always a pause button." />
      <label htmlFor={ids.interval} className={labelClass}>
        Seconds per slide
        <input id={ids.interval} type="number" min={HERO_INTERVAL.min} max={HERO_INTERVAL.max} step={1} value={draft.intervalSeconds}
          onChange={(e) => setDraft({ ...draft, intervalSeconds: Number(e.target.value) })} className={clsx(inputClass, 'w-28')} />
      </label>
      <SwitchRow label="Slow zoom on pictures" checked={draft.kenBurns} onChange={(v) => setDraft({ ...draft, kenBurns: v })}
        hint="A gentle push-in while each picture shows." />
      <SwitchRow label="Show slide headlines, text and buttons" checked={draft.showText} onChange={(v) => setDraft({ ...draft, showText: v })}
        hint={pageHasTitle ? 'Off by default: this banner already shows the page’s title. When on, slide words sit in the top-left corner so the title stays clear.' : 'Slide words sit in the top-left corner of the banner.'} />
      <p className="text-xs text-muted">For people whose device asks for less motion, slides never play on their own, never zoom and change instantly.</p>
      <div><Button type="submit" variant="secondary" disabled={busy || !changed}>Save settings</Button></div>
    </form>
  );
}

function SwitchRow({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint: string }) {
  const hintId = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-sm"><span className="block">{label}</span><span id={hintId} className="block text-xs text-muted">{hint}</span></span>
      <Switch label={label} checked={checked} onChange={onChange} describedBy={hintId} />
    </div>
  );
}

function SliderRevolutionForm({ settings, busy, onSave }: { settings: HeroSettings; busy: boolean; onSave: (s: HeroSettings) => Promise<boolean> }) {
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const embedId = useId();
  const key = pasted.trim() ? parseSliderRevolutionEmbed(pasted) : null;
  const on = settings.mode === 'slider_revolution';
  return (
    <section aria-labelledby="sr-heading" className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 id="sr-heading" className="label-caps text-tungsten">Slider Revolution Anywhere <span className="normal-case tracking-normal text-muted">(Super Admins only)</span></h3>
      <p className="text-xs text-muted">
        Shows a slider built in Slider Revolution’s own editor instead of these slides. It loads their script on this page, so only Super Admins can set it up.
        Paste the embed line they give you; only its key is kept. One module per page. If it can’t load, the slides (or the banner picture) show instead.
      </p>
      <p className="text-sm">{on ? 'This banner shows the Slider Revolution module.' : 'This banner uses the built-in slider.'}{settings.sliderRevolutionKey ? ' A module is saved.' : ''}</p>
      <label htmlFor={embedId} className={labelClass}>
        Embed line
        <textarea id={embedId} rows={2} value={pasted} onChange={(e) => { setPasted(e.target.value); setProblem(null); }}
          placeholder={'<script src="https://embed.sliderrevolution.com/i/…/embed.js"></script>'} className={clsx(inputClass, 'font-mono text-xs')} />
      </label>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={busy || !pasted.trim()} onClick={async () => {
          if (!key) return setProblem('That isn’t a Slider Revolution Anywhere embed line. Paste the single script line exactly as they give it.');
          if (await onSave({ ...settings, mode: 'slider_revolution', sliderRevolutionKey: key })) setPasted('');
        }}>Use this module</Button>
        {on && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, mode: 'native' })}>Switch back to the built-in slider</Button>}
        {!on && settings.sliderRevolutionKey && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, mode: 'slider_revolution' })}>Use the saved module</Button>}
        {settings.sliderRevolutionKey && !on && <Button type="button" variant="ghost" disabled={busy} onClick={() => void onSave({ ...settings, sliderRevolutionKey: undefined })}>Forget the saved module</Button>}
      </div>
    </section>
  );
}

function SlideForm({ initial, banner, showText, canUploadVideo, busy, errors, onCancel, onSubmit }: {
  initial?: HeroSlide; banner: MockStill; showText: boolean; canUploadVideo: boolean; busy: boolean; errors: string[];
  onCancel: () => void; onSubmit: (input: HeroSlideInput) => Promise<void>;
}) {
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
    const problem = validateFile(file, { allowVideo: true }) ?? (isVideoFile(file) ? null : `${file.name}: choose an MP4, MOV or WebM video.`);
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
      if (!controller.signal.aborted) setLocalError(e instanceof Error ? e.message : 'The upload failed. Try again.');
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
      <p className="-mt-2 text-center text-xs text-muted">{showText ? 'Preview.' : 'Preview. Slide words are hidden on the banner until “Show slide headlines, text and buttons” is on.'}</p>

      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={clsx(labelClass, 'mb-2')}>This slide is</legend>
        {(['picture', 'video'] as const).map((k) => (
          <label key={k} className="inline-flex items-center gap-2">
            <input type="radio" name="slide-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="accent-[var(--color-tungsten)]" />
            {k === 'picture' ? 'A picture' : 'A video'}
          </label>
        ))}
      </fieldset>

      {kind === 'video' && (
        <div className="flex flex-col gap-3">
          <label htmlFor={ids.url} className={labelClass}>
            YouTube or Vimeo link
            <input id={ids.url} type="url" inputMode="url" value={videoUrl} disabled={Boolean(videoFile)} onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…" className={inputClass} />
          </label>
          {canUploadVideo ? (
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.file} className={labelClass}>
                Or upload a video file (Super Admins only)
                <input id={ids.file} type="file" accept="video/mp4,video/quicktime,video/webm" disabled={progress !== null}
                  onChange={(e) => { void pickVideo(e.target.files?.[0]); e.target.value = ''; }} className={inputClass} />
              </label>
              {progress !== null && (
                <div role="progressbar" aria-label="Uploading video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-1 w-full bg-line">
                  <div className="h-full bg-tungsten" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
              {videoFile && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>Video file: {fileName ?? 'uploaded'}</span>
                  <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => { setVideoFile(''); setFileName(null); }}>Remove file</Button>
                  <MockBadge>Mock upload: this browser session only</MockBadge>
                </p>
              )}
            </div>
          ) : (
            videoFile
              ? <p className="text-xs text-muted">This slide plays a video file a Super Admin uploaded. You can change its words, picture and gradient.</p>
              : <p className="text-xs text-muted">Members link to YouTube or Vimeo; only Super Admins upload video files.</p>
          )}
          <p className="text-xs text-muted">The video plays muted in the background where the site allows it. Otherwise its still shows, with a link to watch it.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={() => setChoosing(true)}>
          {picture?.src ? 'Change picture' : 'Choose a picture'}
        </Button>
        <span className="text-xs text-muted">{kind === 'video' ? 'Optional: the still shown while the video can’t play.' : 'The slide’s picture, with its crop and zoom.'}</span>
        {picture && <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => setPicture(undefined)}>Remove picture</Button>}
      </div>
      {choosing && (
        <PictureEditorDialog slot="banner" heading="Slide picture" ownerLabel="this slide’s" current={picture ?? base}
          onClose={() => setChoosing(false)}
          onSave={async (choice) => {
            setPicture(choice ? { ...base, src: choice.src, focusX: Math.round(choice.focusX), focusY: Math.round(choice.focusY), zoom: Math.round(choice.zoom * 100) / 100 } : undefined);
            return { ok: true };
          }} />
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor={ids.shade} className="flex justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          <span>Gradient</span><span className="normal-case tracking-normal" aria-hidden>{shade === 0 ? 'Off' : `${shade}%`}</span>
        </label>
        <input id={ids.shade} type="range" min={0} max={MAX_SLIDE_SHADE} step={5} value={shade} aria-valuetext={shade === 0 ? 'Off' : `${shade}%`}
          onChange={(e) => setShade(Number(e.target.value))} className="accent-[var(--color-tungsten)]" />
      </div>

      <label htmlFor={ids.headline} className={labelClass}>
        Headline (optional)
        <input id={ids.headline} value={headline} maxLength={HERO_LIMITS.headline} onChange={(e) => setHeadline(e.target.value)} className={inputClass} />
      </label>
      <label htmlFor={ids.text} className={labelClass}>
        Text (optional)
        <textarea id={ids.text} rows={2} value={text} maxLength={HERO_LIMITS.text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={ids.label} className={labelClass}>
          Button label (optional)
          <input id={ids.label} value={buttonLabel} maxLength={HERO_LIMITS.buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} className={inputClass} />
        </label>
        <label htmlFor={ids.href} className={labelClass}>
          Button link
          <input id={ids.href} value={buttonHref} maxLength={HERO_LIMITS.buttonHref} aria-describedby={ids.hrefHint} onChange={(e) => setButtonHref(e.target.value)}
            placeholder="/events or https://…" className={inputClass} />
        </label>
      </div>
      <p id={ids.hrefHint} className="-mt-2 text-xs text-muted">A page here, like /events, or an https:// address (opens in a new tab).</p>

      {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
      <Errors errors={errors} />
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onCancel}>Back to slides</Button>
        <Button type="submit" disabled={busy || progress !== null}>{busy ? 'Saving…' : initial ? 'Save slide' : 'Add slide'}</Button>
      </div>
    </form>
  );
}
