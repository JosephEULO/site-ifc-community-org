/**
 * Hero slider rules (Joey, 2026-11-12). Pure functions shared by the mock API, the screens and
 * the tests; the database (supabase/migrations/20261112100700_hero_slider.sql) checks the same.
 *
 * - At most 8 slides. Each is a picture or a video, with an optional headline, text and button.
 * - Video: a YouTube or Vimeo link for everyone; an uploaded file for Super Admins only.
 * - Button links go to a page inside the app ("/events") or to an https address.
 * - Slider Revolution Anywhere: Super Admins only; only the key is kept, never pasted HTML.
 */
import { embedFromUrl, type EmbedInfo } from '../richtext/embeds';
import type { HeroSettings, HeroSlide, HeroSlider, MockStill } from '../types';

export const MAX_HERO_SLIDES = 8;
export const HERO_LIMITS = { headline: 80, text: 200, buttonLabel: 30, buttonHref: 300, alt: 160 } as const;
export const HERO_INTERVAL = { min: 3, max: 20, default: 7 } as const;
export const DEFAULT_SLIDE_SHADE = 35;
export const MAX_SLIDE_SHADE = 80;

export const DEFAULT_HERO_SETTINGS: HeroSettings = {
  transition: 'fade',
  kenBurns: false,
  autoplay: true,
  intervalSeconds: HERO_INTERVAL.default,
  showText: false,
  mode: 'native',
};

export const emptyHero = (): HeroSlider => ({ slides: [], settings: { ...DEFAULT_HERO_SETTINGS } });

/** A hero as stored, with defaults filled in. */
export function normalizeHero(hero: HeroSlider | undefined): HeroSlider {
  if (!hero) return emptyHero();
  return { slides: hero.slides ?? [], settings: { ...DEFAULT_HERO_SETTINGS, ...hero.settings } };
}

