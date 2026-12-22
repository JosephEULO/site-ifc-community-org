/**
 * DEMO profile banner v2 for the preview: the same rules as the data service, kept in this tab only. Badges come from the
 * demo badges and Ambassador lists, so the banner can be tried.
 */
import { buildViewer } from '../api/mockApi';
import { isSuperAdmin } from '../permissions';
import { getPinnedBadges } from '../badges';
import { isAmbassador } from '../billing';
import { t } from '@/core/i18n';
import type { WriteResult } from '../profile/schema';
import type { Member, Viewer } from '../types';
import { BANNER_LOOK_DEFAULTS, BANNER_LOOK_RANGES, MEMBER_SINCE_MIN, clampLookValue, validMemberSinceYear, type BannerBadgeId, type BannerBadges, type BannerLook, type BannerLookPatch } from './types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));
const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);

const looks = new Map<string, BannerLook>();
const featured = new Map<string, BannerBadgeId | null>();
const since = new Map<string, number | null>();

async function badgesOf(memberId: string): Promise<BannerBadges> {
  const all: BannerBadgeId[] = [...((await isAmbassador(memberId)) ? ['ambassador' as const] : []), ...(await getPinnedBadges(memberId)).map((b) => b.id)];
  const chosen = featured.get(memberId);
  return { featured: chosen && all.includes(chosen) ? chosen : all[0] ?? null, all };
}

export async function getBannerExtras(_claimed: Viewer, member: Member): Promise<{ look: BannerLook; badges: BannerBadges; memberSinceYear?: number }> {
  const year = since.has(member.id) ? since.get(member.id) ?? undefined : member.memberSinceYear;
  return { look: looks.get(member.id) ?? BANNER_LOOK_DEFAULTS, badges: await badgesOf(member.id), ...(year !== undefined ? { memberSinceYear: year } : {}) };
}

/** The Super Admin only, for any member: the year their banner says they've been a member since; null for the join year. */
export async function setMemberSince(claimed: Viewer, memberId: string, year: number | null): Promise<WriteResult<{ memberSinceYear: number | null }>> {
  const viewer = trusted(claimed);
  if (viewer.member?.platformRole !== 'super_admin') return delay({ ok: false, errors: [t('profiles:BannerV2.memberSince.onlySuperAdmin')] });
  if (year !== null && !validMemberSinceYear(year)) return delay({ ok: false, errors: [t('profiles:BannerV2.memberSince.range', { min: MEMBER_SINCE_MIN, max: new Date().getFullYear() })] });
  since.set(memberId, year);
  return delay({ ok: true, value: { memberSinceYear: year } });
}

export async function saveBannerLook(claimed: Viewer, memberId: string, patch: BannerLookPatch): Promise<WriteResult<{ look: BannerLook; badges: BannerBadges }>> {
  const viewer = trusted(claimed);
  // The member, or the Super Admin for anyone (SA-001); never Moderators.
  if (!viewer.member || (viewer.member.id !== memberId && !isSuperAdmin(viewer))) return delay({ ok: false, errors: [t('profiles:BannerV2.onlyOwner')] });
  const next: BannerLook = structuredClone(looks.get(memberId) ?? BANNER_LOOK_DEFAULTS);
  for (const p of ['banner', 'picture'] as const) {
    const given = patch[p];
    if (given === undefined) continue;
    const d = BANNER_LOOK_DEFAULTS[p] as Record<string, number>;
    const ranges = BANNER_LOOK_RANGES[p] as Record<string, readonly [number, number]>;
    const target = next[p] as Record<string, number>;
    for (const k of Object.keys(d)) {
      if (given === null) target[k] = d[k]!;
      else if (k in given) target[k] = clampLookValue((given as Record<string, unknown>)[k], ranges[k]!, d[k]!);
    }
  }
  if (patch.featuredBadge !== undefined) {
    if (patch.featuredBadge !== null && !(await badgesOf(memberId)).all.includes(patch.featuredBadge)) return delay({ ok: false, errors: [t('profiles:BannerV2.badgeNotYours')] });
    featured.set(memberId, patch.featuredBadge);
  }
  looks.set(memberId, next);
  return delay({ ok: true, value: { look: next, badges: await badgesOf(memberId) } });
}

/** Tests: back to the defaults. */
export function resetDemoBanner(): void { looks.clear(); featured.clear(); since.clear(); }
