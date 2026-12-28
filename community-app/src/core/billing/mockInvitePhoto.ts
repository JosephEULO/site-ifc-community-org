/**
 * The preview's invite page photo (invite_page_welcome; owner, Dec 14, 2026). It wraps mockBilling's referralClick from
 * outside, so the mock billing store (which keeps the demo's Stripe settings) is left exactly as it was and nothing here is
 * saved anywhere: this module only reads the switch and the inviter's member card.
 *
 * As the data Worker decides it: the visitor card's rule (the picture is shown to visitors), only an uploaded picture (an
 * https address), at 400px, with their primary role id (none for an AI account), and nothing else about them. The mock's
 * click only names the inviter, so the member is found by that name; when no member, or more than one, has it, the page
 * shows the warm headline without a photo.
 */
import { store } from '../api/store';
import { adminStore } from '../api/adminStore';
import { referralClick as countClick } from './mockBilling';
import type { ReferralClick } from './types';

/** Only the switch's on/off state is read. */
const invitePageWelcomeOn = (): boolean => adminStore.isModuleOn('invite_page_welcome') === true;

function referrerPhotoOf(referrer: string): { src: string; role: string | null } | null {
  const matches = store.all().filter((m) => m.displayName === referrer);
  const m = matches.length === 1 ? matches[0] : undefined;
  const src = m?.avatar.src;
  if (!m || !src || !/^https:\/\//.test(src)) return null;
  const role = m.isAi ? null : [...m.roles].sort((a, b) => a.rank - b.rank)[0]?.roleId ?? null;
  return { src: src.replace(/\/avatar\/(800|400|160)\/([^/?#]+\.webp)$/, '/avatar/400/$2'), role };
}

export async function referralClick(token: string): Promise<ReferralClick> {
  const r = await countClick(token);
  if (!r.valid || !r.referrer || !invitePageWelcomeOn()) return r;
  const photo = referrerPhotoOf(r.referrer);
  if (!photo) return r;
  return { ...r, referrerPhoto: photo.src, ...(photo.role ? { referrerRole: photo.role } : {}) };
}
