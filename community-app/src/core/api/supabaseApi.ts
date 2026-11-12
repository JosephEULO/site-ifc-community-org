/**
 * The real backend, behind the same function signatures as mockApi.ts. Each function here
 * replaces its mock twin when VITE_BACKEND=supabase (see ./index.ts). The `claimed` viewer is
 * ignored: with Supabase, who you are comes from your signed-in session, and the database's
 * access rules (supabase/migrations) decide everything. Client-side checks below only give
 * friendlier messages; the database checks again.
 *
 * Milestone 1 moves the feed, posting, comments, reactions, editing, moderation, Lab applications
 * and moderator changes. The rest moves in milestones 2 and 3 (see the Phase 2 plan).
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { normalizeRichText, richTextLength } from '../richtext';
import { validatePostContent, MAX_COMMENT_CHARS } from '../profile/postSchema';
import type { WriteResult } from '../profile/schema';
import type { ApplicationAction, Comment, LabAnswers, LabApplication, Member, MockStill, PlatformRole, Post, PostVisibility, ReactionKey, RoleSelection, Space, Viewer } from '../types';
import type * as Mock from './mockApi';
import { supabase } from './supabaseClient';

// Row shapes, as the database returns them ---------------------------------------------------------

interface PictureJson { path?: string; url?: string; focusX?: number; focusY?: number; zoom?: number }
export interface ProfileRow {
  id: string; handle: string; display_name: string; pronouns: string | null; location: string; bio: string;
  avatar: PictureJson | null; banner: PictureJson | null; platform_role: PlatformRole; open_to_collaborate: boolean;
  handle_changed_at: string | null; created_at: string;
  profile_roles?: { role_id: string; rank: 1 | 2 | 3; display_label: string | null }[];
}
export interface SpaceRow {
  id: string; slug: string; name: string; tagline: string; description: string;
  visibility: Space['visibility']; accent: Space['accent']; cover: PictureJson | null; icon: PictureJson | null;
}
export interface CommentRow { id: string; author_id: string; body: string; created_at: string; edited_at: string | null; hidden_at: string | null }
export interface PostRow {
  id: string; author_id: string; space_id: string | null; visibility: 'public' | 'members' | 'space'; body: string;
  media: Post['media'] | null; pinned: boolean; hidden_at: string | null; edited_at: string | null; created_at: string;
  author?: ProfileRow; space?: SpaceRow | null; comments?: CommentRow[]; reactions?: { profile_id: string; kind: ReactionKey }[];
}
interface ApplicationRow {
  id: string; profile_id: string; status: LabApplication['status']; answers: LabAnswers; reviewer_message: string | null;
  submitted_at: string; updated_at: string;
  lab_application_events?: { at: string; actor_id: string | null; action: ApplicationAction; note: string | null }[];
}

// Mapping rows to the app's types ------------------------------------------------------------------

function still(pic: PictureJson | null, alt: string, from = '#2a2118', to = '#0b0b0d'): MockStill {
  return { from, to, alt, src: pic?.url, focusX: pic?.focusX, focusY: pic?.focusY, zoom: pic?.zoom };
}

export function toMember(r: ProfileRow): Member {
  const roles: RoleSelection[] = (r.profile_roles ?? [])
    .map((pr) => ({ roleId: pr.role_id, rank: pr.rank, ...(pr.display_label ? { displayLabel: pr.display_label } : {}) }))
    .sort((a, b) => a.rank - b.rank);
  return {
    id: r.id, handle: r.handle, displayName: r.display_name, pronouns: r.pronouns ?? undefined, location: r.location, bio: r.bio,
    avatar: still(r.avatar, r.display_name), banner: still(r.banner, `${r.display_name}'s banner`), roles,
    platformRole: r.platform_role, openToCollaborate: r.open_to_collaborate, joinedYear: new Date(r.created_at).getFullYear(),
    portfolio: {}, fictional: false, handleChangedAt: r.handle_changed_at ?? undefined,
  };
}

export function toSpace(r: SpaceRow): Space {
  return {
    id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility,
    cover: still(r.cover, r.name), icon: r.icon ? still(r.icon, r.name) : undefined, memberCount: 0, accent: r.accent,
  };
}

export function toComment(r: CommentRow): Comment {
  return { id: r.id, authorId: r.author_id, body: r.body, createdAt: r.created_at, editedAt: r.edited_at ?? undefined, hiddenAt: r.hidden_at ?? undefined };
}

export function toPost(r: PostRow): Post {
  const visibility: PostVisibility = r.visibility === 'space' ? { kind: 'space', spaceId: r.space_id! } : { kind: r.visibility };
  const reactedBy: Partial<Record<ReactionKey, string[]>> = {};
  for (const x of r.reactions ?? []) (reactedBy[x.kind] ??= []).push(x.profile_id);
  return {
    id: r.id, authorId: r.author_id, spaceId: r.space_id ?? undefined, body: r.body, media: r.media ?? undefined, visibility,
    createdAt: r.created_at, reactions: { applause: 0, insight: 0, heart: 0 }, reactedBy,
    comments: (r.comments ?? []).map(toComment).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    editedAt: r.edited_at ?? undefined, hiddenAt: r.hidden_at ?? undefined, pinned: r.pinned || undefined,
  };
}

function toApplication(r: ApplicationRow): LabApplication {
  return {
    id: r.id, memberId: r.profile_id, status: r.status, answers: r.answers, submittedAt: r.submitted_at, updatedAt: r.updated_at,
    reviewerMessage: r.reviewer_message ?? undefined,
    history: (r.lab_application_events ?? []).map((e) => ({ at: e.at, actorId: e.actor_id ?? '', action: e.action, note: e.note ?? undefined }))
      .sort((a, b) => a.at.localeCompare(b.at)),
  };
}

// Results ------------------------------------------------------------------------------------------

/** A database refusal, worded for people. Messages our own functions raise are already plain. */
export function friendly(error: PostgrestError | null): string {
  if (!error) return 'Something went wrong.';
  if (/row-level security/i.test(error.message)) return "You can't do that here.";
  return error.message;
}

