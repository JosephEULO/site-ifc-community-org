/**
 * Chapter sites (Joey, Nov 20: "I want the chapters to have their own subdomain each. But connected to community DB").
 * Every chapter's site is this same app at <slug>.theindiefilmcollective.org; the app reads the address and opens that
 * chapter. One codebase, so an update ships once and reaches every chapter.
 *
 * Where there are no chapter subdomains (staging on pages.dev, a laptop, the preview), "?site=nyc" opens a chapter's
 * site for this tab, and "?site=" goes back to the community.
 */
import { BASE_DOMAIN } from '../siteDomain';
import { isChapterSubdomain } from './types';

export { BASE_DOMAIN };
/** The public site, where the Count Me In sign-up and the Onboarding card live. */
export const FRONT_SITE_URL = ((import.meta.env.VITE_FRONT_SITE_URL as string | undefined) || `https://www.${BASE_DOMAIN}`).replace(/\/+$/, '');
const OVERRIDE_KEY = 'ifc-chapter-site';
/** The address that opens a chapter's site in this tab where there are no subdomains. */
export const chapterPreviewPath = (slug: string) => `/?site=${encodeURIComponent(slug)}`;

/** The chapter a host name belongs to: "nyc.theindiefilmcollective.org" → "nyc". Not www, api or other kept names. */
export function chapterSlugFromHost(host: string, base = BASE_DOMAIN): string | null {
  const h = host.toLowerCase().replace(/\.$/, '').replace(/:\d+$/, '');
  if (!h.endsWith(`.${base}`)) return null;
  const label = h.slice(0, -(base.length + 1));
  return !label.includes('.') && isChapterSubdomain(label) ? label : null;
}

/** "?site=nyc" picks a chapter's site for this tab; "?site=" clears it. Returns what the tab should use. */
export function chapterSlugFromQuery(search: string, stored: string | null): string | null {
  const params = new URLSearchParams(search);
  if (!params.has('site')) return stored && isChapterSubdomain(stored) ? stored : null;
  const v = (params.get('site') ?? '').trim().toLowerCase();
  return v && isChapterSubdomain(v) ? v : null;
}

/** The chapter whose site this is, or null on the community's own site. */
export function currentChapterSlug(): string | null {
  if (typeof window === 'undefined') return null;
  const fromHost = chapterSlugFromHost(window.location.hostname);
  if (fromHost) return fromHost;
  let stored: string | null = null;
  try { stored = window.sessionStorage.getItem(OVERRIDE_KEY); } catch { /* storage blocked */ }
  const slug = chapterSlugFromQuery(window.location.search, stored);
  try { if (slug) window.sessionStorage.setItem(OVERRIDE_KEY, slug); else window.sessionStorage.removeItem(OVERRIDE_KEY); } catch { /* storage blocked */ }
  return slug;
}

/** A chapter site's own address. */
export const chapterSiteUrl = (slug: string) => `https://${slug}.${BASE_DOMAIN}`;
/**
 * Where a guest's join button goes (Joey, Nov 20: "any join button should follow the Onboarding workflow that's on the
 * public facing page"): the public site's Count Me In box, with the chapter they came from.
 */
export const onboardingUrl = (slug?: string | null) => `${FRONT_SITE_URL}/${slug ? `?chapter=${encodeURIComponent(slug)}` : ''}#join`;

/** What the public site opens by itself: its sign-up from the first step, or the same for someone invited to finish it. */
export type FrontSiteSignup = 'open' | 'finish';
/** What the data service says comes before signing in or joining: one of those, only the offer of it, or the Super Admin's OK. */
export type SignupStep = FrontSiteSignup | 'ask' | 'wait';
/** The public site with its sign-up already open. #join is where the same address lands before the site can open it. */
export const signupUrl = (what: FrontSiteSignup, slug?: string | null) =>
  `${FRONT_SITE_URL}/?${slug ? `chapter=${encodeURIComponent(slug)}&` : ''}signup=${what}#join`;

/**
 * Leaves for the public site's sign-up (switches signin_to_front_site and finish_signup_first). It replaces this page in the
 * browser's history, so Back returns to Sign in instead of sending the person off again.
 */
export function leaveForFrontSite(what: FrontSiteSignup) {
  window.location.replace(signupUrl(what, currentChapterSlug()));
}

/**
 * Where a chapter's card goes: its own address once the community runs on the domain, and the ?site= preview where
 * there are no chapter subdomains yet (staging on pages.dev, a laptop, the preview).
 */
export function chapterHref(slug: string, host = typeof window === 'undefined' ? '' : window.location.hostname): string {
  const h = host.toLowerCase();
  return h === BASE_DOMAIN || h.endsWith(`.${BASE_DOMAIN}`) ? chapterSiteUrl(slug) : chapterPreviewPath(slug);
}
