/**
 * The front site's header (Joey, Nov 18; file 71): "all the features with adding changing the header image and adding
 * sliders or a video or an embedding slider evolution that we have on the community site I want that for the front
 * page". The community's header options, kept in public.front_site_settings.hero in the community slider's own shape:
 *
 *   { banner: MockStill | null, slides: HeroSlide[], settings: HeroSettings }
 *
 * An empty object means the front site's own header, unchanged. These are pure steps on that object, using the same
 * checks as the community's slides (src/core/hero); the database checks the same again (file 71).
 */
import { t } from '../i18n';
import { DEFAULT_HERO_SETTINGS, MAX_HERO_SLIDES, validateHeroSettings, validateSlideInput, type HeroSlideInput } from '../hero';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '../types';

export interface FrontSiteHero extends HeroSlider {
  /** The header picture, with its framing and gradient (shade). Null: the front site's own header picture. */
  banner: MockStill | null;
}

/** The still the editor starts from when there's no header picture yet (the front site's own dark look). */
export const FRONT_HERO_STILL: MockStill = { from: '#3d2f17', to: '#0b0b0d', angle: 165, alt: 'The Indie Film Collective front page header' };
export const FRONT_HERO_DEFAULT_SHADE = 35;
export const MAX_FRONT_HERO_SHADE = 80;

export const emptyFrontHero = (): FrontSiteHero => ({ banner: null, slides: [], settings: { ...DEFAULT_HERO_SETTINGS } });

const PICTURE_KEYS = ['src', 'from', 'to', 'angle', 'alt', 'focusX', 'focusY', 'zoom'] as const;
const SLIDE_KEYS = ['id', 'kind', 'picture', 'videoUrl', 'videoFile', 'headline', 'text', 'button', 'shade'] as const;
const SETTING_KEYS = ['transition', 'kenBurns', 'autoplay', 'intervalSeconds', 'showText', 'mode', 'sliderRevolutionKey'] as const;

function pick<T extends object>(o: T, keys: readonly string[]): T {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => keys.includes(k) && v !== undefined)) as T;
}

/** Only the parts the database takes: a picture's frame (and the header picture's gradient), nothing extra. */
function cleanPicture(p: MockStill, withShade: boolean): MockStill {
  return pick(p, withShade ? [...PICTURE_KEYS, 'shade'] : PICTURE_KEYS);
}
function cleanSlide(s: HeroSlide): HeroSlide {
  const slide = pick(s, SLIDE_KEYS);
  if (slide.picture) slide.picture = cleanPicture(slide.picture, false);
  return slide;
}

/** The header as stored, with defaults filled in. Anything that isn't an object reads as the front site's own header. */
export function readFrontHero(raw: unknown): FrontSiteHero {
  const h = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<FrontSiteHero>;
  return {
    banner: h.banner && typeof h.banner === 'object' ? { ...h.banner } : null,
    slides: Array.isArray(h.slides) ? h.slides.filter((s): s is HeroSlide => Boolean(s && typeof s === 'object')) : [],
    settings: { ...DEFAULT_HERO_SETTINGS, ...(h.settings && typeof h.settings === 'object' ? h.settings : {}) },
  };
}

/** What's saved: {} while it's the front site's own header; otherwise its settings, with the picture and slides it has. */
export function toStoredFrontHero(hero: FrontSiteHero): Record<string, unknown> {
  const settings = pick(hero.settings, SETTING_KEYS);
  const defaults = JSON.stringify(pick(DEFAULT_HERO_SETTINGS, SETTING_KEYS));
  if (!hero.banner && hero.slides.length === 0 && JSON.stringify(settings) === defaults) return {};
  return { ...(hero.banner ? { banner: cleanPicture(hero.banner, true) } : {}), ...(hero.slides.length ? { slides: hero.slides.map(cleanSlide) } : {}), settings };
}

/** What the header shows now, for the panel: 'own' | 'picture' | 'slides' | 'slider_revolution'. */
export function frontHeroShows(hero: FrontSiteHero): 'own' | 'picture' | 'slides' | 'slider_revolution' {
  if (hero.settings.mode === 'slider_revolution' && hero.settings.sliderRevolutionKey) return 'slider_revolution';
  if (hero.slides.length) return 'slides';
  if (hero.banner?.src) return 'picture';
  return 'own';
}

export type HeroStep = { ok: true; value: FrontSiteHero; changed: boolean } | { ok: false; errors: string[] };

/** An uploaded picture and how it sits in its frame, as the picture editor gives it. */
export interface HeroPictureChoice { src: string; focusX: number; focusY: number; zoom: number; shade?: number }

const PICTURE_SRC = /^(blob:|data:image\/(webp|png|jpeg|gif);base64,|https:\/\/)/;
const inRange = (n: number | undefined, lo: number, hi: number) => n === undefined || (Number.isFinite(n) && n >= lo && n <= hi);