const fail = <T>(error: PostgrestError | null | string): WriteResult<T> => ({ ok: false, errors: [typeof error === 'string' ? error : friendly(error)] });

const POST_SELECT = '*, author:profiles!posts_author_id_fkey(*, profile_roles(*)), space:spaces(*), comments(*), reactions(profile_id, kind)';

async function loadPost(id: string): Promise<WriteResult<Post>> {
  const { data, error } = await supabase().from('posts').select(POST_SELECT).eq('id', id).single<PostRow>();
  return error || !data ? fail(error) : { ok: true, value: toPost(data) };
}

// The functions that have moved ------------------------------------------------------------------

export const getFeed: typeof Mock.getFeed = async (_claimed: Viewer, spaceId?: string) => {
  let query = supabase().from('posts').select(POST_SELECT).order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(50);
  if (spaceId) query = query.eq('space_id', spaceId);
  const { data, error } = await query.returns<PostRow[]>();
  if (error) throw new Error(friendly(error));
  return (data ?? []).filter((r) => r.author).map((r) => ({ post: toPost(r), author: toMember(r.author!), space: r.space ? toSpace(r.space) : undefined }));
};

export const createPost: typeof Mock.createPost = async (_claimed, input) => {
  const body = normalizeRichText(input.body);
  const problems = validatePostContent(body, input.media);
  if (problems.length) return { ok: false, errors: problems };
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective to share.');
  let spaceId: string | null = null;
  let visibility: PostRow['visibility'] = input.audience === 'public' ? 'public' : 'members';
  if (input.audience !== 'public' && input.audience !== 'members') {
    const { data: space } = await supabase().from('spaces').select('id, visibility').eq('id', input.audience).single<{ id: string; visibility: Space['visibility'] }>();
    if (!space) return fail("You can't post in that Space.");
    spaceId = space.id;
    visibility = space.visibility === 'public' ? 'public' : space.visibility === 'members' ? 'members' : 'space';
  }
  const { data, error } = await supabase().from('posts')
    .insert({ author_id: auth.user.id, space_id: spaceId, visibility, body, media: input.media ?? null })
    .select('id').single<{ id: string }>();
  return error || !data ? fail(error) : loadPost(data.id);
};

