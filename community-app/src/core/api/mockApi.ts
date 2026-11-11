/**
 * MOCK API: an in-memory stand-in for the Phase 2 backend. Nothing leaves the browser.
 * Each function applies the permission rules before returning data, the way the real
 * server must. Swap this module for a real client behind the same function signatures.
 */
import * as seed from './seed';
import { store } from './store';
import { postStore } from './postStore';
import { membershipStore } from './membershipStore';
import { applicationStore } from './applicationStore';
import { ALLOW_REAPPLY_AFTER_DECLINE, MAX_REVIEW_NOTE, normalizeLabAnswers, validateLabAnswers } from '../lab/applicationSchema';
import { MAX_COMMENT_CHARS, validatePostContent } from '../profile/postSchema';
import { canDiscoverSpace, canParticipateInSpace, canReadPost, isSuperAdmin } from '../permissions';
import { getRole, rankedRoles, roleSearchTerms } from '../taxonomy';
import { validateProfileWrite, type ProfileWrite, type WriteResult } from '../profile/schema';
import type { ApplicationAction, ApplicationStatus, Comment, LabAnswers, LabApplication, CommunityEvent, Member, Post, PostMedia, PostVisibility, ProjectPreview, ReactionKey, Space, Viewer } from '../types';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 180;
const delay = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), LATENCY_MS));

export function buildViewer(memberId: string | null): Viewer {
  const member = memberId ? store.byId(memberId) ?? null : null;
  if (!member) return { member: null, spaceIds: [], labApplication: 'not_applied' };
  const spaceIds = [...membershipStore.spacesOf(member.id)];
  const app = applicationStore.byMember(member.id);
  const labApplication: ApplicationStatus = spaceIds.includes(seed.LAB_SPACE_ID)
    ? 'approved'
    : app?.status ?? 'not_applied';
  return { member, spaceIds, labApplication };
}

/**
 * Never trust a viewer object handed in by a screen: rebuild it from the stores, the way the
 * Phase 2 server will read the signed-in session. A forged Space list or role is ignored.
 */
function trusted(claimed: Viewer): Viewer {
  return buildViewer(claimed.member?.id ?? null);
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

export function getFeed(claimed: Viewer, spaceId?: string): Promise<FeedItem[]> {
  const viewer = trusted(claimed);
  const items = postStore.all()
    .filter((p) => (spaceId ? p.spaceId === spaceId : true))
    .filter((p) => canReadPost(viewer, p))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toFeedItem)
    .filter((x): x is FeedItem => x !== null);
  return delay(items);
}

export function getSpaces(claimed: Viewer): Promise<Space[]> {
  const viewer = trusted(claimed);
  return delay(seed.spaces.filter((s) => canDiscoverSpace(viewer, s)));
}

export interface SpaceDetail {
  space: Space;
  canParticipate: boolean;
  posts: FeedItem[];
}

