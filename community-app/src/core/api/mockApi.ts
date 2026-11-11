/**
 * MOCK API: an in-memory stand-in for the Phase 2 backend. Nothing leaves the browser.
 * Each function applies the permission rules before returning data, the way the real
 * server must. Swap this module for a real client behind the same function signatures.
 */
import * as seed from './seed';
import { canDiscoverSpace, canParticipateInSpace, canReadPost } from '../permissions';
import { roleSearchTerms } from '../taxonomy';
import type { ApplicationStatus, CommunityEvent, Member, Post, ProjectPreview, Space, Viewer } from '../types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 180;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));

export function buildViewer(memberId: string | null): Viewer {
  const member = memberId ? seed.members.find((m) => m.id === memberId) ?? null : null;
  if (!member) return { member: null, spaceIds: [], labApplication: 'not_applied' };
  const spaceIds = [...(seed.spaceMemberships[member.id] ?? [])];
  if (seed.labMemberIds.includes(member.id)) spaceIds.push(seed.LAB_SPACE_ID);
  const app = seed.labApplications.find((a) => a.memberId === member.id);
  const labApplication: ApplicationStatus = seed.labMemberIds.includes(member.id)
    ? 'approved'
    : app?.status ?? 'not_applied';
  return { member, spaceIds, labApplication };
}

export interface FeedItem {
  post: Post;
  author: Member;
  space?: Space;
}

function toFeedItem(post: Post): FeedItem | null {
  const author = seed.members.find((m) => m.id === post.authorId);
  if (!author) return null;
  const space = post.spaceId ? seed.spaces.find((s) => s.id === post.spaceId) : undefined;
  return { post, author, space };
}

export function getFeed(viewer: Viewer, spaceId?: string): Promise<FeedItem[]> {
  const items = seed.posts
    .filter((p) => (spaceId ? p.spaceId === spaceId : true))
    .filter((p) => canReadPost(viewer, p))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toFeedItem)
    .filter((x): x is FeedItem => x !== null);
  return delay(items);
}

export function getSpaces(viewer: Viewer): Promise<Space[]> {
  return delay(seed.spaces.filter((s) => canDiscoverSpace(viewer, s)));
}

export interface SpaceDetail {
  space: Space;
  canParticipate: boolean;
  posts: FeedItem[];
}

export async function getSpace(viewer: Viewer, slug: string): Promise<SpaceDetail | null> {
  const space = seed.spaces.find((s) => s.slug === slug);
  if (!space || !canDiscoverSpace(viewer, space)) return delay(null);
  const canParticipate = canParticipateInSpace(viewer, space);
  const posts = canParticipate || space.visibility === 'public' ? await getFeed(viewer, space.id) : [];
  return { space, canParticipate, posts };
}

export function getMembers(query = ''): Promise<Member[]> {
  const q = query.trim().toLowerCase();
  const result = !q
    ? seed.members
    : seed.members.filter((m) =>
        [m.displayName, m.handle, m.location, ...roleSearchTerms(m.roles)].some((t) => t.toLowerCase().includes(q)),
      );
  return delay(result);
}

export function getMember(handle: string): Promise<Member | null> {
  return delay(seed.members.find((m) => m.handle === handle) ?? null);
}

export function getMemberById(id: string): Member | undefined {
  return seed.members.find((m) => m.id === id);
}

export function getEvents(): Promise<CommunityEvent[]> {
  return delay([...seed.events].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
}

export function getProjects(): Promise<ProjectPreview[]> {
  return delay(seed.projects);
}

export function getAdminSummary() {
  return delay({
    members: seed.members.length,
    spaces: seed.spaces.length,
    pendingApplications: seed.labApplications.filter((a) => a.status === 'pending').length,
    labMembers: seed.labMemberIds.length,
  });
}
