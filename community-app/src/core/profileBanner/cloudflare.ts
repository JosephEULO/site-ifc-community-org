/** Profile banner v2 on the Cloudflare data service: the look comes with the profile page; POST /profile/banner-look saves it. */
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mock';
import { BANNER_LOOK_DEFAULTS, normalizeLook, type BannerBadges, type BannerLook } from './types';

const fail = <T,>(e?: DataError): WriteResult<T> => ({ ok: false, errors: e?.errors.length ? e.errors : ['That didn’t work. Try again.'] });
const NO_BADGES: BannerBadges = { featured: null, all: [] };

export const getBannerExtras: typeof Mock.getBannerExtras = async (_claimed, member) => ({
  look: member.bannerLook ?? BANNER_LOOK_DEFAULTS,
  badges: member.bannerBadges ?? NO_BADGES,
  ...(member.memberSinceYear !== undefined ? { memberSinceYear: member.memberSinceYear } : {}),
});

export const setMemberSince: typeof Mock.setMemberSince = async (_claimed, memberId, year) => {
  const r = await call<{ memberSinceYear: number | null }>('/profile/member-since', { body: { member: memberId, year } });
  return r.ok ? { ok: true, value: { memberSinceYear: r.value.memberSinceYear } } : fail(r.error);
};

export const saveBannerLook: typeof Mock.saveBannerLook = async (_claimed, memberId, patch) => {
  const r = await call<{ look: BannerLook; badges: BannerBadges }>('/profile/banner-look', { body: { member: memberId, ...patch } });
  return r.ok ? { ok: true, value: { look: normalizeLook(r.value.look), badges: r.value.badges } } : fail(r.error);
};

export const resetDemoBanner: typeof Mock.resetDemoBanner = () => {};