export async function getSpace(claimed: Viewer, slug: string): Promise<SpaceDetail | null> {
  const viewer = trusted(claimed);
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
export function updateProfile(claimed: Viewer, memberId: string, input: ProfileWrite): Promise<WriteResult<Member>> {
  const viewer = trusted(claimed);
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

export function getAdminSummary(claimed: Viewer) {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  return delay({
    members: store.all().length,
    spaces: seed.spaces.length,
    pendingApplications: applicationStore.all().filter((a) => a.status === 'pending').length,
    labMembers: membershipStore.membersOf(seed.LAB_SPACE_ID).length,
  });
}

// ---------------------------------------------------------------------------------------------
// Sharing (milestone 3). Every write re-checks who is asking and what they may reach.
// ---------------------------------------------------------------------------------------------

/** Spaces the viewer may post into. Indie Film Lab appears only for approved Lab members. */
export function postableSpaces(claimed: Viewer): Space[] {
  const viewer = trusted(claimed);
  return seed.spaces.filter((s) => canParticipateInSpace(viewer, s) && (s.visibility === 'public' || s.visibility === 'members' || viewer.spaceIds.includes(s.id)));
}

export interface NewPost {
  body: string;
  media?: PostMedia;
  /** 'public' | 'members' | a Space id. */
  audience: string;
}

export function createPost(claimed: Viewer, input: NewPost): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to share.'] });
  const errors = validatePostContent(input.body, input.media);
  let visibility: PostVisibility;
  let spaceId: string | undefined;
  if (input.audience === 'public') visibility = { kind: 'public' };
  else if (input.audience === 'members') visibility = { kind: 'members' };
  else {
    const space = seed.spaces.find((s) => s.id === input.audience);
    if (!space || !postableSpaces(viewer).some((s) => s.id === space.id)) {
      errors.push("You can't post in that Space.");
      visibility = { kind: 'members' };
    } else {
      spaceId = space.id;
      // Public Spaces stay readable by everyone; other Spaces keep posts to their members.
      visibility = space.visibility === 'public' ? { kind: 'public' } : space.visibility === 'members' ? { kind: 'members' } : { kind: 'space', spaceId: space.id };
    }
  }
  if (errors.length) return delay({ ok: false, errors });
  const post: Post = {
    id: `p-new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: viewer.member.id,
    spaceId,
    body: input.body.trim(),
    media: input.media,
    visibility,
    createdAt: new Date().toISOString(),
    reactions: { applause: 0, insight: 0, heart: 0 },
    reactedBy: {},
    comments: [],
    demoCreated: true,
  };
  postStore.add(post);
  return delay({ ok: true, value: post });
}

export function addComment(claimed: Viewer, postId: string, body: string): Promise<WriteResult<Comment>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to comment.'] });
  if (!post || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  const text = body.trim();
  if (!text) return delay({ ok: false, errors: ['Write a comment first.'] });
  if (text.length > MAX_COMMENT_CHARS) return delay({ ok: false, errors: [`Comments can be up to ${MAX_COMMENT_CHARS} characters.`] });
  const comment: Comment = { id: `c-new-${Date.now().toString(36)}`, authorId: viewer.member.id, body: text, createdAt: new Date().toISOString() };
  postStore.replace({ ...post, comments: [...post.comments, comment] });
  return delay({ ok: true, value: comment });
}

export function toggleReaction(claimed: Viewer, postId: string, key: ReactionKey): Promise<WriteResult<Post>> {
  const viewer = trusted(claimed);
  const post = postStore.byId(postId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective to react.'] });
  if (!post || !canReadPost(viewer, post)) return delay({ ok: false, errors: ['Post not found.'] });
  const who = post.reactedBy?.[key] ?? [];
  const id = viewer.member.id;
  const nextWho = who.includes(id) ? who.filter((x) => x !== id) : [...who, id];
  const updated: Post = { ...post, reactedBy: { ...post.reactedBy, [key]: nextWho } };
  postStore.replace(updated);
  return delay({ ok: true, value: updated });
}

export function reactionCount(post: Post, key: ReactionKey): number {
  return post.reactions[key] + (post.reactedBy?.[key]?.length ?? 0);
}

export function hasReacted(post: Post, key: ReactionKey, memberId: string | undefined): boolean {
  return Boolean(memberId && post.reactedBy?.[key]?.includes(memberId));
}

// ---------------------------------------------------------------------------------------------
// Spaces (milestone 4): joining, leaving, members and counts.
// ---------------------------------------------------------------------------------------------

export function spaceMemberCount(space: Space): number {
  return Math.max(0, space.memberCount + membershipStore.demoDelta(space.id));
}

export type JoinState = 'joined' | 'can-join' | 'sign-in' | 'apply' | 'invite-only';

/** What the viewer can do about membership in a Space. */
export function joinState(claimed: Viewer, space: Space): JoinState {
  const viewer = trusted(claimed);
  if (viewer.spaceIds.includes(space.id)) return 'joined';
  if (!viewer.member) return space.visibility === 'application' ? 'apply' : 'sign-in';
  if (space.visibility === 'application') return 'apply';
  if (space.visibility === 'private') return 'invite-only';
  return 'can-join';
}

export function joinSpace(claimed: Viewer, spaceId: string): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = seed.spaces.find((s) => s.id === spaceId);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective first. It is free.'] });
  if (!space) return delay({ ok: false, errors: ['Space not found.'] });
  // Application-only and private Spaces can never be joined by the member themselves.
  if (space.visibility === 'application') return delay({ ok: false, errors: ['This Space is application only. Every application is reviewed by hand.'] });
  if (space.visibility === 'private') return delay({ ok: false, errors: ['This Space is invite only.'] });
  membershipStore.add(viewer.member.id, space.id);
  return delay({ ok: true, value: space });
}

export function leaveSpace(claimed: Viewer, spaceId: string): Promise<WriteResult<Space>> {
  const viewer = trusted(claimed);
  const space = seed.spaces.find((s) => s.id === spaceId);
  if (!viewer.member || !space) return delay({ ok: false, errors: ['Space not found.'] });
  if (space.visibility === 'application') return delay({ ok: false, errors: ['To leave Indie Film Lab, contact the Lab administrator.'] });
  membershipStore.remove(viewer.member.id, space.id);
  return delay({ ok: true, value: space });
}

/** Members of a Space, visible only to people who can see inside it. */
export function getSpaceMembers(claimed: Viewer, spaceId: string): Promise<Member[] | null> {
  const viewer = trusted(claimed);
  const space = seed.spaces.find((s) => s.id === spaceId);
  if (!space || !canDiscoverSpace(viewer, space)) return delay(null);
  const insider = viewer.spaceIds.includes(space.id) || isSuperAdmin(viewer);
  if ((space.visibility === 'private' || space.visibility === 'application') && !insider) return delay(null);
  if (space.visibility === 'members' && !viewer.member) return delay(null);
  const members = membershipStore.membersOf(space.id).map((id) => store.byId(id)).filter((m): m is Member => Boolean(m));
  return delay(members.sort((a, b) => a.displayName.localeCompare(b.displayName)));
}

export function getSpaceEvents(spaceId: string): Promise<CommunityEvent[]> {
  return delay(seed.events.filter((e) => e.spaceId === spaceId));
}

// ---------------------------------------------------------------------------------------------
// Indie Film Lab applications (milestone 5). Submitting never grants access. Lab membership is
// added in exactly one place, reviewApplication() with decision 'approve', by a super-admin.
// ---------------------------------------------------------------------------------------------

/** The viewer's own application, or null. Nobody else's application is reachable here. */
export function getMyApplication(claimed: Viewer): Promise<LabApplication | null> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay(null);
  return delay(applicationStore.byMember(viewer.member.id) ?? null);
}

export type ApplyState = 'sign-in' | 'member-already' | 'can-apply' | 'can-resubmit' | 'waiting' | 'declined-final';

/** What the viewer may do on the application screen. */
export function applyState(claimed: Viewer): ApplyState {
  const viewer = trusted(claimed);
  if (!viewer.member) return 'sign-in';
  if (viewer.spaceIds.includes(seed.LAB_SPACE_ID)) return 'member-already';
  const app = applicationStore.byMember(viewer.member.id);
  if (!app) return 'can-apply';
  switch (app.status) {
    case 'more_information_requested': return 'can-resubmit';
    case 'declined': return ALLOW_REAPPLY_AFTER_DECLINE ? 'can-apply' : 'declined-final';
    case 'approved': return 'member-already';
    case 'pending': return 'waiting';
  }
}

let appSeq = 0;

/**
 * Submit or resubmit the viewer's Lab application. The result is always 'pending':
 * this function cannot add Space membership, whatever it is sent.
 */
export function submitApplication(claimed: Viewer, answers: LabAnswers): Promise<WriteResult<LabApplication>> {
  const viewer = trusted(claimed);
  if (!viewer.member) return delay({ ok: false, errors: ['Join the Collective first. It is free.'] });
  const state = applyState(viewer);
  if (state === 'member-already') return delay({ ok: false, errors: ["You're already a Lab member."] });
  if (state === 'waiting') return delay({ ok: false, errors: ['Your application is already with the reviewer.'] });
  if (state === 'declined-final') return delay({ ok: false, errors: ["This application was closed. Re-applying isn't open yet."] });
  const fieldErrors = validateLabAnswers(answers);
  if (Object.keys(fieldErrors).length) return delay({ ok: false, errors: Object.values(fieldErrors) as string[] });

  const now = new Date().toISOString();
  const existing = applicationStore.byMember(viewer.member.id);
  const action: ApplicationAction = existing ? 'resubmitted' : 'submitted';
  const app: LabApplication = {
    id: existing?.id ?? `app-${viewer.member.id}-${Date.now().toString(36)}${++appSeq}`,
    memberId: viewer.member.id,
    status: 'pending',
    answers: normalizeLabAnswers(answers),
    submittedAt: existing?.submittedAt ?? now,
    updatedAt: now,
    reviewerMessage: undefined,
    history: [...(existing?.history ?? []), { at: now, actorId: viewer.member.id, action }],
  };
  applicationStore.upsert(app);
  return delay({ ok: true, value: app });
}

export interface ApplicationWithMember {
  application: LabApplication;
  member: Member;
}

/** The review queue. Applicants' answers are private: super-admin only. */
export function listApplications(claimed: Viewer, status?: LabApplication['status']): Promise<ApplicationWithMember[] | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const rows = applicationStore.all()
    .filter((a) => (status ? a.status === status : true))
    .map((application) => ({ application, member: store.byId(application.memberId) }))
    .filter((r): r is ApplicationWithMember => Boolean(r.member))
    .sort((a, b) => b.application.updatedAt.localeCompare(a.application.updatedAt));
  return delay(rows);
}

export type ReviewDecision = 'approve' | 'decline' | 'request_info';

/**
 * A super-admin's decision on one application. This is the only code path that grants
 * Indie Film Lab membership, and it runs only for an explicit 'approve' by a super-admin.
 */
export function reviewApplication(claimed: Viewer, applicationId: string, decision: ReviewDecision, note = ''): Promise<WriteResult<LabApplication>> {
  const viewer = trusted(claimed);
  if (!viewer.member || !isSuperAdmin(viewer)) return delay({ ok: false, errors: ['Only the community super-admin can review Lab applications.'] });
  const app = applicationStore.byId(applicationId);
  if (!app) return delay({ ok: false, errors: ['Application not found.'] });
  if (app.status === 'approved' || app.status === 'declined') return delay({ ok: false, errors: ['This application already has a decision.'] });
  const text = note.trim();
  if (text.length > MAX_REVIEW_NOTE) return delay({ ok: false, errors: [`Keep the note under ${MAX_REVIEW_NOTE} characters.`] });
  if (decision === 'request_info' && !text) return delay({ ok: false, errors: ['Say what information you need, so the applicant knows what to add.'] });
  if (decision === 'request_info' && app.status !== 'pending') return delay({ ok: false, errors: ['More information has already been requested.'] });

  const now = new Date().toISOString();
  const status: LabApplication['status'] = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : 'more_information_requested';
  const action: ApplicationAction = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : 'info_requested';
  const updated: LabApplication = {
    ...app,
    status,
    updatedAt: now,
    reviewerMessage: decision === 'approve' ? undefined : text || undefined,
    history: [...app.history, { at: now, actorId: viewer.member.id, action, note: text || undefined }],
  };
  applicationStore.upsert(updated);
  if (decision === 'approve') membershipStore.grantFromApproval(app.memberId, seed.LAB_SPACE_ID);
  return delay({ ok: true, value: updated });
}

export interface DecisionLogEntry {
  applicationId: string;
  applicant: Member;
  actor: Member | undefined;
  action: ApplicationAction;
  at: string;
  note?: string;
}

/** Audit trail across all applications, newest first. Super-admin only. */
export function getDecisionLog(claimed: Viewer): Promise<DecisionLogEntry[] | null> {
  const viewer = trusted(claimed);
  if (!isSuperAdmin(viewer)) return delay(null);
  const entries: DecisionLogEntry[] = [];
  for (const app of applicationStore.all()) {
    const applicant = store.byId(app.memberId);
    if (!applicant) continue;
    for (const ev of app.history) entries.push({ applicationId: app.id, applicant, actor: store.byId(ev.actorId), action: ev.action, at: ev.at, note: ev.note });
  }
  return delay(entries.sort((a, b) => b.at.localeCompare(a.at)));
}
