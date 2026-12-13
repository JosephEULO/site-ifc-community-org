/**
 * Profile banner v2 (switch profile_banner_v2, off to start; owner-approved, Dec 13, 2026). How a member's banner and
 * picture sit in the new banner, the badges it may show, and the rules both the app and the data service follow
 * (cloudflare/data/src/modules/profileBanner.js, migrations/0038_profile_banner.sql).
 */
import type { BadgeId } from '../badges/types';

export interface BannerLook {
  /** Zoom 100–250 (%), position 0–100 (%), overlay darkness 0–100 (100 = the full overlay). */
  banner: { zoom: number; x: number; y: number; overlay: number };
  /** Zoom 100–250 (%), position 0–100 (%). */
  picture: { zoom: number; x: number; y: number };
}
export interface BannerLookPatch {
  banner?: Partial<BannerLook['banner']> | null;
  picture?: Partial<BannerLook['picture']> | null;
  featuredBadge?: BannerBadgeId | null;
}

/** A badge the banner can show: Ambassador, or one of the badges a member earned and pinned. */
export type BannerBadgeId = 'ambassador' | BadgeId;
export interface BannerBadges {
  /** The one on the banner: their choice while it still shows, else the first one they show; null when none. */
  featured: BannerBadgeId | null;
  /** Every badge the banner may show, Ambassador first. */
  all: BannerBadgeId[];
}

export const BANNER_LOOK_DEFAULTS: BannerLook = Object.freeze({
  banner: Object.freeze({ zoom: 100, x: 50, y: 30, overlay: 100 }),
  picture: Object.freeze({ zoom: 100, x: 50, y: 50 }),
}) as BannerLook;

/** Each setting's range, the same as the data service's. */
export const BANNER_LOOK_RANGES = {
  banner: { zoom: [100, 250], x: [0, 100], y: [0, 100], overlay: [0, 100] },
  picture: { zoom: [100, 250], x: [0, 100], y: [0, 100] },
} as const;

/** A value into its range: rounded and clamped. Not a finite number: the default. */
export function clampLookValue(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** A look from anywhere (the data service, a draft), every value in range and defaults for anything missing. */
export function normalizeLook(raw: unknown): BannerLook {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const part = <P extends keyof BannerLook>(p: P): BannerLook[P] => {
    const d = BANNER_LOOK_DEFAULTS[p] as Record<string, number>;
    const ranges = BANNER_LOOK_RANGES[p] as Record<string, readonly [number, number]>;
    return Object.fromEntries(Object.keys(d).map((k) => [k, clampLookValue(src[p]?.[k], ranges[k]!, d[k]!)])) as BannerLook[P];
  };
  return { banner: part('banner'), picture: part('picture') };
}

/** Where the picture is drawn in its frame: CSS for an <img> filling the frame (object-fit: cover). */
export function lookImageStyle({ zoom, x, y }: { zoom: number; x: number; y: number }): React.CSSProperties {
  return { objectFit: 'cover', objectPosition: `${x}% ${y}%`, transform: `scale(${zoom / 100})`, transformOrigin: `${x}% ${y}%` };
}

/** A link a member gave, only when it is a plain http(s) address (never javascript:, data: or the like). */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || !u.hostname) return null;
  return u.href;
}

export const BANNER_BADGE_IDS_OK = (all: readonly string[], id: unknown): id is BannerBadgeId => typeof id === 'string' && all.includes(id);

/** The earliest year the banner may say a member has been one since (migration 0042); the latest is the current year. */
export const MEMBER_SINCE_MIN = 2000;
/** A year the Super Admin may set: a whole number from 2000 to this year. */
export function validMemberSinceYear(year: unknown, now = new Date()): year is number {
  return typeof year === 'number' && Number.isInteger(year) && year >= MEMBER_SINCE_MIN && year <= now.getFullYear();
}
/** The year on the banner: the Super Admin's year when set, else the year they joined. */
export function sinceYear(member: { memberSinceYear?: number; joinedYear: number }): number {
  return member.memberSinceYear ?? member.joinedYear;
}
