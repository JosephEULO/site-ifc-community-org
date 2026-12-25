/**
 * The hero at the top of a page (Joey, 2026-11-12). With no slides it is exactly the banner
 * picture it always was (the same markup as <Still>). With slides it becomes a slider: fade or
 * slide, optional slow zoom, plays on its own with pause on hover and focus, and has visible
 * previous, next, dot and pause controls. Under reduced motion it never plays on its own, never
 * zooms and changes slides instantly. A Super Admin can put a Slider Revolution module here
 * instead; if it can't load, the slides (or the banner picture) show.
 *
 * One root element and fixed child slots in every mode, so the page's own title and buttons
 * (children) are never remounted when slides are added or the mode changes: an open dialog stays
 * open. Slide words are off by default and, when shown, sit in the top-left corner under the
 * controls, away from the page's title.
 */
import clsx from 'clsx';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { backgroundVideoSrc, DEFAULT_SLIDE_SHADE, heroVideoLink, isSafeHeroLink, normalizeHero } from '@/core/hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '@/core/types';
import { useT } from '@/core/i18n';
import { Icon, ShadeOverlay, StillLayer, UploadedPicture, useDir, arrowStep } from '@/design-system';
import { usePrefersReducedMotion } from './useReducedMotion';
import { useSliderRevolution } from './sliderRevolution';

const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;
const TRANSITION_MS = 700;

/**
 * The height of a page's big banner: the Indie Film Lab's (at least 400px on phones, 420px from sm up, taller only if
 * the words inside need it). Room pages use the same (Joey, 2026-11-29: "Banners in Rooms should be the same height as
 * the Banner in Indie Film Lab"). Put it on the banner's content box, which sits in the flow inside HeroBanner.
 */
export const PAGE_BANNER_HEIGHT = 'min-h-[400px] sm:min-h-[420px]';

export interface HeroBannerProps {
  /** The single banner picture: shown on its own until slides are added. */
  banner: MockStill;
  /** The banner's gradient (pages that have one today). */
  shade?: number;
  hero?: HeroSlider;
  className?: string;
  decorative?: boolean;
  /** What the banner belongs to, for screen readers: "Crew Call". */
  label: string;
  /** Small banners (event cards): slide words show as one line. */
  compact?: boolean;
  /** Super Admins see a note when a Slider Revolution module can't load. */
  showAdminNotes?: boolean;
  children?: React.ReactNode;
}

