/**
 * Profile links (Joey, 2026-11-14): a member's website, portfolio, IMDb and social media. Each link is a full https
 * address; the social and IMDb kinds must point at that site, so a link labelled IMDb really goes to IMDb. The
 * database's private.links_problems() applies the same rules.
 */
import { t } from '@/core/i18n';

export type LinkKind = 'website' | 'portfolio' | 'imdb' | 'instagram' | 'tiktok' | 'youtube' | 'vimeo' | 'x' | 'facebook' | 'linkedin' | 'letterboxd' | 'threads' | 'bluesky';

export interface ProfileLink { kind: LinkKind; url: string }

/** In the order the menu offers them. hosts: the sites a link of that kind may point at (and their subdomains). */
export const LINK_KINDS: { id: LinkKind; label: string; hosts?: string[] }[] = [
  { id: 'website', get label() { return t('core:Links.website'); } },
  { id: 'portfolio', get label() { return t('core:Links.portfolio'); } },
  { id: 'imdb', label: 'IMDb', hosts: ['imdb.com'] },
  { id: 'instagram', label: 'Instagram', hosts: ['instagram.com'] },
  { id: 'tiktok', label: 'TikTok', hosts: ['tiktok.com'] },
  { id: 'youtube', label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  { id: 'vimeo', label: 'Vimeo', hosts: ['vimeo.com'] },
  { id: 'x', get label() { return t('core:Links.x'); }, hosts: ['x.com', 'twitter.com'] },
  { id: 'facebook', label: 'Facebook', hosts: ['facebook.com', 'fb.com'] },
  { id: 'linkedin', label: 'LinkedIn', hosts: ['linkedin.com'] },
  { id: 'letterboxd', label: 'Letterboxd', hosts: ['letterboxd.com'] },
  { id: 'threads', label: 'Threads', hosts: ['threads.net', 'threads.com'] },
  { id: 'bluesky', label: 'Bluesky', hosts: ['bsky.app'] },
];

export const MAX_LINKS = 8;
export const MAX_LINK_LENGTH = 300;

export const linkLabel = (kind: LinkKind) => LINK_KINDS.find((k) => k.id === kind)?.label ?? t('core:Links.link');

/** The host of an https address, lowercase, or null when it isn't one. */
export function httpsHost(url: string): string | null {
  const m = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?:[/?#][^\s]*)?$/i.exec(url.trim());
  return m ? m[1]!.toLowerCase() : null;
}

export function linkProblems(links: readonly ProfileLink[] | undefined): string[] {
  const list = links ?? [];
  const problems: string[] = [];
  if (list.length > MAX_LINKS) problems.push(t('core:Links.tooMany', { max: MAX_LINKS }));
  for (const link of list) {
    const kind = LINK_KINDS.find((k) => k.id === link.kind);
    if (!kind) { problems.push(t('core:Links.chooseKind')); continue; }
    const label = kind.label;
    const url = link.url.trim();
    if (url.length > MAX_LINK_LENGTH) { problems.push(t('core:Links.tooLong', { label, max: MAX_LINK_LENGTH })); continue; }
    const host = httpsHost(url);
    if (!host) { problems.push(t('core:Links.https', { label })); continue; }
    if (kind.hosts && !kind.hosts.some((h) => host === h || host.endsWith(`.${h}`))) problems.push(t('core:Links.wrongSite', { label, host: kind.hosts[0] }));
  }
  return [...new Set(problems)];
}

/** Trimmed, with empty rows dropped, as saved. */
export const cleanLinks = (links: readonly ProfileLink[] | undefined): ProfileLink[] =>
  (links ?? []).map((l) => ({ kind: l.kind, url: l.url.trim() })).filter((l) => l.url);

/** nm1234567 from an IMDb name page address, or null (the tmdb-credits server function reads it the same way). */
export function imdbNameId(url: string): string | null {
  const m = /^https:\/\/(?:www\.|m\.|pro\.)?imdb\.com\/(?:[a-z]{2}\/)?name\/(nm\d{7,9})(?:[/?#].*)?$/i.exec(url.trim());
  return m ? m[1]!.toLowerCase() : null;
}

/** A credit found through TMDB for "Import credits from IMDb" (Joey, 2026-11-14). Nothing is saved until the member picks it. */
export interface FoundCredit {
  id: string;
  kind: 'cast' | 'crew';
  title: string;
  media: 'movie' | 'tv';
  year: string;
  role: string;
  department: string;
  poster?: string;
}

const TMDB_POSTER_PARTS = /^https:\/\/image\.tmdb\.org\/t\/p\/(w(?:92|154|185|342|500))\/([A-Za-z0-9_-]{4,80}\.(?:jpg|jpeg|png|webp))$/i;

/** Returns a validated canonical TMDB poster URL for storage, or null for anything else. */
export function tmdbPosterUrl(url: string | undefined): string | null {
  const s = typeof url === 'string' ? url.trim() : '';
  return TMDB_POSTER_PARTS.test(s) ? s : null;
}

/**
 * Returns the image src to render for a TMDB poster. On Cloudflare (VITE_DATA_URL set), routes through the data
 * Worker's /tmdb/poster/:size/:file proxy so visitors' browsers never contact image.tmdb.org.
 */
export function tmdbPosterSrc(url: string | undefined, dataBase?: string): string | null {
  const s = typeof url === 'string' ? url.trim() : '';
  const m = TMDB_POSTER_PARTS.exec(s);
  if (!m) return null;
  const base = (dataBase ?? String(import.meta.env.VITE_DATA_URL ?? '')).replace(/\/+$/, '');
  return base ? `${base}/tmdb/poster/${m[1]}/${m[2]}` : s;
}

/** TMDB asks for this notice wherever its data is shown. */
export const TMDB_NOTICE = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
/** TMDB_NOTICE in the member's language, for screens. */
export const tmdbNotice = () => t('core:Links.tmdbNotice');