export function setFrontHeroBanner(hero: FrontSiteHero, choice: HeroPictureChoice | null): HeroStep {
  if (choice) {
    if (!PICTURE_SRC.test(choice.src)) return { ok: false, errors: [t('core:Hero.picture')] };
    if (!inRange(choice.focusX, 0, 100) || !inRange(choice.focusY, 0, 100) || !inRange(choice.zoom, 1, 3)) return { ok: false, errors: [t('core:Hero.position')] };
    if (!inRange(choice.shade, 0, MAX_FRONT_HERO_SHADE)) return { ok: false, errors: [t('core:Hero.shade', { max: MAX_FRONT_HERO_SHADE })] };
  }
  const base = hero.banner ?? FRONT_HERO_STILL;
  const shade = choice?.shade !== undefined ? Math.round(choice.shade) : base.shade ?? FRONT_HERO_DEFAULT_SHADE;
  const banner: MockStill | null = choice
    ? { from: base.from, to: base.to, ...(base.angle !== undefined ? { angle: base.angle } : {}), alt: base.alt, src: choice.src,
        focusX: Math.round(choice.focusX), focusY: Math.round(choice.focusY), zoom: Math.round(choice.zoom * 100) / 100, shade }
    : null;
  const changed = JSON.stringify(banner) !== JSON.stringify(hero.banner);
  return { ok: true, value: { ...hero, banner }, changed };
}

export function setFrontHeroBannerShade(hero: FrontSiteHero, shade: number): HeroStep {
  if (!hero.banner) return { ok: false, errors: ['Choose a header picture first.'] };
  if (!inRange(shade, 0, MAX_FRONT_HERO_SHADE)) return { ok: false, errors: [t('core:Hero.shade', { max: MAX_FRONT_HERO_SHADE })] };
  const next = Math.round(shade);
  return { ok: true, value: { ...hero, banner: { ...hero.banner, shade: next } }, changed: next !== hero.banner.shade };
}

let seq = 0;
const newSlideId = () => `slide-${Date.now().toString(36)}-${++seq}`;

/** The header is the Super Admin's, so video files may be uploaded, as on the community's site banners. */
export function addFrontHeroSlide(hero: FrontSiteHero, input: HeroSlideInput): HeroStep {
  if (hero.slides.length >= MAX_HERO_SLIDES) return { ok: false, errors: [`A banner can have up to ${MAX_HERO_SLIDES} slides.`] };
  const checked = validateSlideInput(input, { canUploadVideo: true });
  if (!checked.ok) return checked;
  return { ok: true, value: { ...hero, slides: [...hero.slides, cleanSlide({ id: newSlideId(), ...checked.value })] }, changed: true };
}

export function updateFrontHeroSlide(hero: FrontSiteHero, slideId: string, input: HeroSlideInput): HeroStep {
  const before = hero.slides.find((s) => s.id === slideId);
  if (!before) return { ok: false, errors: ['That slide wasn’t found.'] };
  const checked = validateSlideInput(input, { canUploadVideo: true });
  if (!checked.ok) return checked;
  const slide = cleanSlide({ id: before.id, ...checked.value });
  const changed = JSON.stringify(slide) !== JSON.stringify(before);
  return { ok: true, value: changed ? { ...hero, slides: hero.slides.map((s) => (s.id === slideId ? slide : s)) } : hero, changed };
}

export function removeFrontHeroSlide(hero: FrontSiteHero, slideId: string): HeroStep {
  if (!hero.slides.some((s) => s.id === slideId)) return { ok: false, errors: ['That slide wasn’t found.'] };
  return { ok: true, value: { ...hero, slides: hero.slides.filter((s) => s.id !== slideId) }, changed: true };
}

export function moveFrontHeroSlide(hero: FrontSiteHero, slideId: string, direction: 'up' | 'down'): HeroStep {
  const slides = [...hero.slides];
  const from = slides.findIndex((s) => s.id === slideId);
  if (from < 0) return { ok: false, errors: ['That slide wasn’t found.'] };
  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= slides.length) return { ok: true, value: hero, changed: false };
  [slides[from], slides[to]] = [slides[to]!, slides[from]!];
  return { ok: true, value: { ...hero, slides }, changed: true };
}

export function setFrontHeroSettings(hero: FrontSiteHero, settings: HeroSettings): HeroStep {
  const next: HeroSettings = { ...settings, intervalSeconds: Math.round(settings.intervalSeconds) };
  if (next.sliderRevolutionKey === undefined) delete next.sliderRevolutionKey;
  const problems = validateHeroSettings(next);
  if (problems.length) return { ok: false, errors: problems };
  const changed = JSON.stringify(pick(next, SETTING_KEYS)) !== JSON.stringify(pick(hero.settings, SETTING_KEYS));
  return { ok: true, value: changed ? { ...hero, settings: next } : hero, changed };
}

/** The audit log's words for a change, as the database writes them (file 71): "Slides changed. Shows 3 slides". */
export function frontHeroChangeDetail(before: FrontSiteHero, after: FrontSiteHero): string {
  const a = toStoredFrontHero(before);
  const b = toStoredFrontHero(after);
  const same = (k: string) => JSON.stringify(a[k]) === JSON.stringify(b[k]);
  const changes = [!same('banner') && 'Header picture changed', !same('slides') && 'Slides changed', !same('settings') && 'Slide settings changed'].filter(Boolean);
  const shows = frontHeroShows(after);
  const n = after.slides.length;
  const words = shows === 'slider_revolution' ? 'a Slider Revolution module' : shows === 'slides' ? (n === 1 ? '1 slide' : `${n} slides`)
    : shows === 'picture' ? 'a header picture' : 'the front site’s own header';
  return `${changes.join('. ')}. Shows ${words}`;
}
