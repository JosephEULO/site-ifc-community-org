/**
 * The hero at the top of a page (Joey, 2026-11-12). With no slides it is exactly the banner
 * picture it always was (the same <Still>). With slides it becomes a slider: fade or slide,
 * optional slow zoom, plays on its own with pause on hover and focus, and has visible previous,
 * next, dot and pause controls. Under reduced motion it never plays on its own, never zooms and
 * changes slides instantly.
 *
 * The page's own title and buttons (children) stay on top. Slide words are off by default and,
 * when shown, sit in the top-left corner under the controls, away from the page's title.
 */
import clsx from 'clsx';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { backgroundVideoSrc, DEFAULT_SLIDE_SHADE, heroVideoLink, isSafeHeroLink, normalizeHero } from '@/core/hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '@/core/types';
import { Icon, ShadeOverlay, Still, UploadedPicture } from '@/design-system';
import { usePrefersReducedMotion } from './useReducedMotion';
import { SliderRevolutionHero } from './SliderRevolutionHero';

const PREVIEW = typeof __PREVIEW_BUILD__ !== 'undefined' && __PREVIEW_BUILD__;
const TRANSITION_MS = 700;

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

export function HeroBanner(props: HeroBannerProps) {
  const hero = normalizeHero(props.hero);
  if (hero.settings.mode === 'slider_revolution' && hero.settings.sliderRevolutionKey) {
    return (
      <SliderRevolutionHero
        sliderKey={hero.settings.sliderRevolutionKey}
        className={props.className}
        label={props.label}
        showAdminNotes={props.showAdminNotes}
        fallback={(note) => <NativeHero {...props} hero={hero} note={note} />}
      >
        {props.children}
      </SliderRevolutionHero>
    );
  }
  return <NativeHero {...props} hero={hero} />;
}

function NativeHero({ banner, shade, hero, className, decorative, label, compact, children, note }: HeroBannerProps & { hero: HeroSlider; note?: React.ReactNode }) {
  if (hero.slides.length === 0) {
    // Exactly the banner as it was before slides existed.
    return <Still still={banner} shade={shade} decorative={decorative} className={className}>{note}{children}</Still>;
  }
  return <Slides slides={hero.slides} settings={hero.settings} banner={banner} className={className} label={label} compact={compact} note={note}>{children}</Slides>;
}

