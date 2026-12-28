/**
 * The preview's badges, worked out from the preview's own profile, posts, comments, connections and projects the way
 * the database does (supabase/migrations/20261118000000_member_badges.sql; Luminary as cloudflare/data/src/modules/badges.js
 * does). Pins live in this browser tab.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getFeed, getMemberById, getProjects } from '../api/mockApi';
import { getMyConnections } from '../connections/mockConnections';
import { getMyMemberScore } from '../memberScore/mockMemberScore';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { demoInviteRequests, demoReferrals } from '../billing/mockBilling';
import { demoBuilderLevels } from '../builder/mockBuilder';
import { BADGE_IDS, FELLOW_NEEDS, isBuilderBadge, isFellowBadge, type BadgeId, type MyBadge, type PinnedBadge } from './types';

/** member id -> badge -> when it was earned and whether it's pinned. Earned badges are kept, as on the live site. */
let kept = new Map<string, Map<BadgeId, { earnedAt: string; pinned: boolean }>>();
export function resetDemoBadges() { kept = new Map(); }

const on = (id: Parameters<typeof adminStore.isModuleOn>[0]) => adminStore.isModuleOn(id);
const shown = (id: BadgeId) => {
  switch (id) {
    case 'first_connection': return on('connections');
    case 'first_project': return on('projects') && on('member_projects');
    case 'joined_crew': return on('projects');
    case 'first_challenge_entry': return on('challenges');
    case 'first_event': return on('events');
    case 'luminary': return on('luminary_badge') && on('member_score');
    default: return isFellowBadge(id) ? on('collective_fellow') : isBuilderBadge(id) ? on('beta_builder_scorecard') : true;
  }
};
const person = (id: string) => { const m = getMemberById(id); return Boolean(m && !m.isDemo && !m.isAi && !m.deletedAt); };
const earliest = (dates: string[]) => dates.length ? dates.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;

async function award(memberId: string) {
  const me = getMemberById(memberId);
  if (!me) return;
  const viewer = buildViewer(memberId);
  const feed = (await getFeed(viewer)).map((f) => f.post).filter((p) => !p.hiddenAt);
  const others = feed.filter((p) => p.authorId !== memberId && person(p.authorId));
  const myComments = others.flatMap((p) => p.comments.filter((c) => c.authorId === memberId && !c.hiddenAt)).map((c) => c.createdAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const { connections } = await getMyConnections(viewer);
  const projects = (await getProjects()).filter((p) => !p.isDemo && p.ownerId === memberId && p.kind !== 'Challenge');
  const found: Partial<Record<BadgeId, string | null>> = {
    profile_ready: me.avatar?.src && me.bio.trim() && me.roles.length && me.location.trim() ? new Date().toISOString() : null,
    first_post: earliest(feed.filter((p) => p.authorId === memberId).map((p) => p.createdAt)),
    ten_comments: myComments[9] ?? null,
    first_connection: connections.some((c) => person(c.member.id)) ? new Date().toISOString() : null,
    first_project: projects.length ? new Date().toISOString() : null,
  };
  const mine = kept.get(memberId) ?? new Map();
  // Luminary: the first time the SparkScore is 100, only while its switch and the SparkScore are both on (0027).
  if (!mine.has('luminary') && on('luminary_badge') && on('member_score') && (await getMyMemberScore(viewer))?.score === 100) {
    found.luminary = new Date().toISOString();
  }
  // Collective Fellow: only while its switch is on. The date is when the count reached the level.
  if (on('collective_fellow')) {
    const sorted = (xs: string[]) => xs.sort((a, b) => Date.parse(a) - Date.parse(b));
    const invited = sorted(demoInviteRequests().filter((r) => r.referrerId === memberId).map((r) => r.at));
    const joined = sorted(demoReferrals().filter((r) => r.referrerId === memberId && person(r.referredId)).map((r) => r.joinedAt));
    for (const [id, need] of Object.entries(FELLOW_NEEDS) as [BadgeId, { invited?: number; joined?: number }][]) {
      found[id] = need.invited ? invited[need.invited - 1] ?? null : joined[(need.joined ?? 1) - 1] ?? null;
    }
  }
  // Beta Builder levels: given by the scorecard (mockBuilder), as builder.js writes them into member_badges.
  for (const { level, at } of demoBuilderLevels(memberId)) found[level] = at;
  for (const id of BADGE_IDS) { const at = found[id]; if (at && !mine.has(id)) mine.set(id, { earnedAt: at, pinned: false }); }
  kept.set(memberId, mine);
}

export async function getMyBadges(claimed: Viewer): Promise<MyBadge[] | null> {
  const me = claimed.member ? getMemberById(claimed.member.id) : undefined;
  if (!me || !person(me.id) || !on('badges')) return null;
  await award(me.id);
  const mine = kept.get(me.id)!;
  return BADGE_IDS.filter(shown).map((id) => ({ id, earnedAt: mine.get(id)?.earnedAt ?? null, pinned: mine.get(id)?.pinned ?? false }));
}

export async function pinMyBadge(claimed: Viewer, id: string, pin: boolean): Promise<WriteResult<null>> {
  const badge = claimed.member ? kept.get(claimed.member.id)?.get(id as BadgeId) : undefined;
  if (!badge || !on('badges')) return { ok: false, errors: ['That badge couldn’t be changed. Try again.'] };
  badge.pinned = pin;
  return { ok: true, value: null };
}

export async function getPinnedBadges(memberId: string): Promise<PinnedBadge[]> {
  if (!on('badges') || !person(memberId)) return [];
  const mine = kept.get(memberId);
  return BADGE_IDS.filter((id) => shown(id) && mine?.get(id)?.pinned).map((id) => ({ id, earnedAt: mine!.get(id)!.earnedAt }));
}