export function HeroBanner({ banner, shade, hero: stored, className, decorative = false, label, compact, showAdminNotes, children }: HeroBannerProps) {
  const { t } = useT('hero');
  const hero = normalizeHero(stored);
  const { slides, settings } = hero;
  const srKey = settings.mode === 'slider_revolution' && settings.sliderRevolutionKey ? settings.sliderRevolutionKey : null;
  const sr = useSliderRevolution(srKey);
  const srShowing = sr.state.status === 'loading' || sr.state.status === 'ready';
  const slider = useSlider(srShowing ? 0 : slides.length, settings);
  const root = useRef<HTMLDivElement>(null);
  const slidesId = useId();
  const rtl = useDir() === 'rtl';

  const note = sr.state.status === 'failed' && showAdminNotes ? (
    <p role="status" className="absolute bottom-3 end-3 z-20 max-w-[16rem] break-words bg-black/70 px-2 py-1 text-[11px] leading-snug text-white">
      {t('HeroBanner.srFailed', { why: t(`HeroBanner.srWhy.${sr.state.why}`) })}
    </p>
  ) : null;

  // Slider Revolution module, while it loads or once it has.
  if (srShowing) {
    return (
      <div ref={root} data-theme="dark" role="region" aria-label={t('HeroBanner.region', { label })} aria-busy={sr.state.status === 'loading' || undefined}
        className={clsx('relative overflow-hidden bg-ink text-text', className)}>
        <div key="sr" ref={sr.box} data-slider-revolution-box className="absolute inset-0" />
        {null}
        {null}
        {null}
        {children}
      </div>
    );
  }

  // No slides: exactly the banner picture as before.
  if (slides.length === 0) {
    return (
      <div ref={root} data-theme="dark" className={clsx('relative overflow-hidden text-text', className)}>
        <StillLayer key="still" still={banner} decorative={decorative} shade={shade} />
        {null}
        {null}
        {note}
        {children}
      </div>
    );
  }

  const { current, count, playing, canPlay, userPaused, reduced } = slider;
  const active = slides[current]!;
  const activeVideo = active.kind === 'video' && active.videoUrl ? heroVideoLink(active.videoUrl) : null;
  // A video plays only while the slider is "running": paused means nothing moves on screen.
  const videosMayPlay = !reduced && !userPaused && !PREVIEW;
  const watchLink = activeVideo && !videosMayPlay ? (
    <a href={activeVideo.href} target="_blank" rel="noopener noreferrer nofollow" className={clsx('label-caps px-2 py-1 text-[10px] hover:text-tungsten', count === 1 && 'absolute start-3 top-3 z-20 bg-black/55 text-white')}>
      {t('HeroBanner.watchOn', { site: activeVideo.site })}<span className="sr-only"> {t('HeroBanner.newTab')}</span>
    </a>
  ) : null;

  return (
    <div
      ref={root}
      data-theme="dark"
      role="region"
      aria-roledescription="carousel"
      aria-label={t('HeroBanner.region', { label })}
      className={clsx('relative overflow-hidden text-text', className)}
      onMouseEnter={() => slider.setHovered(true)}
      onMouseLeave={() => slider.setHovered(false)}
      onFocus={() => slider.setFocused(true)}
      onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node | null)) slider.setFocused(false); }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-hero-controls]') === null) return;
        const step = arrowStep(e.key);
        if (!step) return;
        e.preventDefault();
        if (step > 0) slider.next(); else slider.prev();
      }}
    >
      {/* z-0 keeps the slides under the page's own title and buttons. */}
      <div key="slides" id={slidesId} aria-live={playing ? 'off' : 'polite'} className="absolute inset-0 z-0">
        {slides.map((slide, i) => {
          const isActive = i === current;
          const off = slider.offsetOf(i);
          return (
            <div
              key={slide.id}
              role="group"
              aria-roledescription="slide"
              aria-label={t('HeroBanner.slideOf', { n: i + 1, total: count })}
              aria-hidden={!isActive || undefined}
              inert={!isActive || undefined}
              data-active={isActive || undefined}
              className="absolute inset-0"
              style={{
                opacity: settings.transition === 'fade' ? (isActive ? 1 : 0) : Math.abs(off) <= 1 ? 1 : 0,
                transform: settings.transition === 'slide' ? `translateX(${(rtl ? -off : off) * 100}%)` : undefined,
                transition: `opacity ${slider.duration}ms ease, transform ${slider.duration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                zIndex: isActive ? 1 : 0,
              }}
            >
              <SlideMedia slide={slide} banner={banner} active={isActive} playVideo={isActive && videosMayPlay}
                kenBurns={settings.kenBurns && !reduced && isActive} seconds={settings.intervalSeconds} />
            </div>
          );
        })}
      </div>

      {/* The showing slide's words sit above the page's layer so their button can be pressed. */}
      {settings.showText ? (
        <div aria-live={playing ? 'off' : 'polite'} className="contents">
          <SlideWords key={active.id} slide={active} compact={compact} />
        </div>
      ) : null}

      {count > 1 ? (
        <div data-hero-controls className="absolute start-3 top-3 z-20 flex items-center gap-1 bg-black/55 p-1 text-white backdrop-blur-sm">
          <ControlButton label={t('HeroBanner.previous')} onClick={slider.prev} controls={slidesId}><Icon name="chevron" className="size-4 rotate-90 rtl:-rotate-90" /></ControlButton>
          <div className="flex items-center gap-0.5 px-1">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={t('HeroBanner.showSlide', { n: i + 1, total: count })}
                aria-current={i === current ? 'true' : undefined}
                aria-controls={slidesId}
                onClick={() => slider.go(i, i >= current ? 1 : -1)}
                className="grid size-6 place-items-center"
              >
                <span aria-hidden className={clsx('block rounded-full transition-all', i === current ? 'h-2 w-4 bg-tungsten' : 'size-2 bg-white/60 hover:bg-white')} />
              </button>
            ))}
          </div>
          <ControlButton label={t('HeroBanner.next')} onClick={slider.next} controls={slidesId}><Icon name="chevron" className="size-4 -rotate-90 rtl:rotate-90" /></ControlButton>
          {canPlay && (
            <ControlButton label={userPaused ? t('HeroBanner.play') : t('HeroBanner.pause')} onClick={() => slider.setUserPaused((p) => !p)} pressed={userPaused}>
              {userPaused ? <Icon name="play" className="size-3.5" /> : <PauseGlyph />}
            </ControlButton>
          )}
          {watchLink}
        </div>
      ) : watchLink}
      {note}
      {children}
    </div>
  );
}

/** Which slide shows, and whether the slider is playing on its own. */
function useSlider(count: number, settings: HeroSettings) {
  const reduced = usePrefersReducedMotion();
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const current = count > 0 ? Math.min(index, count - 1) : 0;
  const canPlay = settings.autoplay && !reduced && count > 1;
  const playing = canPlay && !userPaused && !hovered && !focused;

  const go = useCallback((to: number, direction: 1 | -1) => {
    if (count === 0) return;
    setDir(direction);
    setIndex(((to % count) + count) % count);
  }, [count]);
  const next = useCallback(() => go(current + 1, 1), [go, current]);
  const prev = useCallback(() => go(current - 1, -1), [go, current]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(next, settings.intervalSeconds * 1000);
    return () => window.clearTimeout(t);
  }, [playing, next, settings.intervalSeconds, current]);

  const offsetOf = (i: number) => {
    let off = i - current;
    if (off > count / 2 || (off === count / 2 && dir === -1)) off -= count;
    if (off < -count / 2 || (off === -count / 2 && dir === 1)) off += count;
    return off;
  };
  return { current, count, playing, canPlay, userPaused, reduced, duration: reduced ? 0 : TRANSITION_MS, go, next, prev, offsetOf, setUserPaused, setHovered, setFocused };
}

function ControlButton({ label, onClick, children, controls, pressed }: { label: string; onClick: () => void; children: React.ReactNode; controls?: string; pressed?: boolean }) {
  return (
    <button type="button" aria-label={label} aria-controls={controls} aria-pressed={pressed} onClick={onClick}
      className="grid size-8 place-items-center hover:bg-white/15 focus-visible:bg-white/15">
      {children}
    </button>
  );
}

function PauseGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden className="size-3.5" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>;
}

/** The picture or video behind a slide, with its gradient. */
function SlideMedia({ slide, banner, active, playVideo, kenBurns, seconds }: { slide: HeroSlide; banner: MockStill; active: boolean; playVideo: boolean; kenBurns: boolean; seconds: number }) {
  const still = slide.picture ?? banner;
  const link = slide.kind === 'video' && slide.videoUrl ? heroVideoLink(slide.videoUrl) : null;
  const bg = link && playVideo ? backgroundVideoSrc(link) : null;
  const [thumbFailed, setThumbFailed] = useState(false);
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden [container-type:size]"
      style={{ backgroundImage: `radial-gradient(120% 90% at 30% 20%, ${still.from}cc 0%, transparent 60%), linear-gradient(${still.angle ?? 135}deg, ${still.from} 0%, ${still.to} 100%)` }}>
      <div className={clsx('absolute inset-0', kenBurns && slide.kind === 'picture' && 'hero-kenburns')} style={kenBurns ? ({ '--hero-kenburns-duration': `${seconds + 1}s` } as React.CSSProperties) : undefined}>
        {still.src && <UploadedPicture still={still} />}
        {!still.src && link?.thumbnail && !thumbFailed && (
          <img src={link.thumbnail} alt="" loading="lazy" onError={() => setThumbFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
        )}
      </div>
      {bg && active && (
        <iframe
          src={bg}
          title=""
          tabIndex={-1}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="autoplay; encrypted-media"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-0"
          style={{ width: 'max(100cqw, 177.78cqh)', height: 'max(100cqh, 56.25cqw)' }}
        />
      )}
      {slide.kind === 'video' && slide.videoFile && playVideo && active && (
        <video src={slide.videoFile} muted autoPlay loop playsInline preload="metadata" tabIndex={-1} className="absolute inset-0 h-full w-full object-cover" />
      )}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
      {(slide.shade ?? DEFAULT_SLIDE_SHADE) > 0 && <ShadeOverlay shade={slide.shade ?? DEFAULT_SLIDE_SHADE} />}
    </div>
  );
}

/** A slide's headline, text and button, under the controls in the top-left corner. */
function SlideWords({ slide, compact }: { slide: HeroSlide; compact?: boolean }) {
  if (!slide.headline && !slide.text && !slide.button) return null;
  return (
    <div className={clsx('absolute start-3 z-20 flex max-w-[min(28rem,70%)] flex-col items-start gap-1.5 bg-black/55 text-white backdrop-blur-sm', compact ? 'top-14 p-2' : 'top-14 p-3 sm:p-4')}>
      {slide.headline && <p className={clsx('font-display leading-tight', compact ? 'line-clamp-1 text-base' : 'text-xl sm:text-2xl')}>{slide.headline}</p>}
      {slide.text && !compact && <p className="line-clamp-3 text-sm text-white/85">{slide.text}</p>}
      {slide.button && <SlideButton button={slide.button} compact={compact} />}
    </div>
  );
}

function SlideButton({ button, compact }: { button: { label: string; href: string }; compact?: boolean }) {
  const { t } = useT('hero');
  if (!isSafeHeroLink(button.href)) return null;
  const cls = clsx('label-caps inline-flex items-center gap-1 bg-tungsten text-ink hover:brightness-110', compact ? 'px-2 py-1 text-[10px]' : 'mt-1 px-3 py-2');
  if (button.href.startsWith('/')) return <Link to={button.href} className={cls}>{button.label}<Icon name="arrow" className="size-3.5" /></Link>;
  return (
    <a href={button.href} target="_blank" rel="noopener noreferrer nofollow" className={cls}>
      {button.label}<Icon name="arrow" className="size-3.5" /><span className="sr-only"> {t('HeroBanner.newTab')}</span>
    </a>
  );
}

/** A still preview of one slide (the editor uses it): no playing, no motion. */
export function SlidePreview({ slide, banner, showText, className }: { slide: HeroSlide; banner: MockStill; showText: boolean; className?: string }) {
  return (
    <div data-theme="dark" className={clsx('relative overflow-hidden text-text', className)}>
      <SlideMedia slide={slide} banner={banner} active={false} playVideo={false} kenBurns={false} seconds={7} />
      {showText && <SlideWords slide={slide} />}
    </div>
  );
}