function Slides({ slides, settings, banner, className, label, compact, note, children }: {
  slides: HeroSlide[]; settings: HeroSettings; banner: MockStill; className?: string; label: string; compact?: boolean; note?: React.ReactNode; children?: React.ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const count = slides.length;
  const [index, setIndexState] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const slidesId = useId();
  const current = Math.min(index, count - 1);
  const canPlay = settings.autoplay && !reduced && count > 1;
  const playing = canPlay && !userPaused && !hovered && !focused;

  const go = useCallback((to: number, direction: 1 | -1) => {
    setDir(direction);
    setIndexState(((to % count) + count) % count);
  }, [count]);
  const next = useCallback(() => go(current + 1, 1), [go, current]);
  const prev = useCallback(() => go(current - 1, -1), [go, current]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(next, settings.intervalSeconds * 1000);
    return () => window.clearTimeout(t);
  }, [playing, next, settings.intervalSeconds, current]);

  const duration = reduced ? 0 : TRANSITION_MS;
  const offsetOf = (i: number) => {
    let off = i - current;
    if (off > count / 2 || (off === count / 2 && dir === -1)) off -= count;
    if (off < -count / 2 || (off === -count / 2 && dir === 1)) off += count;
    return off;
  };
  const active = slides[current]!;
  const activeVideo = active.kind === 'video' && active.videoUrl ? heroVideoLink(active.videoUrl) : null;
  // A video plays only while the slider is "running": paused means nothing moves on screen.
  const videosMayPlay = !reduced && !userPaused && !PREVIEW;

  return (
    <div
      ref={root}
      data-theme="dark"
      role="region"
      aria-roledescription="carousel"
      aria-label={`${label} banner`}
      className={clsx('relative overflow-hidden text-text', className)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-hero-controls]') === null) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
      }}
    >
      {/* z-0 keeps the slides under the page's own title and buttons. */}
      <div id={slidesId} aria-live={playing ? 'off' : 'polite'} className="absolute inset-0 z-0">
        {slides.map((slide, i) => {
          const isActive = i === current;
          const off = offsetOf(i);
          return (
            <div
              key={slide.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}`}
              aria-hidden={!isActive || undefined}
              inert={!isActive || undefined}
              data-active={isActive || undefined}
              className="absolute inset-0"
              style={{
                opacity: settings.transition === 'fade' ? (isActive ? 1 : 0) : Math.abs(off) <= 1 ? 1 : 0,
                transform: settings.transition === 'slide' ? `translateX(${off * 100}%)` : undefined,
                transition: `opacity ${duration}ms ease, transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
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
      {settings.showText && (
        <div aria-live={playing ? 'off' : 'polite'} className="contents">
          <SlideWords key={active.id} slide={active} compact={compact} />
        </div>
      )}

      {count > 1 && (
        <div data-hero-controls className="absolute left-3 top-3 z-20 flex items-center gap-1 bg-black/55 p-1 text-white backdrop-blur-sm">
          <ControlButton label="Previous slide" onClick={prev} controls={slidesId}><Icon name="chevron" className="size-4 rotate-90" /></ControlButton>
          <div className="flex items-center gap-0.5 px-1">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Show slide ${i + 1} of ${count}`}
                aria-current={i === current ? 'true' : undefined}
                aria-controls={slidesId}
                onClick={() => go(i, i >= current ? 1 : -1)}
                className="grid size-6 place-items-center"
              >
                <span aria-hidden className={clsx('block rounded-full transition-all', i === current ? 'h-2 w-4 bg-tungsten' : 'size-2 bg-white/60 hover:bg-white')} />
              </button>
            ))}
          </div>
          <ControlButton label="Next slide" onClick={next} controls={slidesId}><Icon name="chevron" className="size-4 -rotate-90" /></ControlButton>
          {canPlay && (
            <ControlButton label={userPaused ? 'Play slides' : 'Pause slides'} onClick={() => setUserPaused((p) => !p)} pressed={userPaused}>
              {userPaused ? <Icon name="play" className="size-3.5" /> : <PauseGlyph />}
            </ControlButton>
          )}
          {activeVideo && !videosMayPlay && (
            <a href={activeVideo.href} target="_blank" rel="noopener noreferrer nofollow" className="label-caps px-2 py-1 text-[10px] hover:text-tungsten">
              Watch on {activeVideo.site}<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      )}
      {count === 1 && activeVideo && !videosMayPlay && (
        <a href={activeVideo.href} target="_blank" rel="noopener noreferrer nofollow" className="label-caps absolute left-3 top-3 z-20 bg-black/55 px-2 py-1 text-[10px] text-white hover:text-tungsten">
          Watch on {activeVideo.site}<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
      {note}
      {children}
    </div>
  );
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
    <div className={clsx('absolute left-3 z-20 flex max-w-[min(28rem,70%)] flex-col items-start gap-1.5 bg-black/55 text-white backdrop-blur-sm', compact ? 'top-14 p-2' : 'top-14 p-3 sm:p-4')}>
      {slide.headline && <p className={clsx('font-display leading-tight', compact ? 'line-clamp-1 text-base' : 'text-xl sm:text-2xl')}>{slide.headline}</p>}
      {slide.text && !compact && <p className="line-clamp-3 text-sm text-white/85">{slide.text}</p>}
      {slide.button && <SlideButton button={slide.button} compact={compact} />}
    </div>
  );
}

function SlideButton({ button, compact }: { button: { label: string; href: string }; compact?: boolean }) {
  if (!isSafeHeroLink(button.href)) return null;
  const cls = clsx('label-caps inline-flex items-center gap-1 bg-tungsten text-ink hover:brightness-110', compact ? 'px-2 py-1 text-[10px]' : 'mt-1 px-3 py-2');
  if (button.href.startsWith('/')) return <Link to={button.href} className={cls}>{button.label}<Icon name="arrow" className="size-3.5" /></Link>;
  return (
    <a href={button.href} target="_blank" rel="noopener noreferrer nofollow" className={cls}>
      {button.label}<Icon name="arrow" className="size-3.5" /><span className="sr-only"> (opens in a new tab)</span>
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
