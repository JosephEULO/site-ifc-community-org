/**
 * Badges on the Cloudflare data service (cloudflare/data/src/modules/badges.js, the twin of file 68), with Luminary
 * (migration 0027). The data service awards them, answers for the signed-in member, and keeps pins.
 */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockBadges';
import { isBadgeId, type MyBadge, type PinnedBadge } from './types';

export const resetDemoBadges: typeof Mock.resetDemoBadges = () => { /* nothing to reset on the live site */ };

export const getMyBadges: typeof Mock.getMyBadges = async (claimed) => {
  if (!claimed.member) return null;
  const r = await call<MyBadge[] | null>('/badges/mine');
  if (!r.ok || !r.value) return null;
  return r.value.filter((b) => isBadgeId(b.id));
};

export const pinMyBadge: typeof Mock.pinMyBadge = async (_claimed, id, pin) => {
  const r = await call<boolean>('/badges/pin', { body: { badge: id, pin } });
  return r.ok && r.value === true ? { ok: true, value: null } : { ok: false, errors: ['That badge couldn’t be changed. Try again.'] };
};

export const getPinnedBadges: typeof Mock.getPinnedBadges = async (memberId) => {
  const r = await call<PinnedBadge[]>(`/badges/pinned/${encodeURIComponent(memberId)}`);
  return r.ok && Array.isArray(r.value) ? r.value.filter((b) => isBadgeId(b.id)) : [];
};