export const addComment: typeof Mock.addComment = async (_claimed, postId, body) => {
  const text = normalizeRichText(body);
  if (!richTextLength(text)) return fail('Write a comment first.');
  if (richTextLength(text) > MAX_COMMENT_CHARS) return fail(`Comments can be up to ${MAX_COMMENT_CHARS} characters.`);
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective to comment.');
  const { data, error } = await supabase().from('comments').insert({ post_id: postId, author_id: auth.user.id, body: text }).select('*').single<CommentRow>();
  return error || !data ? fail(error) : { ok: true, value: toComment(data) };
};

export const toggleReaction: typeof Mock.toggleReaction = async (_claimed, postId, key) => {
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective to react.');
  const mine = { post_id: postId, profile_id: auth.user.id, kind: key };
  const { data: existing } = await supabase().from('reactions').select('kind').match(mine);
  const { error } = existing?.length
    ? await supabase().from('reactions').delete().match(mine)
    : await supabase().from('reactions').insert(mine);
  return error ? fail(error) : loadPost(postId);
};

/** An update that the access rules quietly filtered out changes no rows: say so plainly. */
async function updateOne<T>(table: 'posts' | 'comments', id: string, change: Record<string, unknown>, map: (row: never) => T, refused: string): Promise<WriteResult<T>> {
  const { data, error } = await supabase().from(table).update(change).eq('id', id).select('*');
  if (error) return fail(error);
  if (!data?.length) return fail(refused);
  return { ok: true, value: map(data[0] as never) };
}

export const editPost: typeof Mock.editPost = async (_claimed, postId, body) => {
  const text = normalizeRichText(body);
  const result = await updateOne('posts', postId, { body: text }, (r: PostRow) => r.id, 'You can only edit your own posts.');
  return result.ok ? loadPost(postId) : result;
};

export const editComment: typeof Mock.editComment = async (_claimed, _postId, commentId, body) =>
  updateOne('comments', commentId, { body: normalizeRichText(body) }, toComment, 'You can only edit your own comments.');

export const setPostHidden: typeof Mock.setPostHidden = async (_claimed, postId, hidden) => {
  const change = hidden ? { hidden_at: new Date().toISOString(), pinned: false } : { hidden_at: null };
  const result = await updateOne('posts', postId, change, (r: PostRow) => r.id, 'Only moderators and the super-admin can do that.');
  return result.ok ? loadPost(postId) : result;
};

export const setPostPinned: typeof Mock.setPostPinned = async (_claimed, postId, pinned) => {
  const result = await updateOne('posts', postId, { pinned }, (r: PostRow) => r.id, 'Only moderators and the super-admin can do that.');
  return result.ok ? loadPost(postId) : result;
};

export const setCommentHidden: typeof Mock.setCommentHidden = async (_claimed, _postId, commentId, hidden) =>
  updateOne('comments', commentId, { hidden_at: hidden ? new Date().toISOString() : null }, toComment, 'Only moderators and the super-admin can do that.');

const APP_SELECT = '*, lab_application_events(at, actor_id, action, note)';

async function loadApplication(id: string): Promise<WriteResult<LabApplication>> {
  const { data, error } = await supabase().from('lab_applications').select(APP_SELECT).eq('id', id).single<ApplicationRow>();
  return error || !data ? fail(error) : { ok: true, value: toApplication(data) };
}

export const submitApplication: typeof Mock.submitApplication = async (_claimed, answers) => {
  const { data, error } = await supabase().rpc('submit_lab_application', { answers }).single<{ id: string }>();
  return error || !data ? fail(error) : loadApplication(data.id);
};

/** Only the super-admin's explicit decision changes an application; the database refuses anyone else. */
export const reviewApplication: typeof Mock.reviewApplication = async (_claimed, applicationId, decision, note = '') => {
  const { error } = await supabase().rpc('review_lab_application', { application: applicationId, decision, note });
  return error ? fail(error) : loadApplication(applicationId);
};

export const setModerator: typeof Mock.setModerator = async (_claimed, memberId, on) => {
  const { data, error } = await supabase().rpc('set_moderator', { profile: memberId, make: on }).single<ProfileRow>();
  return error || !data ? fail(error) : { ok: true, value: toMember({ ...data, profile_roles: [] }) };
};
