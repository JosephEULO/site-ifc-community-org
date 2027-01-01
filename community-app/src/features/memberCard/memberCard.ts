/**
 * Member card (Joey, 2026-12-02: "put a menu option in the members drop-down menu in the right corner for their card ...
 * let's just call it member card"). The tifc member card app is a separate site; its address isn't picked yet, so it lives in
 * one build setting, VITE_MEMBER_CARD_URL (the card app's CARD_BASE_URL), set on the Pages project once Joey has a domain.
 * The menu item sits behind the member_card switch, which starts off.
 */
import { adminStore } from '@/core/api/adminStore';
import type { Viewer } from '@/core/types';

/**
 * The card app's address with no trailing slash, or null while it isn't set (or isn't a plain https address, so a typo
 * can never send members somewhere odd). Read on each call so a test can change it.
 */
export function memberCardBaseUrl(raw: unknown = import.meta.env.VITE_MEMBER_CARD_URL): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** A member's card: the card app's address, then their community handle. */
export function memberCardUrl(base: string, handle: string): string {
  return `${base}/${encodeURIComponent(handle)}`;
}

/** Whether the profile menu shows Member card: signed-in members (and anyone viewed as one), while the switch is on. */
export function memberCardInMenu(viewer: Viewer): boolean {
  return Boolean(viewer.member?.handle) && adminStore.isModuleOn('member_card');
}
