/**
 * The preview's member score, worked out from the preview's own posts, comments, connections and projects with the
 * database's weights and caps (supabase/migrations/20261117800000_member_score.sql). Only the signed-in member gets one.
 */
import { adminStore } from '../api/adminStore';
import { buildViewer, getFeed, getMemberById, getProjects } from '../api/mockApi';
import { getMyConnections } from '../connections/mockConnections';
import type { Viewer } from '../types';
import { scoreFromCounts, type MemberScore } from './types';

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
  return scoreFromCounts({
    photo: me.avatar?.src ? 1 : 0,
    bio: me.bio.trim() ? 1 : 0,
    role: me.roles.length ? 1 : 0,
    place: me.location.trim() ? 1 : 0,
    posts: mine.length,
    answered: mine.filter((p) => p.comments.some((c) => c.authorId !== me.id && !c.hiddenAt && counts(c.authorId))).length,
    comments: others.reduce((n, p) => n + p.comments.filter((c) => c.authorId === me.id && !c.hiddenAt && Date.parse(c.createdAt) >= since).length, 0),
    connections: connections.filter((c) => counts(c.member.id)).length,
    projects_started: projects.filter((p) => p.ownerId === me.id && p.kind !== 'Challenge').length,
  });
}