/** What someone types or picks for a slide. */
export interface HeroSlideInput {
  kind: 'picture' | 'video';
  picture?: MockStill | null;
  videoUrl?: string;
  videoFile?: string;
  headline?: string;
  text?: string;
  buttonLabel?: string;
  buttonHref?: string;
  shade?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const PICTURE_SRC = /^(blob:|data:image\/(webp|png|jpeg|gif);base64,|https:\/\/)/;
const VIDEO_FILE = /^(blob:|https:\/\/[^\s]+\.(mp4|webm|mov|m4v)(\?[^\s]*)?$)/i;
/** A page inside the app: starts with one slash, plain path characters only. */
const INTERNAL_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/?=&#%+]*$/;

/** True for a link a slide's button may use: an app page like "/events", or an https address. */
export function isSafeHeroLink(href: string): boolean {
  const h = href.trim();
  if (!h || h.length > HERO_LIMITS.buttonHref || /\s|\\/.test(h)) return false;
  if (h.startsWith('/')) return INTERNAL_PATH.test(h);
  try {
    const url = new URL(h);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname) && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** A YouTube or Vimeo link in its normal form, or null if it isn't one. */
export function heroVideoLink(raw: string): EmbedInfo | null {
  const info = embedFromUrl(raw);
  return info && (info.provider === 'youtube' || info.provider === 'vimeo') ? info : null;
}

function checkPicture(p: MockStill, problems: string[]) {
  if (!HEX.test(p.from) || !HEX.test(p.to)) problems.push('That picture can’t be used.');
  if (typeof p.alt !== 'string' || p.alt.length > HERO_LIMITS.alt) problems.push(`Keep the picture description under ${HERO_LIMITS.alt} characters.`);
  if (p.src !== undefined && !PICTURE_SRC.test(p.src)) problems.push('That picture can’t be used.');
  const inRange = (n: number | undefined, lo: number, hi: number) => n === undefined || (Number.isFinite(n) && n >= lo && n <= hi);
  if (!inRange(p.focusX, 0, 100) || !inRange(p.focusY, 0, 100) || !inRange(p.zoom, 1, 3)) problems.push('That position can’t be used.');
}

/**
 * Checks a slide and returns it cleaned up (trimmed words, normal video link), or the problems.
 * `canUploadVideo` is true only for Super Admins.
 */
export function validateSlideInput(input: HeroSlideInput, { canUploadVideo }: { canUploadVideo: boolean }):
  { ok: true; value: Omit<HeroSlide, 'id'> } | { ok: false; errors: string[] } {
  const problems: string[] = [];
  const headline = (input.headline ?? '').trim();
  const text = (input.text ?? '').trim();
  const label = (input.buttonLabel ?? '').trim();
  const href = (input.buttonHref ?? '').trim();
  if (headline.length > HERO_LIMITS.headline) problems.push(`Keep the headline to ${HERO_LIMITS.headline} characters.`);
  if (text.length > HERO_LIMITS.text) problems.push(`Keep the text to ${HERO_LIMITS.text} characters.`);
  if (label.length > HERO_LIMITS.buttonLabel) problems.push(`Keep the button label to ${HERO_LIMITS.buttonLabel} characters.`);
  if (Boolean(label) !== Boolean(href)) problems.push('A button needs both a label and a link.');
  if (href && !isSafeHeroLink(href)) problems.push('Button links go to a page here (like /events) or to an https:// address.');
  const shade = input.shade ?? DEFAULT_SLIDE_SHADE;
  if (!Number.isFinite(shade) || shade < 0 || shade > MAX_SLIDE_SHADE) problems.push(`The gradient goes from 0 to ${MAX_SLIDE_SHADE}%.`);
  if (input.picture) checkPicture(input.picture, problems);

  let videoUrl: string | undefined;
  let videoFile: string | undefined;
  if (input.kind === 'picture') {
    if (!input.picture) problems.push('Choose a picture for this slide.');
    if (input.videoUrl || input.videoFile) problems.push('A picture slide has no video.');
  } else if (input.kind === 'video') {
    const link = (input.videoUrl ?? '').trim();
    const file = (input.videoFile ?? '').trim();
    if (link && file) problems.push('Use a video link or a video file, not both.');
    else if (file) {
      if (!canUploadVideo) problems.push('Only Super Admins can upload a video file. Paste a YouTube or Vimeo link instead.');
      else if (!VIDEO_FILE.test(file)) problems.push('That video file can’t be used.');
      else videoFile = file;
    } else if (link) {
      const info = heroVideoLink(link);
      if (!info) problems.push('Paste a YouTube or Vimeo link.');
      else videoUrl = info.href;
    } else problems.push('Paste a YouTube or Vimeo link for this slide.');
  } else problems.push('A slide is a picture or a video.');

  if (problems.length) return { ok: false, errors: [...new Set(problems)] };
  const slide: Omit<HeroSlide, 'id'> = { kind: input.kind, shade: Math.round(shade) };
  if (input.picture) slide.picture = { ...input.picture };
  if (videoUrl) slide.videoUrl = videoUrl;
  if (videoFile) slide.videoFile = videoFile;
  if (headline) slide.headline = headline;
  if (text) slide.text = text;
  if (label && href) slide.button = { label, href };
  return { ok: true, value: slide };
}

export function validateHeroSettings(s: HeroSettings): string[] {
  const problems: string[] = [];
  if (s.transition !== 'fade' && s.transition !== 'slide') problems.push('Choose fade or slide.');
  if (typeof s.kenBurns !== 'boolean' || typeof s.autoplay !== 'boolean' || typeof s.showText !== 'boolean') problems.push('Those settings can’t be used.');
  if (!Number.isInteger(s.intervalSeconds) || s.intervalSeconds < HERO_INTERVAL.min || s.intervalSeconds > HERO_INTERVAL.max) {
    problems.push(`Each slide shows for ${HERO_INTERVAL.min} to ${HERO_INTERVAL.max} seconds.`);
  }
  if (s.mode !== 'native' && s.mode !== 'slider_revolution') problems.push('That slider type can’t be used.');
  if (s.sliderRevolutionKey !== undefined && !SR_KEY.test(s.sliderRevolutionKey)) problems.push('That Slider Revolution key can’t be used.');
  if (s.mode === 'slider_revolution' && !s.sliderRevolutionKey) problems.push('Paste the Slider Revolution embed line first.');
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Video playback.

/**
 * The address for a muted, looping background player, rebuilt from the recognised id on the
 * fixed player host (the pasted link is never used as the address).
 */
export function backgroundVideoSrc(info: EmbedInfo): string | null {
  if (!info.src) return null;
  const url = new URL(info.src);
  if (info.provider === 'youtube') {
    const id = url.pathname.split('/').pop()!;
    for (const [k, v] of Object.entries({ autoplay: '1', mute: '1', loop: '1', playlist: id, controls: '0', playsinline: '1', rel: '0', modestbranding: '1' })) url.searchParams.set(k, v);
    return url.toString();
  }
  if (info.provider === 'vimeo') {
    for (const [k, v] of Object.entries({ background: '1', autoplay: '1', muted: '1', loop: '1', dnt: '1' })) url.searchParams.set(k, v);
    return url.toString();
  }
  return null;
}

/** The still a slide shows when it isn't playing: its picture, or the gradient it was given. */
export function slideStill(slide: HeroSlide, fallback: MockStill): MockStill {
  return slide.picture ?? fallback;
}

/** Words for the audit log: "a picture slide", "a video slide". */
export const slideWord = (slide: Pick<HeroSlide, 'kind'>) => (slide.kind === 'video' ? 'a video slide' : 'a picture slide');

// ---------------------------------------------------------------------------------------------
// Slider Revolution Anywhere (Joey, 2026-11-12): Super Admins only, one module per page.

/** The fixed host the script comes from. The key is the only part we take from a pasted line. */
export const SR_HOST = 'https://embed.sliderrevolution.com';
export const SR_KEY = /^[A-Za-z0-9_-]{4,64}$/;
const SR_LINE = /^<script\s+src=(["'])https:\/\/embed\.sliderrevolution\.com\/i\/([A-Za-z0-9_-]{4,64})\/embed\.js\1\s*>\s*<\/script>$/i;

/**
 * Reads the key from a pasted Slider Revolution Anywhere embed line, in its documented form
 * `<script src="https://embed.sliderrevolution.com/i/<key>/embed.js"></script>`.
 * Anything else (extra attributes, other hosts, inline code, more than one tag) is refused.
 */
export function parseSliderRevolutionEmbed(pasted: string): string | null {
  const text = pasted.trim();
  if (text.length > 300) return null;
  const m = SR_LINE.exec(text);
  return m ? m[2]! : null;
}

/** The script address we build ourselves from a stored key. */
export function sliderRevolutionScriptSrc(key: string): string {
  if (!SR_KEY.test(key)) throw new Error('Bad Slider Revolution key');
  return `${SR_HOST}/i/${key}/embed.js`;
}
