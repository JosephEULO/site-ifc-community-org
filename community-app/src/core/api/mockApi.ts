/**
 * MOCK API: an in-memory stand-in for the Phase 2 backend. Nothing leaves the browser.
 * Each function applies the permission rules before returning data, the way the real
 * server must. Swap this module for a real client behind the same function signatures.
 */
import * as seed from './seed';
import { store } from './store';
import { canDiscoverSpace, canParticipateInSpace, canReadPost, isSuperAdmin } from '../permissions';
import { getRole, rankedRoles, roleSearchTerms } from '../taxonomy';
import { validateProfileWrite, type ProfileWrite, type WriteResult } from '../profile/schema';
import type { ApplicationStatus, CommunityEvent, Member, Post, ProjectPreview, Space, Viewer } from '../types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 180;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));

export function buildViewer(memberId: string | null): Viewer {
  const member = memberId ? store.byId(memberId) ?? null : null;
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
  const author = store.byId(post.authorId);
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

export interface MemberFilters {
  query?: string;
  categoryId?: string | null;
  roleId?: string | null;
  /** Match the category or role against the primary role only (default: any of the three). */
  primaryOnly?: boolean;
}

/**
 * Directory search. Every selected role (and its aliases and category) is searchable.
 * Members whose primary role matches the filter or query sort first.
 */
export function getMembers(filters: MemberFilters = {}): Promise<Member[]> {
  const q = filters.query?.trim().toLowerCase() ?? '';
  const scored = store.all()
    .map((m) => {
      const ranked = rankedRoles(m.roles);
      const considered = filters.primaryOnly ? ranked.slice(0, 1) : ranked;
      if (filters.roleId && !considered.some((r) => r.id === filters.roleId)) return null;
      if (filters.categoryId && !considered.some((r) => r.categoryId === filters.categoryId)) return null;
      if (q) {
        const textHit = [m.displayName, m.handle, m.location].some((t) => t.toLowerCase().includes(q));
        const roleHit = roleSearchTerms(filters.primaryOnly ? m.roles.filter((r) => r.rank === 1) : m.roles).some((t) => t.toLowerCase().includes(q));
        if (!textHit && !roleHit) return null;
      }
      const primary = ranked[0];
      const primaryHit =
        (filters.roleId ? primary?.id === filters.roleId : false) ||
        (filters.categoryId ? primary?.categoryId === filters.categoryId : false) ||
        (q ? roleSearchTerms(m.roles.filter((r) => r.rank === 1)).some((t) => t.toLowerCase().includes(q)) : false);
      return { m, score: primaryHit ? 1 : 0 };
    })
    .filter((x): x is { m: Member; score: number } => x !== null)
    .sort((a, b) => b.score - a.score || a.m.displayName.localeCompare(b.m.displayName));
  return delay(scored.map((x) => x.m));
}

export function getMember(handle: string): Promise<Member | null> {
  return delay(store.byHandle(handle) ?? null);
}

export function getMemberById(id: string): Member | undefined {
  return store.byId(id);
}

/**
 * Save a profile. Like the real server will, this checks who is asking and re-validates
 * every rule (roles, basics, portfolio) instead of trusting the form.
 */
export function updateProfile(viewer: Viewer, memberId: string, input: ProfileWrite): Promise<WriteResult<Member>> {
  const existing = store.byId(memberId);
  if (!existing) return delay({ ok: false, errors: ['Profile not found.'] });
  if (!viewer.member || (viewer.member.id !== memberId && !isSuperAdmin(viewer))) {
    return delay({ ok: false, errors: ['You can only edit your own profile.'] });
  }
  const errors = validateProfileWrite(input);
  const handleTaken = store.all().some((m) => m.handle === input.handle && m.id !== memberId);
  if (handleTaken) errors.push('That handle is taken.');
  if (errors.length) return delay({ ok: false, errors });
  // Portfolio entries for dropped roles are kept (hidden), so merge rather than replace.
  const updated: Member = {
    ...existing,
    displayName: input.displayName.trim(),
    handle: input.handle.trim(),
    pronouns: input.pronouns?.trim() || undefined,
    location: input.location.trim(),
    bio: input.bio.trim(),
    openToCollaborate: input.openToCollaborate,
    roles: [...input.roles].sort((a, b) => a.rank - b.rank),
    portfolio: { ...existing.portfolio, ...input.portfolio },
  };
  store.upsert(updated);
  return delay({ ok: true, value: updated });
}

const palette: [string, string][] = [['#8a6a2c', '#1a1206'], ['#6d5a8a', '#140f1f'], ['#5a6f80', '#0b0b0d'], ['#a0703a', '#1a0f06'], ['#7fae8a', '#16301d']];

/** DEMO sign-up: creates a free Collective member in this browser only. Never grants Lab access. */
export function createMember(input: ProfileWrite): Promise<WriteResult<Member>> {
  const errors = validateProfileWrite(input);
  if (store.all().some((m) => m.handle === input.handle)) errors.push('That handle is taken.');
  if (errors.length) return delay({ ok: false, errors });
  const [from, to] = palette[store.all().length % palette.length]!;
  const member: Member = {
    id: `m-new-${Date.now().toString(36)}`,
    handle: input.handle.trim(),
    displayName: input.displayName.trim(),
    pronouns: input.pronouns?.trim() || undefined,
    location: input.location.trim(),
    bio: input.bio.trim(),
    avatar: { from, to, alt: 'Portrait placeholder' },
    banner: { from: to, to: '#0b0b0d', alt: 'Banner placeholder', angle: 160 },
    roles: [...input.roles].sort((a, b) => a.rank - b.rank),
    platformRole: 'member',
    openToCollaborate: input.openToCollaborate,
    joinedYear: new Date().getFullYear(),
    portfolio: input.portfolio,
    fictional: true,
  };
  store.upsert(member);
  return delay({ ok: true, value: member });
}

export function isHandleAvailable(handle: string, exceptMemberId?: string): boolean {
  return !store.all().some((m) => m.handle === handle && m.id !== exceptMemberId);
}

export function roleLabel(roleId: string): string {
  return getRole(roleId)?.label ?? roleId;
}

export function getEvents(): Promise<CommunityEvent[]> {
  return delay([...seed.events].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
}

export function getProjects(): Promise<ProjectPreview[]> {
  return delay(seed.projects);
}

export function getAdminSummary() {
  return delay({
    members: store.all().length,
    spaces: seed.spaces.length,
    pendingApplications: seed.labApplications.filter((a) => a.status === 'pending').length,
    labMembers: seed.labMemberIds.length,
  });
}
