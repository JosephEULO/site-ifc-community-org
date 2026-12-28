/**
 * The preview's member score, worked out from the preview's own posts, comments, connections and projects with the
 * database's weights and caps (supabase/migrations/20261117800000_member_score.sql). Only the signed-in member gets one.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getFeed, getMemberById, getProjects } from '../api/mockApi';
import { getMyConnections } from '../connections/mockConnections';
import { checkInsSince } from '../engagement/mock';
import type { Viewer } from '../types';
import { scoreFromCounts, type MemberScore, type ScorePartKey } from './types';

const DAY = 86_400_000;

export async function getMyMemberScore(claimed: Viewer): Promise<MemberScore | null> {
  const viewer = buildViewer(claimed.member?.id ?? null);
  const me = viewer.member ? getMemberById(viewer.member.id) : undefined;
  if (!me || me.isDemo || me.isAi || !adminStore.isModuleOn('member_score')) return null;
  const since = Date.now() - 90 * DAY;
  const counts = (id: string) => { const m = getMemberById(id); return Boolean(m && !m.isDemo && !m.isAi); };
  const feed = await getFeed(viewer);
  const recent = feed.map((f) => f.post).filter((p) => !p.hiddenAt && Date.parse(p.createdAt) >= since);
  const mine = recent.filter((p) => p.authorId === me.id);
  const others = recent.filter((p) => p.authorId !== me.id);
  const { connections } = await getMyConnections(viewer);
  const projects = (await getProjects()).filter((p) => !p.isDemo);
  // Parts whose feature is switched off are left out (Code check M1).
  const on = (id: Parameters<typeof adminStore.isModuleOn>[0]) => adminStore.isModuleOn(id);
  const off = new Set<ScorePartKey>([
    ...(on('connections') ? [] : ['connections' as const]),
    ...(on('projects') && on('member_projects') ? [] : ['projects_started' as const]),
    ...(on('projects') ? [] : ['projects_joined' as const]),
    ...(on('challenges') ? [] : ['challenge_entries' as const, 'challenge_votes' as const]),
    ...(on('events') ? [] : ['events' as const]),
    ...(on('events') && on('engagement_tracker') ? [] : ['check_ins' as const]),
  ]);
  return scoreFromCounts({
    photo: me.avatar?.src ? 1 : 0,
    bio: me.bio.trim() ? 1 : 0,
    role: me.roles.length ? 1 : 0,
    place: me.location.trim() ? 1 : 0,
    posts: mine.length,
    answered: mine.filter((p) => p.comments.some((c) => c.authorId !== me.id && !c.hiddenAt && counts(c.authorId))).length,
    comments: others.filter((p) => counts(p.authorId)).reduce((n, p) => n + p.comments.filter((c) => c.authorId === me.id && !c.hiddenAt && Date.parse(c.createdAt) >= since).length, 0),
    connections: connections.filter((c) => counts(c.member.id)).length,
    projects_started: projects.filter((p) => p.ownerId === me.id && p.kind !== 'Challenge').length,
    check_ins: checkInsSince(me.id, since),
  }, off);
}
