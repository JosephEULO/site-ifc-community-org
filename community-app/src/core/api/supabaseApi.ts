/**
 * The real backend, behind the same function signatures as mockApi.ts. Each function here
 * replaces its mock twin when VITE_BACKEND=supabase (see ./index.ts). The `claimed` viewer is
 * ignored: with Supabase, who you are comes from your signed-in session, and the database's
 * access rules (supabase/migrations) decide everything. Client-side checks below only give
 * friendlier messages; the database checks again.
 *
 * Milestone 1 moves the feed, posting, comments, reactions, editing, moderation, Lab applications
 * and moderator changes. Milestone 2 adds sign-up, sign-in, password reset, Google and Facebook,
 * sessions, profile saves, handle changes, onboarding steps, settings, data export and account
 * deletion. The rest moves in milestone 3 onwards (see the Phase 2 plan).
 */
import { layoutProblems, normalizeLayout } from '@/core/profile/layout';
import { cardOrderProblems, normalizeCardOrder, type CardOrder } from '@/core/profile/cardOrder';
import { normalizeSkills, skillProblems } from '@/core/profile/skills';
import { cleanLinks, type FoundCredit, type ProfileLink } from '../profile/links';
import type { AuthError, PostgrestError, User } from '@supabase/supabase-js';
import { emailSchema, issues, onboardingProgress, passwordProblems, signUpSchema, type AccountSession, type OnboardingData, type OnboardingProgress, type OnboardingStep, type PictureInput, type SignInMethod } from '../auth/account';
import { DEFAULT_SETTINGS, settingsProblems, type MemberSettings } from '../settings/settingsStore';
import { DEFAULT_ACCENT, isAccent } from '../settings/accentColors';
import { normalizeRichText, richTextLength } from '../richtext';
import { validatePostContent, MAX_COMMENT_CHARS } from '../profile/postSchema';
import type { WriteResult } from '../profile/schema';
import type { MemberAvailability } from '../types';
import type { AppNotification, ApplicationAction, Comment, InvitePreview, LabAnswers, LabEmail, LabApplication, Member, MockStill, ModerationItem, NotificationKind, PlatformRole, Post, PostTag, PostVisibility, ReactionKey, RoleSelection, Space, SpaceInvite, Viewer } from '../types';
import { canParticipateInSpace } from '../permissions';
import { inviteProblems, reportProblems } from '../moderation/reports';
import { checkAbout, HAS_PICTURE_OVER_BANNER, type PageOwner } from '../about';
import { embedFromUrl, supportedEmbedSites } from '../richtext';
import { t } from '@/core/i18n';
import { createMockUploadAdapter, kindOf, type UploadAdapter, type UploadTarget } from '../media/upload';
import { mediaConfig, pictureUrl, picturePath, signWithWorker } from '../media/provider';
import { createR2UploadAdapter } from '../media/r2Upload';
import { SignedUrlCache } from '../media/signedUrls';
import { createCloudflareStreamAdapter, streamUploadAdapter, type FunctionsClient, type StreamAdapter } from '../media/stream';
import { createSupabaseUploadAdapter, type StorageClient } from '../media/supabaseUpload';
import * as mockApi from './mockApi';
import type * as Mock from './mockApi';
const { FEED_PAGE } = mockApi;
import { signUpAcceptanceMetadata } from '../legal';
import { supabase } from './supabaseClient';
import { normalizeLook, type BannerBadgeId, type BannerBadges } from '../profileBanner/types';
import { isBadgeId } from '../badges/types';
import { RESEND_NOT_CONNECTED } from '../email/labEmails';
import { currentServiceConfig, ensureHumanPass, HUMAN_CHECK_FIRST, HUMAN_CHECK_RELOAD, isHumanCheckError, setHumanPass, takeHumanToken } from '../services';

// Row shapes, as the database returns them ---------------------------------------------------------

export interface PictureJson { path?: string; url?: string; focusX?: number; focusY?: number; zoom?: number }
export interface ProfileRow {
  id: string; handle: string; display_name: string; pronouns: string | null; title?: string | null; location: string; bio: string;
  avatar: PictureJson | null; banner: PictureJson | null; platform_role: PlatformRole; open_to_collaborate: boolean;
  handle_changed_at: string | null; created_at: string; show_avatar?: boolean; is_ai?: boolean; ai_tag?: boolean; is_demo?: boolean;
  /** The Cloudflare data service only: the member moderates a Room. */
  moderates_room?: boolean;
  /** The Cloudflare data service only (profile banner v2, migration 0038). */
  member_since_year?: number | null;
  banner_look?: unknown; banner_badges?: { featured: string | null; all: string[] } | null;
  links?: ProfileLink[];
  layout?: unknown;
  card_order?: unknown;
  skills?: unknown;
  verified?: boolean; availability?: MemberAvailability | null; active_score?: number;
  /** The Cloudflare data service only: a Founding Member, while the founding_member_badge switch is on. */
  founding_member?: boolean;
  portfolio?: Record<string, { id: string; values: Record<string, string> }[]>;
  profile_roles?: { role_id: string; rank: 1 | 2 | 3; display_label: string | null }[];
}
/** What signed-out visitors may read of any profile (20261112100800_profile_visibility.sql). */
export type ProfileCardRow = Pick<ProfileRow, 'id' | 'handle' | 'display_name' | 'avatar' | 'platform_role' | 'profile_roles'> & Partial<ProfileRow>;
export interface SpaceRow {
  id: string; slug: string; name: string; tagline: string; description: string;
  visibility: Space['visibility']; accent: Space['accent']; cover: PictureJson | null; icon: PictureJson | null;
  kind?: 'group' | 'lounge' | 'lab'; banner_shade?: number; show_avatar?: boolean;
  space_moderators?: { profile_id: string }[];
  space_modules?: { module_id: keyof NonNullable<Space['modules']>; enabled: boolean }[];
  space_members?: { count: number }[];
  /** Room features (Cloudflare only, migration 0025). */
  welcome_body?: string | null; job_departments?: string | string[] | null;
  /** Green Rooms (Cloudflare only, migration 0049): whose room it is, and their name. */
  green_room_of?: string | null; green_room_host_name?: string | null;
}
export interface MentionRow { profile_id: string; comment_id: string | null; removed_at: string | null; profile?: { handle: string } | null }
export interface CommentRow { id: string; author_id: string; body: string; created_at: string; edited_at: string | null; hidden_at: string | null; author?: ProfileCardRow | null; reactions?: { profile_id: string; kind: ReactionKey }[] }
export interface PostRow {
  id: string; author_id: string; space_id: string | null; visibility: 'public' | 'members' | 'space'; body: string;
  media: Post['media'] | null; pinned: boolean; hidden_at: string | null; edited_at: string | null; created_at: string;
  author?: ProfileCardRow; space?: SpaceRow | null; comments?: CommentRow[]; reactions?: { profile_id: string; kind: ReactionKey }[];
  mentions?: MentionRow[];
  everyone_mentions?: { comment_id: string | null }[];
  kind?: 'post' | 'poll' | 'question' | 'discussion'; title?: string | null;
}
interface ApplicationEventRow {
  id: number; at: string; actor_id: string | null; action: ApplicationAction; note: string | null;
  from_status: LabApplication['status'] | null; to_status: LabApplication['status'] | null;
  actor?: { display_name: string } | null;
  /** Super Admins only (row-level security); empty for the applicant. One-to-one, so an object or a list. */
  lab_application_notes?: { note: string } | { note: string }[] | null;
}
interface ApplicationRow {
  id: string; profile_id: string; status: LabApplication['status']; answers: LabAnswers; reviewer_message: string | null;
  submitted_at: string; updated_at: string; invited_by?: string | null;
  inviter?: { id: string; display_name: string } | null;
  lab_application_events?: ApplicationEventRow[];
  applicant?: ProfileRow | null;
}

// Mapping rows to the app's types ------------------------------------------------------------------

/** The banner's badges as the data service sent them: only known badge ids, the featured one among them. */
function bannerBadgesOf(raw: { featured: string | null; all: string[] }): BannerBadges {
  const all = (Array.isArray(raw.all) ? raw.all : []).filter((id): id is BannerBadgeId => id === 'ambassador' || isBadgeId(id));
  return { featured: raw.featured && (all as string[]).includes(raw.featured) ? (raw.featured as BannerBadgeId) : all[0] ?? null, all };
}

/** The project's public address (only the URL and anon key ever reach the browser). */
const supabaseUrl = () => (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';

/** A stored picture: an outside https address, or a path in the public pictures bucket (milestone 4). */
export function pictureSrc(pic: PictureJson | null | undefined): string | undefined {
  if (pic?.url) return pic.url;
  return pic?.path ? pictureUrl(mediaConfig(), pic.path) || undefined : undefined;
}

export function still(pic: PictureJson | null, alt: string, from = '#2a2118', to = '#0b0b0d'): MockStill {
  return { from, to, alt, src: pictureSrc(pic), focusX: pic?.focusX, focusY: pic?.focusY, zoom: pic?.zoom };
}

/** A profile row, or just its card (visitors, the feed): fields the row doesn't carry come out empty. */
export function toMember(r: ProfileRow | ProfileCardRow): Member {
  const roles: RoleSelection[] = (r.profile_roles ?? [])
    .map((pr) => ({ roleId: pr.role_id, rank: pr.rank, ...(pr.display_label ? { displayLabel: pr.display_label } : {}) }))
    .sort((a, b) => a.rank - b.rank);
  return {
    id: r.id, handle: r.handle, displayName: r.display_name, pronouns: r.pronouns ?? undefined, ...(r.title ? { title: r.title } : {}), location: r.location ?? '', bio: r.bio ?? '',
    avatar: still(r.avatar, r.display_name), banner: still(r.banner ?? null, `${r.display_name}'s banner`), roles,
    platformRole: r.platform_role, openToCollaborate: r.open_to_collaborate ?? false, joinedYear: r.created_at ? new Date(r.created_at).getFullYear() : 0,
    portfolio: r.portfolio ?? {}, fictional: false, handleChangedAt: r.handle_changed_at ?? undefined,
    ...(r.show_avatar === false ? { showAvatar: false } : {}),
    ...('moderates_room' in r && r.moderates_room ? { moderatesRoom: true } : {}),
    ...(Array.isArray(r.links) && r.links.length ? { links: r.links } : {}),
    ...(r.layout && typeof r.layout === 'object' && Object.keys(r.layout).length ? { layout: normalizeLayout(r.layout) } : {}),
    ...(r.card_order && typeof r.card_order === 'object' && Object.keys(r.card_order).length ? { cardOrder: normalizeCardOrder(r.card_order) } : {}),
    ...(Array.isArray(r.skills) && r.skills.length ? { skills: normalizeSkills(r.skills) } : {}),
    ...(r.is_ai ? { isAi: true, ...(r.ai_tag === false ? { aiTagOff: true } : {}) } : {}),
    ...(r.is_demo ? { isDemo: true } : {}),
    ...(r.verified ? { verified: true } : {}),
    ...(r.founding_member === true ? { foundingMember: true } : {}),
    ...(r.availability ? { availability: r.availability } : {}),
    ...(typeof r.active_score === 'number' ? { activeScore: r.active_score } : {}),
    ...(typeof r.member_since_year === 'number' ? { memberSinceYear: r.member_since_year } : {}),
    ...('banner_look' in r && r.banner_look ? { bannerLook: normalizeLook(r.banner_look) } : {}),
    ...('banner_badges' in r && r.banner_badges ? { bannerBadges: bannerBadgesOf(r.banner_badges) } : {}),
  };
}

export function toSpace(r: SpaceRow): Space {
  const modules: Space['modules'] = {};
  for (const m of r.space_modules ?? []) modules[m.module_id] = m.enabled;
  return {
    id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility,
    cover: { ...still(r.cover, r.name), ...(r.banner_shade === undefined ? {} : { shade: r.banner_shade }) },
    icon: r.icon ? still(r.icon, r.name) : undefined, memberCount: r.space_members?.[0]?.count ?? 0, accent: r.accent,
    moderatorIds: (r.space_moderators ?? []).map((m) => m.profile_id), modules,
    ...(r.show_avatar === false ? { showAvatar: false } : {}),
    ...(r.welcome_body !== undefined ? { welcomeBody: r.welcome_body } : {}),
    ...(r.job_departments !== undefined ? { jobDepartments: departmentList(r.job_departments) } : {}),
    ...(r.green_room_of ? { greenRoom: { hostId: r.green_room_of, hostName: r.green_room_host_name ?? '' } } : {}),
  };
}

/** A Room's job departments as the data service keeps them (a JSON list), or none. */
function departmentList(v: string | string[] | null | undefined): string[] {
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string');
  if (!v) return [];
  try { const parsed: unknown = JSON.parse(v); return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}

/** Tags as the database keeps them: only these @handles link to a profile. */
export function toTags(rows: MentionRow[] | undefined): PostTag[] {
  return (rows ?? []).filter((m) => m.profile?.handle).map((m) => ({
    memberId: m.profile_id, handle: m.profile!.handle, ...(m.comment_id ? { commentId: m.comment_id } : {}), ...(m.removed_at ? { removed: true } : {}),
  }));
}

/** Reaction rows grouped by kind, as reactedBy. */
function byKind(rows: { profile_id: string; kind: ReactionKey }[]): Partial<Record<ReactionKey, string[]>> {
  const out: Partial<Record<ReactionKey, string[]>> = {};
  for (const x of rows) (out[x.kind] ??= []).push(x.profile_id);
  return out;
}

export function toComment(r: CommentRow): Comment {
  return {
    id: r.id, authorId: r.author_id, body: r.body, createdAt: r.created_at, editedAt: r.edited_at ?? undefined, hiddenAt: r.hidden_at ?? undefined,
    ...(r.author ? { author: toMember(r.author) } : {}), ...(r.reactions ? { reactedBy: byKind(r.reactions) } : {}),
  };
}

export function toPost(r: PostRow): Post {
  const visibility: PostVisibility = r.visibility === 'space' ? { kind: 'space', spaceId: r.space_id! } : { kind: r.visibility };
  const reactedBy: Partial<Record<ReactionKey, string[]>> = {};
  for (const x of r.reactions ?? []) (reactedBy[x.kind] ??= []).push(x.profile_id);
  return {
    id: r.id, authorId: r.author_id, spaceId: r.space_id ?? undefined, body: r.body, media: r.media ?? undefined, visibility,
    createdAt: r.created_at, reactions: { applause: 0, insight: 0, heart: 0 }, reactedBy,
    comments: (r.comments ?? []).map(toComment).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    editedAt: r.edited_at ?? undefined, hiddenAt: r.hidden_at ?? undefined, pinned: r.pinned || undefined, tags: toTags(r.mentions),
    ...(r.everyone_mentions?.length ? { everyone: r.everyone_mentions.map((e) => e.comment_id ?? 'post') } : {}),
    ...(r.kind && r.kind !== 'post' ? { kind: r.kind } : {}), ...(r.title ? { title: r.title } : {}),
  };
}

export function toApplication(r: ApplicationRow): LabApplication {
  const internal = (e: ApplicationEventRow) => {
    const n = Array.isArray(e.lab_application_notes) ? e.lab_application_notes[0] : e.lab_application_notes;
    return n?.note;
  };
  return {
    id: r.id, memberId: r.profile_id, status: r.status, answers: r.answers, submittedAt: r.submitted_at, updatedAt: r.updated_at,
    reviewerMessage: r.reviewer_message ?? undefined,
    history: [...(r.lab_application_events ?? [])].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id).map((e) => ({
      at: e.at, actorId: e.actor_id ?? '', action: e.action,
      ...(e.actor ? { actorName: e.actor.display_name } : {}),
      ...(e.note ? { note: e.note } : {}),
      ...(internal(e) ? { internalNote: internal(e) } : {}),
      ...(e.to_status ? { fromStatus: e.from_status, toStatus: e.to_status } : {}),
    })),
    ...(r.inviter ? { invitedBy: { id: r.inviter.id, displayName: r.inviter.display_name } } : {}),
  };
}

// Results ------------------------------------------------------------------------------------------

/** A database refusal, worded for people. Messages our own functions raise are already plain. */
export function friendly(error: PostgrestError | null): string {
  if (!error) return 'Something went wrong.';
  if (/row-level security/i.test(error.message)) return "You can't do that here.";
  if (error.code === '23505' && /handle/.test(error.message)) return 'That handle is taken.';
  return error.message;
}

/** Our database functions list several problems one per line; the screens show them as a list. */
const fail = <T>(error: PostgrestError | null | string): WriteResult<T> =>
  ({ ok: false, errors: (typeof error === 'string' ? error : friendly(error)).split('\n').filter(Boolean) });

// Authors come as cards (name, handle, picture, roles): all a post shows, and all a signed-out
// visitor may read of a members-only profile (20261112100800_profile_visibility.sql).
const AUTHOR_CARD = 'id, handle, display_name, avatar, platform_role, is_ai, ai_tag, profile_roles(*)';
const SPACE_SELECT = '*, space_moderators(profile_id), space_modules(module_id, enabled)';
// comments!comments_post_id_fkey: a post's comments. Naming the link matters since posts.best_answer_id also links posts and
// comments (Q&A discussions); without it the database can't tell which is meant and refuses the whole feed.
export const POST_SELECT = `*, author:profiles!posts_author_id_fkey(${AUTHOR_CARD}), space:spaces(${SPACE_SELECT}), comments!comments_post_id_fkey(*, author:profiles!comments_author_id_fkey(${AUTHOR_CARD})), reactions(profile_id, kind), mentions(profile_id, comment_id, removed_at, profile:profiles!mentions_profile_id_fkey(handle)), everyone_mentions(comment_id)`;

async function loadPost(id: string): Promise<WriteResult<Post>> {
  const { data, error } = await supabase().from('posts').select(POST_SELECT).eq('id', id).single<PostRow>();
  return error || !data ? fail(error) : { ok: true, value: toPost(data) };
}

// The functions that have moved ------------------------------------------------------------------

export const getOlderPosts: typeof Mock.getOlderPosts = async (_claimed, spaceId, cursor) => {
  // Keyset on (created_at, id), so posts that share a timestamp aren't skipped (batch 5, L1).
  const at = `"${cursor.at}"`;
  let query = supabase().from('posts').select(POST_SELECT).eq('pinned', false)
    .or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${cursor.id})`)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(FEED_PAGE);
  if (spaceId) query = query.eq('space_id', spaceId);
  const { data, error } = await query.returns<PostRow[]>();
  if (error) throw new Error(friendly(error));
  const rows = data ?? [];
  const last = rows.at(-1);
  return {
    items: rows.filter((r) => r.author).map((r) => ({ post: toPost(r), author: toMember(r.author!), space: r.space ? toSpace(r.space) : undefined })),
    // Counted on the rows the database sent, before any without an author drop out (batch 5, L2).
    more: rows.length >= FEED_PAGE,
    next: last ? { at: last.created_at, id: last.id } : null,
  };
};

export const getFeed: typeof Mock.getFeed = async (_claimed: Viewer, spaceId?: string) => {
  let query = supabase().from('posts').select(POST_SELECT).order('pinned', { ascending: false }).order('created_at', { ascending: false })
    .order('id', { ascending: false }).limit(FEED_PAGE);
  if (spaceId) query = query.eq('space_id', spaceId);
  const { data, error } = await query.returns<PostRow[]>();
  if (error) throw new Error(friendly(error));
  const rows = data ?? [];
  return mockApi.withRowCount(rows.filter((r) => r.author).map((r) => ({ post: toPost(r), author: toMember(r.author!), space: r.space ? toSpace(r.space) : undefined })), rows.length);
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
    if (!space) return fail("You can't post in that Room.");
    spaceId = space.id;
    visibility = space.visibility === 'public' ? 'public' : space.visibility === 'members' ? 'members' : 'space';
  }
  const human = await ensureHumanPass('post');
  if (human) return fail(human);
  const { data, error } = await supabase().from('posts')
    .insert({ author_id: auth.user.id, space_id: spaceId, visibility, body, media: input.media ?? null })
    .select('id').single<{ id: string }>();
  if (error && isHumanCheckError(error.message)) { setHumanPass(null); return fail(HUMAN_CHECK_FIRST); }
  return error || !data ? fail(error) : loadPost(data.id);
};

export const addComment: typeof Mock.addComment = async (_claimed, postId, body) => {
  const text = normalizeRichText(body);
  if (!richTextLength(text)) return fail('Write a comment first.');
  if (richTextLength(text) > MAX_COMMENT_CHARS) return fail(`Comments can be up to ${MAX_COMMENT_CHARS} characters.`);
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective to comment.');
  const human = await ensureHumanPass('comment');
  if (human) return fail(human);
  const { data, error } = await supabase().from('comments').insert({ post_id: postId, author_id: auth.user.id, body: text }).select(`*, author:profiles!comments_author_id_fkey(${AUTHOR_CARD})`).single<CommentRow>();
  if (error && isHumanCheckError(error.message)) { setHumanPass(null); return fail(HUMAN_CHECK_FIRST); }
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

/** Reactions on comments live only on the Cloudflare data service (no new Supabase tables during the move). */
export const toggleCommentReaction: typeof Mock.toggleCommentReaction = async () => fail('Reactions on comments need the Cloudflare data service.');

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

// Indie Film Lab (milestone 5). The database decides everything (20261112101900_lab_for_real.sql): only the
// Super Admin's approval adds a Lab member, and the applicant reads their own application and history, never
// the internal notes or the email outbox.

const APP_EVENTS = 'lab_application_events(id, at, actor_id, action, note, from_status, to_status, actor:profiles!lab_application_events_actor_id_fkey(display_name), lab_application_notes(note))';
const APP_SELECT = `id, profile_id, status, answers, reviewer_message, submitted_at, updated_at, invited_by, inviter:profiles!lab_applications_invited_by_fkey(id, display_name), ${APP_EVENTS}`;

async function loadApplication(id: string): Promise<WriteResult<LabApplication>> {
  const { data, error } = await supabase().from('lab_applications').select(APP_SELECT).eq('id', id).single<ApplicationRow>();
  return error || !data ? fail(error) : { ok: true, value: toApplication(data) };
}

export const getMyApplication: typeof Mock.getMyApplication = async (claimed) => {
  if (!claimed.member) return null;
  const { data } = await supabase().from('lab_applications').select(APP_SELECT).eq('profile_id', claimed.member.id).maybeSingle<ApplicationRow>();
  return data ? toApplication(data) : null;
};

export const getApplyState: typeof Mock.getApplyState = async (claimed) => {
  if (!claimed.member) return 'sign-in';
  const [mine, module] = await Promise.all([
    supabase().from('lab_applications').select('status').eq('profile_id', claimed.member.id).maybeSingle<{ status: LabApplication['status'] }>(),
    supabase().from('community_modules').select('enabled').eq('id', 'lab_applications').maybeSingle<{ enabled: boolean }>(),
  ]);
  return mockApi.applyStateFor(claimed, mine.data?.status ?? null, module.data?.enabled ?? true);
};

export const submitApplication: typeof Mock.submitApplication = async (_claimed, answers, invite) => {
  const { data, error } = await supabase().rpc('submit_lab_application', { answers, ...(invite ? { invite } : {}) }).single<{ id: string }>();
  return error || !data ? fail(error) : loadApplication(data.id);
};

/** Only the super-admin's explicit decision changes an application; the database refuses anyone else. */
export const reviewApplication: typeof Mock.reviewApplication = async (_claimed, applicationId, decision, note = '', internalNote = '') => {
  const { error } = await supabase().rpc('review_lab_application', { application: applicationId, decision, note, internal_note: internalNote });
  return error ? fail(error) : loadApplication(applicationId);
};

/** The review queue, for the Super Admin (everyone else gets nothing back from the database). */
export const listApplications: typeof Mock.listApplications = async (claimed, status) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  let query = supabase().from('lab_applications').select(`${APP_SELECT}, applicant:profiles!lab_applications_profile_id_fkey(${PROFILE_SELECT})`);
  if (status) query = query.eq('status', status);
  const { data, error } = await query.order('updated_at', { ascending: false }).returns<ApplicationRow[]>();
  if (error) return null;
  const rows = (data ?? []).filter((r) => r.applicant);
  const located = new Map((await withLocations(rows.map((r) => r.applicant!))).map((p) => [p.id, p]));
  return rows.map((r) => ({ application: toApplication(r), member: toMember(located.get(r.applicant!.id) ?? r.applicant!) }));
};

export const getDecisionLog: typeof Mock.getDecisionLog = async (claimed) => {
  const rows = await listApplications(claimed);
  if (!rows) return null;
  return rows.flatMap(({ application, member }) => application.history.map((ev) => ({
    applicationId: application.id, applicant: member, actor: undefined, action: ev.action, at: ev.at, note: ev.note,
    internalNote: ev.internalNote, fromStatus: ev.fromStatus, toStatus: ev.toStatus,
  }))).sort((a, b) => b.at.localeCompare(a.at));
};

/** Not connected yet: Resend. The database queues every Lab email; nothing is sent. */
export const getEmailDelivery: typeof Mock.getEmailDelivery = () => ({ connected: false, label: `${RESEND_NOT_CONNECTED}. These emails wait in the outbox; nothing has been sent.` });

interface EmailRow {
  id: number; template: LabEmail['template']; application_id: string | null; data: LabEmail['data']; status: LabEmail['status'];
  created_at: string; sent_at: string | null; recipient: { id: string; display_name: string } | null;
}

export const getLabEmails: typeof Mock.getLabEmails = async (claimed, applicationId) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  let query = supabase().from('email_outbox').select('id, template, application_id, data, status, created_at, sent_at, recipient:profiles!email_outbox_profile_id_fkey(id, display_name)');
  if (applicationId) query = query.eq('application_id', applicationId);
  const { data, error } = await query.order('id', { ascending: false }).returns<EmailRow[]>();
  if (error) return null;
  return (data ?? []).map((r) => ({
    id: String(r.id), template: r.template, applicationId: r.application_id, data: r.data ?? {}, status: r.status, createdAt: r.created_at,
    ...(r.sent_at ? { sentAt: r.sent_at } : {}),
    recipient: { id: r.recipient?.id ?? '', displayName: r.recipient?.display_name ?? 'Deleted member' },
  }));
};

export const setModerator: typeof Mock.setModerator = async (_claimed, memberId, on) => {
  const { data, error } = await supabase().rpc('set_moderator', { profile: memberId, make: on }).single<ProfileRow>();
  return error || !data ? fail(error) : { ok: true, value: toMember({ ...data, profile_roles: [] }) };
};

// Milestone 2: accounts and onboarding ------------------------------------------------------------

/** Every profiles column but location, which file 46 locks: each person's location comes from withLocations(). */
export const PROFILE_COLUMNS = 'id, handle, display_name, pronouns, bio, avatar, banner, platform_role, tier, open_to_collaborate, '
  + 'handle_changed_at, created_at, onboarding_done, onboarding_skipped, onboarding_finished_at, deleted_at, show_avatar, is_ai, '
  + 'trashed_at, trashed_by, ai_tag, links, portfolio, layout, skills, availability, is_demo';
export const PROFILE_SELECT = `${PROFILE_COLUMNS}, profile_roles(*)`;

/**
 * Puts each person's location on rows read straight from profiles: shown where they allow it, to themselves and to
 * moderators (profile_locations). Until file 46 has been run that function doesn't exist, so the column is read as before.
 */
export async function withLocations<T extends { id: string; location?: string | null }>(rows: T[]): Promise<(T & { location: string })[]> {
  const ids = [...new Set(rows.map((r) => r.id))];
  const read = async (): Promise<unknown> => {
    if (!ids.length) return [];
    const viaRule = await supabase().rpc('profile_locations', { ids });
    if (!viaRule.error) return viaRule.data;
    const direct = await supabase().from('profiles').select('id, location').in('id', ids);
    return direct.error ? null : direct.data;
  };
  let found: unknown = null;
  try { found = await read(); } catch { /* keep whatever the rows carry */ }
  const at = new Map(Array.isArray(found) ? (found as { id: string; location: string | null }[]).map((r) => [r.id, r.location ?? '']) : []);
  return rows.map((r) => ({ ...r, location: at.get(r.id) ?? r.location ?? '' }));
}

/**
 * Admin > Members: everyone in the database, A to Z, including people added by staff who haven't signed in yet
 * (their invite line comes from member_invites). This used to fall through to the mock list, so a member added on
 * staging never showed up there (Joey, Nov 16). Trashed members stay hidden by the profiles policy.
 */
export const listAllMembers: typeof Mock.listAllMembers = async (claimed) => {
  if (claimed.member?.platformRole !== 'super_admin') return null;
  const { data, error } = await supabase().from('profiles').select(PROFILE_SELECT).order('display_name', { ascending: true });
  if (error) throw new Error(friendly(error));
  return (await withLocations((data ?? []) as unknown as ProfileRow[])).map(toMember).sort((a, b) => a.displayName.localeCompare(b.displayName));
};

async function loadMember(id: string): Promise<WriteResult<Member>> {
  const { data, error } = await supabase().from('profiles').select(PROFILE_SELECT).eq('id', id).single<ProfileRow>();
  return error || !data ? fail(error) : { ok: true, value: toMember((await withLocations([data]))[0]!) };
}

/**
 * Save a profile's basics, roles, links and portfolio words. The database's save_profile() checks every rule again
 * (and lets moderators and the Super Admin edit others', logged). Placeholder pictures in the portfolio aren't sent.
 */
export const updateProfile: typeof Mock.updateProfile = async (_claimed, memberId, input) => {
  const profile = {
    displayName: input.displayName, handle: input.handle, pronouns: input.pronouns ?? '', location: input.location,
    bio: normalizeRichText(input.bio), openToCollaborate: input.openToCollaborate,
    ...(input.links === undefined ? {} : { links: cleanLinks(input.links) }),
    portfolio: Object.fromEntries(Object.entries(input.portfolio).map(([section, entries]) => [section, entries.map((e) => ({ id: e.id, values: e.values }))])),
    roles: input.roles.map((r) => ('displayLabel' in r && r.displayLabel ? { roleId: r.roleId, rank: r.rank, displayLabel: r.displayLabel } : { roleId: r.roleId, rank: r.rank })),
  };
  const { error } = await supabase().rpc('save_profile', { profile, member: memberId });
  return error ? fail(error) : loadMember(memberId);
};

export const creditImportOn: typeof Mock.creditImportOn = async () => {
  const { data, error } = await supabase().rpc('credit_import_on');
  return !error && data === true;
};

/** The tmdb-credits server function: the member's credits from TMDB, found by their IMDb page. Nothing is saved. */
export const findCredits: typeof Mock.findCredits = async (_claimed, imdbUrl) => {
  const { data, error } = await supabase().functions.invoke('tmdb-credits', { body: { imdbUrl } });
  if (error || !Array.isArray(data?.credits)) {
    let errors = ['TMDB couldn’t be reached. Try again in a minute.'];
    try { const body = await (error as { context?: Response })?.context?.json(); if (Array.isArray(body?.errors)) errors = body.errors; } catch { /* keep the plain message */ }
    return { ok: false, errors };
  }
  return { ok: true, value: { name: String(data.person?.name ?? ''), credits: data.credits as FoundCredit[] } };
};

export const changeHandle: typeof Mock.changeHandle = async (_claimed, memberId, handle) => {
  const { error } = await supabase().rpc('change_handle', { new_handle: handle, member: memberId });
  return error ? fail(error) : loadMember(memberId);
};

// Sign-in, through Supabase Auth. Email confirmation, password length and rate limits are set in
// supabase/config.toml; the checks here only give quicker, friendlier answers.

const callbackUrl = (redirectTo?: string) => redirectTo ?? (typeof window === 'undefined' ? undefined : `${window.location.origin}/auth/callback`);

export function toAccountSession(user: User | null | undefined): AccountSession | null {
  if (!user) return null;
  const known: SignInMethod[] = ['email', 'google', 'facebook'];
  const methods = [...new Set((user.identities ?? []).map((i) => i.provider))].filter((p): p is SignInMethod => known.includes(p as SignInMethod));
  return { userId: user.id, email: user.email ?? null, emailConfirmed: Boolean(user.email_confirmed_at), methods: methods.length ? methods : ['email'] };
}

/** Supabase Auth's refusals, worded for people. */
export function friendlyAuth(error: AuthError): string {
  if (error.status === 429 || /rate limit|too many/i.test(error.message)) return 'Too many tries. Wait a few minutes and try again.';
  if (/invalid login credentials/i.test(error.message)) return "That email and password don't match.";
  if (/captcha/i.test(error.message)) return HUMAN_CHECK_RELOAD;
  if (/email not confirmed/i.test(error.message)) return 'Confirm your email first: the link is in your inbox.';
  if (/already registered|already been registered/i.test(error.message)) return 'There is already an account with that email. Sign in, or reset your password.';
  if (/identity.*already exists|already linked/i.test(error.message)) return 'That account is already connected to another member.';
  return error.message;
}
const authFail = <T>(error: AuthError): WriteResult<T> => ({ ok: false, errors: [friendlyAuth(error)] });

/**
 * Turnstile on sign-up, sign-in and password reset: while its module is on, Supabase Auth checks the token (its captcha
 * setting). False: the check isn't finished yet. Off: nothing to add.
 */
function captchaFor(action: 'signup' | 'signin' | 'reset'): { captchaToken?: string } | false {
  if (!currentServiceConfig().turnstile.on) return {};
  const token = takeHumanToken(action);
  return token ? { captchaToken: token } : false;
}

export const signUp: typeof Mock.signUp = async (input) => {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const { email, password, firstName, lastName } = parsed.data;
  const captcha = captchaFor('signup');
  if (captcha === false) return { ok: false, errors: [HUMAN_CHECK_FIRST] };
  const { data, error } = await supabase().auth.signUp({
    email, password,
    // The database makes the handle from these (@josepheulo) when the account is created.
    // With the Legal policies module on, the Terms and Privacy versions they accepted, and when, ride along too.
    options: { data: { first_name: firstName, last_name: lastName, display_name: `${firstName} ${lastName}`.trim(), ...(input.acceptedTerms ? signUpAcceptanceMetadata() : {}) }, emailRedirectTo: callbackUrl(), ...captcha },
  });
  return error ? authFail(error) : { ok: true, value: { needsEmailConfirmation: !data.session } };
};

export const signIn: typeof Mock.signIn = async (email, password) => {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success || !password) return { ok: false, errors: [...issues(parsed), ...(password ? [] : ['Enter your password.'])] };
  const captcha = captchaFor('signin');
  if (captcha === false) return { ok: false, errors: [HUMAN_CHECK_FIRST] };
  const { data, error } = await supabase().auth.signInWithPassword({ email: parsed.data, password, options: captcha });
  return error ? authFail(error) : { ok: true, value: toAccountSession(data.user)! };
};

export const signOut: typeof Mock.signOut = async () => {
  await supabase().auth.signOut();
};

export const startOAuth: typeof Mock.startOAuth = async (provider, redirectTo) => {
  const { data, error } = await supabase().auth.signInWithOAuth({ provider, options: { redirectTo: callbackUrl(redirectTo), skipBrowserRedirect: true } });
  return error ? authFail(error) : { ok: true, value: { url: data.url ?? '' } };
};

export const connectSignInMethod: typeof Mock.connectSignInMethod = async (provider, redirectTo) => {
  const { data, error } = await supabase().auth.linkIdentity({ provider, options: { redirectTo: callbackUrl(redirectTo), skipBrowserRedirect: true } });
  return error ? authFail(error) : { ok: true, value: { url: data.url ?? '' } };
};

/** Answers the same whether or not the address has an account; only a rate limit is reported. */
export const requestPasswordReset: typeof Mock.requestPasswordReset = async (email, redirectTo) => {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const captcha = captchaFor('reset');
  if (captcha === false) return { ok: false, errors: [HUMAN_CHECK_FIRST] };
  const { error } = await supabase().auth.resetPasswordForEmail(parsed.data, { redirectTo: callbackUrl(redirectTo), ...captcha });
  if (error && (error.status === 429 || /rate limit/i.test(error.message))) return authFail(error);
  return { ok: true, value: true };
};

export const setNewPassword: typeof Mock.setNewPassword = async (password) => {
  const problems = passwordProblems(password);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().auth.updateUser({ password });
  return error ? authFail(error) : { ok: true, value: true };
};

/** Supabase sends a confirmation to the new address (and the old one) before the change takes effect. */
export const changeEmail: typeof Mock.changeEmail = async (email) => {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, errors: issues(parsed) };
  const { error } = await supabase().auth.updateUser({ email: parsed.data }, { emailRedirectTo: callbackUrl() });
  return error ? authFail(error) : { ok: true, value: true };
};

/** Checks the session with Supabase Auth, rather than trusting what the browser has stored. */
export const getAccountSession: typeof Mock.getAccountSession = async () => {
  const { data } = await supabase().auth.getUser();
  return toAccountSession(data.user);
};

export const onAccountSessionChange: typeof Mock.onAccountSessionChange = (listener) => {
  // The hourly token refresh changes nothing about who is signed in; passing it on refetched every screen (code check M6).
  const { data } = supabase().auth.onAuthStateChange((event, session) => { if (event !== 'TOKEN_REFRESHED') listener(toAccountSession(session?.user)); });
  return () => data.subscription.unsubscribe();
};

// Onboarding ---------------------------------------------------------------------------------------

interface OnboardingRow { done: OnboardingStep[]; skipped: OnboardingStep[]; finishedAt: string | null }
const toProgress = (r: OnboardingRow): OnboardingProgress => onboardingProgress(r.done ?? [], r.skipped ?? [], r.finishedAt ?? undefined);

/** A picture as the database stores it: a storage path, or an https address, with its framing. */
export function toPictureJson(p: PictureInput) {
  const frame = { focusX: Math.round(p.focusX), focusY: Math.round(p.focusY), zoom: Math.round(p.zoom * 100) / 100 };
  // Our own public pictures are kept by path, so they follow the project if its address ever changes.
  const own = picturePath(mediaConfig(), p.src);
  if (own) return { path: own, ...frame };
  return p.src.startsWith('https://') ? { url: p.src, ...frame } : { path: p.src, ...frame };
}

export function toStepData(step: OnboardingStep, data: OnboardingData[OnboardingStep]): Record<string, unknown> {
  switch (step) {
    case 'photo': return { avatar: toPictureJson((data as OnboardingData['photo']).avatar) };
    case 'cover': return { banner: toPictureJson((data as OnboardingData['cover']).banner) };
    case 'bio': {
      const d = data as OnboardingData['bio'];
      return { bio: normalizeRichText(d.bio), ...(d.openToCollaborate === undefined ? {} : { openToCollaborate: d.openToCollaborate }) };
    }
    default: return { ...data };
  }
}

export const getOnboarding: typeof Mock.getOnboarding = async () => {
  const { data, error } = await supabase().rpc('get_onboarding');
  return error || !data ? null : toProgress(data as OnboardingRow);
};

export const saveOnboardingStep: typeof Mock.saveOnboardingStep = async (_claimed, step, data) => {
  const { data: row, error } = await supabase().rpc('save_onboarding_step', { step, data: data === null ? {} : toStepData(step, data), skip: data === null });
  return error || !row ? fail(error) : { ok: true, value: toProgress(row as OnboardingRow) };
};

// Settings -----------------------------------------------------------------------------------------

export interface SettingsRow {
  theme: MemberSettings['theme']; notify_mentions: boolean; notify_comments: boolean; notify_events: boolean; notify_space_activity: boolean;
  email_digest: MemberSettings['notifications']['digest']; profile_visible_to: MemberSettings['privacy']['profileVisibleTo'];
  who_can_tag: MemberSettings['privacy']['whoCanTag']; who_can_message: MemberSettings['privacy']['whoCanMessage']; show_location: boolean; show_online?: boolean; notify_messages?: boolean;
  notify_live?: boolean; guide_mention?: boolean; guide_introduce?: boolean; guide_message?: boolean; guide_email?: boolean;
  /** Cloudflare only (D1 migration 0012_member_accent); Supabase has no such column. */
  accent?: string;
  /** Cloudflare only (D1 migration 0091_founder_feedback), saved while chat_icon_setting is on. */
  chat_icon_messages_only?: boolean;
  /** Cloudflare only (D1 migration 0079_member_notice_emails), saved while member_notice_emails is on. */
  email_notices?: MemberSettings['notifications']['reachedOut'];
}

export function toSettings(r: SettingsRow): MemberSettings {
  return {
    theme: r.theme,
    accent: isAccent(r.accent) ? r.accent : DEFAULT_ACCENT,
    notifications: { mentions: r.notify_mentions, comments: r.notify_comments, events: r.notify_events, spaceActivity: r.notify_space_activity, messages: r.notify_messages ?? true, live: r.notify_live ?? true, digest: r.email_digest, reachedOut: r.email_notices ?? 'all' },
    privacy: { profileVisibleTo: r.profile_visible_to, whoCanTag: r.who_can_tag, whoCanMessage: r.who_can_message, showLocation: r.show_location, showOnline: r.show_online ?? true },
    chat: { iconOnlyInMessages: r.chat_icon_messages_only ?? false },
    // The guide is on for everyone (Joey, 2026-11-15); only the Super Admin's site-wide switch turns it off.
    guide: { mention: true, introduce: true, message: true, email: r.guide_email ?? true },
  };
}

export function toSettingsRow(s: MemberSettings): SettingsRow {
  return {
    theme: s.theme, notify_mentions: s.notifications.mentions, notify_comments: s.notifications.comments, notify_events: s.notifications.events,
    notify_space_activity: s.notifications.spaceActivity, email_digest: s.notifications.digest, profile_visible_to: s.privacy.profileVisibleTo,
    who_can_tag: s.privacy.whoCanTag, who_can_message: s.privacy.whoCanMessage, show_location: s.privacy.showLocation, show_online: s.privacy.showOnline, notify_messages: s.notifications.messages,
    notify_live: s.notifications.live,
    // Members can't change the guide columns (20261115130000_guide_always_on); guide emails stop only by the unsubscribe link.
  };
}

/** Choosing a handle at sign-up is built on the data service only (handle_choice); here the rules stay as they were. */
export const getHandleRules: typeof Mock.getHandleRules = async () => ({ choose: false, earlyFix: false });

/** Your own settings row (nobody else can read it), or the defaults when signed out. */
export const getMySettings: typeof Mock.getMySettings = async () => {
  const { data } = await supabase().from('account_settings').select('*').maybeSingle<SettingsRow>();
  return data ? toSettings(data) : DEFAULT_SETTINGS;
};

export const saveMySettings: typeof Mock.saveMySettings = async (_claimed, settings) => {
  const problems = settingsProblems(settings);
  if (problems.length) return { ok: false, errors: problems };
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective to save settings to an account.');
  const { data, error } = await supabase().from('account_settings').update(toSettingsRow(settings)).eq('profile_id', auth.user.id).select('*');
  if (error) return fail(error);
  if (!data?.length) return fail('Your settings could not be saved.');
  return { ok: true, value: toSettings(data[0] as SettingsRow) };
};

// Your data ----------------------------------------------------------------------------------------

export const exportMyData: typeof Mock.exportMyData = async () => {
  const { data, error } = await supabase().rpc('export_my_data');
  if (error || !data) return fail(error);
  // The guide log lines about you (milestone 9b): what the AI guide or support helper wrote to or about you.
  const { data: guideLog } = await supabase().rpc('my_guide_log');
  // Your chats with AI guides (custom guides, 2026-11-13).
  const { data: guideChats } = await supabase().rpc('my_guide_chats');
  return { ok: true, value: { ...(data as Record<string, unknown>), guideLog: Array.isArray(guideLog) ? guideLog : [], guideChats: Array.isArray(guideChats) ? guideChats : [] } };
};

/** Deletes the signed-in account (see request_account_deletion() for what goes and what stays), then signs out. */
export const deleteMyAccount: typeof Mock.deleteMyAccount = async (_claimed, confirmHandle) => {
  const { error } = await supabase().rpc('request_account_deletion', { confirm_handle: confirmHandle });
  if (error) return fail(error);
  await supabase().auth.signOut();
  return { ok: true, value: true };
};

// Profile pages and the signed-in viewer ----------------------------------------------------------

/** A member's skills (save_profile_skills: the member, moderators and the Super Admin; staff changes logged). */
export const saveProfileSkills: typeof Mock.saveProfileSkills = async (_claimed, memberId, skills) => {
  const problems = skillProblems(skills);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('save_profile_skills', { member: memberId, skills: normalizeSkills(skills) });
  return error ? fail(error) : loadMember(memberId);
};

/** The Studio Overview's card order (save_profile_card_order, file 63: the member and staff; staff changes logged). Null resets it. */
export const saveProfileCardOrder: typeof Mock.saveProfileCardOrder = async (_claimed, memberId, order: CardOrder | null) => {
  const problems = order ? cardOrderProblems(order) : [];
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('save_profile_card_order', { member: memberId, cards: order ? normalizeCardOrder(order) : {} });
  return error ? fail(error) : { ok: true, value: undefined };
};

/** Where the profile's sections sit (save_profile_layout: the member, moderators and the Super Admin; staff changes logged). */
export const saveProfileLayout: typeof Mock.saveProfileLayout = async (_claimed, memberId, layout) => {
  const problems = layoutProblems(layout);
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('save_profile_layout', { member: memberId, layout: normalizeLayout(layout) });
  if (error) return { ok: false, errors: [friendly(error)] };
  return loadMember(memberId);
};

/** A profile page, shaped by the database for whoever is asking (profile_page()). */
export const getProfilePage: typeof Mock.getProfilePage = async (_claimed, handle) => {
  const { data, error } = await supabase().rpc('profile_page', { h: handle.replace(/^@/, '') });
  if (error) throw new Error(friendly(error));
  if (!data) return null;
  const page = data as { full: boolean; membersOnly: boolean; profile: ProfileCardRow };
  const member = toMember(page.profile);
  return { member: page.full ? member : { ...member, cardOnly: true }, full: page.full, membersOnly: page.membersOnly };
};

/** The signed-in member, their Spaces and where their Lab application stands; a visitor when signed out. */
export const getSessionViewer: typeof Mock.getSessionViewer = async () => {
  const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };
  const { data: auth } = await supabase().auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return visitor;
  const [profile, spaces, application, moderated] = await Promise.all([
    supabase().from('profiles').select(PROFILE_SELECT).eq('id', uid).maybeSingle<ProfileRow & { deleted_at: string | null }>(),
    supabase().from('space_members').select('space_id, space:spaces(kind)').eq('profile_id', uid).returns<{ space_id: string; space: { kind: string } | null }[]>(),
    supabase().from('lab_applications').select('status').eq('profile_id', uid).maybeSingle<{ status: LabApplication['status'] }>(),
    supabase().from('space_moderators').select('space_id').eq('profile_id', uid).returns<{ space_id: string }[]>(),
  ]);
  if (!profile.data || profile.data.deleted_at) return visitor;
  const [me] = await withLocations([profile.data]);
  const rows = spaces.data ?? [];
  const inLab = rows.some((r) => r.space?.kind === 'lab');
  return {
    member: toMember(me!), spaceIds: rows.map((r) => r.space_id), labApplication: inLab ? 'approved' : application.data?.status ?? 'not_applied',
    moderatedSpaceIds: (moderated.data ?? []).map((r) => r.space_id),
  };
};

// Milestone 3: Spaces, members, tags, notifications, reports and invite links --------------------

const toFeedItem = (r: PostRow): Mock.FeedItem => ({ post: toPost(r), author: toMember(r.author!), space: r.space ? toSpace(r.space) : undefined });

export const getPost: typeof Mock.getPost = async (_claimed, postId) => {
  const { data, error } = await supabase().from('posts').select(POST_SELECT).eq('id', postId).maybeSingle<PostRow>();
  if (error) throw new Error(friendly(error));
  return data?.author ? toFeedItem(data) : null;
};

/**
 * Member counts without demo people (unless demo counts are on) or deleted accounts: space_member_counts() (code check
 * H4). Until that database file has run, the embedded count stands.
 */
async function realMemberCounts(): Promise<Map<string, number> | null> {
  const { data, error } = await supabase().rpc('space_member_counts');
  if (error || !Array.isArray(data)) return null;
  return new Map((data as { space_id: string; members: number | string }[]).map((r) => [r.space_id, Number(r.members)]));
}
const withRealCount = (space: Space, counts: Map<string, number> | null): Space =>
  counts ? { ...space, memberCount: counts.get(space.id) ?? 0 } : space;

export const getSpaces: typeof Mock.getSpaces = async () => {
  const [{ data, error }, counts] = await Promise.all([
    supabase().from('spaces').select(`${SPACE_SELECT}, space_members(count)`).order('created_at').returns<SpaceRow[]>(),
    realMemberCounts(),
  ]);
  if (error) throw new Error(friendly(error));
  return (data ?? []).map((r) => withRealCount(toSpace(r), counts));
};

/** A Space by its address. Who may take part is worked out for the screen; the database decides again on every write. */
export const getSpace: typeof Mock.getSpace = async (claimed, slug) => {
  const [{ data, error }, counts] = await Promise.all([
    supabase().from('spaces').select(`${SPACE_SELECT}, space_members(count)`).eq('slug', slug).maybeSingle<SpaceRow>(),
    realMemberCounts(),
  ]);
  if (error) throw new Error(friendly(error));
  if (!data) return null;
  const space = withRealCount(toSpace(data), counts);
  const activityOn = space.modules?.activity ?? true;
  const posts = await getFeed(claimed, space.id);
  return { space, canParticipate: canParticipateInSpace(claimed, space) && activityOn, posts };
};

export const joinSpace: typeof Mock.joinSpace = async (_claimed, spaceId) => {
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Join the Collective first. It is free.');
  const { error } = await supabase().from('space_members').insert({ space_id: spaceId, profile_id: auth.user.id });
  // Joining twice is fine (staging, 2026-11-16): a second click, or a button that hadn't caught up yet, used to fail on
  // space_members_pkey. Already a member (23505) counts as joined.
  if (error && error.code !== '23505') return fail(/row-level security/i.test(error.message) ? 'This Room is invite only.' : friendly(error));
  const { data } = await supabase().from('spaces').select(SPACE_SELECT).eq('id', spaceId).single<SpaceRow>();
  return data ? { ok: true, value: toSpace(data) } : fail('Room not found.');
};

export const leaveSpace: typeof Mock.leaveSpace = async (_claimed, spaceId) => {
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return fail('Room not found.');
  const { data, error } = await supabase().from('space_members').delete().match({ space_id: spaceId, profile_id: auth.user.id }).select('space_id');
  if (error) return fail(error);
  if (!data?.length) return fail('Everyone in the Collective is part of the Lounge.');
  const { data: space } = await supabase().from('spaces').select(SPACE_SELECT).eq('id', spaceId).single<SpaceRow>();
  return space ? { ok: true, value: toSpace(space) } : fail('Room not found.');
};

/** Member cards by id (code check M4): the same card columns a post's author carries, so visitors can read them too. */
export const getMembersByIds: typeof Mock.getMembersByIds = async (ids) => {
  if (!ids.length) return [];
  const { data, error } = await supabase().from('profiles').select(AUTHOR_CARD).in('id', [...ids]);
  if (error) throw new Error(friendly(error));
  return ((data ?? []) as unknown as ProfileCardRow[]).map(toMember);
};

/** Cards from find_members(): a visitor's card carries only what visitors may read. */
type CardJson = ProfileCardRow & { profile_roles: NonNullable<ProfileRow['profile_roles']> };

/** find_members() answers 500 people at a time; the directory reads up to this many pages (code check M7, file 48). */
const MEMBERS_PAGE = 500;
const MEMBERS_MAX_PAGES = 20;

export const getMembers: typeof Mock.getMembers = async (filters = {}) => {
  const args = {
    role: filters.roleId ?? null, category: filters.categoryId ?? null, department: filters.departmentId ?? null,
    query: filters.query?.trim() || null, primary_only: Boolean(filters.primaryOnly),
    // Sent only when set, so the site keeps working until the skills database file has been run.
    ...(filters.skill?.trim() ? { skill: filters.skill.trim() } : {}),
  };
  const rows: CardJson[] = [];
  for (let page = 0; page < MEMBERS_MAX_PAGES; page++) {
    // `skip` is sent only after the first page, so the first 500 still load before file 48 has been run.
    const { data, error } = await supabase().rpc('find_members', page ? { ...args, skip: page * MEMBERS_PAGE } : args);
    if (error) {
      if (page) break; // file 48 not run yet: keep the first 500
      throw new Error(friendly(error));
    }
    const batch = (data ?? []) as CardJson[];
    rows.push(...batch);
    if (batch.length < MEMBERS_PAGE) break;
  }
  const seen = new Set<string>();
  const members = rows.filter((r) => !seen.has(r.id) && seen.add(r.id)).map(toMember);
  // A people group (Above-the-Line and so on) is a set of roles; find_members takes one, so the set is applied here.
  const wanted = filters.roleIds?.length ? new Set(filters.roleIds) : null;
  if (!wanted) return members;
  const considered = (m: Member) => (filters.primaryOnly ? m.roles.filter((r) => r.rank === 1) : m.roles);
  const inGroup = members.filter((m) => considered(m).some((r) => wanted.has(r.roleId)));
  return [...inGroup.filter((m) => wanted.has(m.roles.find((r) => r.rank === 1)?.roleId ?? '')), ...inGroup.filter((m) => !wanted.has(m.roles.find((r) => r.rank === 1)?.roleId ?? ''))];
};

/** A Space's members, or null when its list is private to the viewer (or switched off). */
export const getSpaceMembers: typeof Mock.getSpaceMembers = async (_claimed, spaceId) => {
  const { data, error } = await supabase().rpc('find_members', { space: spaceId });
  if (error) throw new Error(friendly(error));
  return data === null ? null : (data as CardJson[]).map(toMember);
};

export const findMentionCandidates: typeof Mock.findMentionCandidates = async (_claimed, query) => {
  const { data, error } = await supabase().rpc('mention_suggestions', { q: query });
  return error ? [] : ((data ?? []) as CardJson[]).map(toMember);
};

export const removeMyTag: typeof Mock.removeMyTag = async (_claimed, postId, commentId) => {
  const { error } = await supabase().rpc('remove_my_tag', { post: postId, comment: commentId ?? null });
  return error ? fail(error) : loadPost(postId);
};

// Notifications ---------------------------------------------------------------------------------

interface NotificationRow {
  id: number; kind: NotificationKind; created_at: string; read_at: string | null; reaction: ReactionKey | null; detail: string | null; comment_id: string | null;
  link?: string | null;
  actor: ProfileCardRow | null; post: { id: string; body: string; space: { name: string } | null } | null;
  comment: { body: string } | null; space: { id: string; name: string; slug: string } | null;
}

const clipText = (text: string, max = 120) => {
  const plain = text.replace(/[*_#>`[\]]|\(https?:\/\/[^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
};

export function toNotification(r: NotificationRow): AppNotification {
  return {
    id: String(r.id), kind: r.kind, createdAt: r.created_at, read: Boolean(r.read_at),
    ...(r.actor && r.kind !== 'report_outcome' ? { actor: toMember(r.actor) } : {}),
    ...(r.post ? { post: { id: r.post.id, excerpt: clipText(r.comment?.body ?? r.post.body), ...(r.post.space ? { spaceName: r.post.space.name } : {}) } } : {}),
    ...(r.comment_id ? { commentId: r.comment_id } : {}),
    ...(r.reaction ? { reaction: r.reaction } : {}),
    ...(r.detail === 'hidden' || r.detail === 'dismissed' ? { outcome: r.detail } : {}),
    ...(r.space ? { space: r.space } : {}),
    ...(r.link ? { link: r.link } : {}),
    ...(r.detail && r.detail !== 'hidden' && r.detail !== 'dismissed' ? { detail: r.detail } : {}),
  };
}

export const getNotifications: typeof Mock.getNotifications = async () => {
  const { data, error } = await supabase().from('notifications')
    .select(`id, kind, created_at, read_at, reaction, detail, comment_id, link, actor:profiles!notifications_actor_id_fkey(${AUTHOR_CARD}), post:posts(id, body, space:spaces(name)), comment:comments(body), space:spaces(id, name, slug)`)
    .order('created_at', { ascending: false }).limit(100).returns<NotificationRow[]>();
  if (error) throw new Error(friendly(error));
  return (data ?? []).map(toNotification);
};

export const getUnreadNotificationCount: typeof Mock.getUnreadNotificationCount = async () => {
  const { count, error } = await supabase().from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
  return error ? 0 : count ?? 0;
};

export const markNotificationsRead: typeof Mock.markNotificationsRead = async (_claimed, ids) => {
  const { data, error } = await supabase().rpc('mark_notifications_read', { ids: ids ? ids.map(Number) : null });
  return error ? fail(error) : { ok: true, value: (data as number) ?? 0 };
};

/** Not on Supabase: no new Supabase changes while the community moves to Cloudflare (Joey, 2026-11-27). */
export const deleteNotifications: typeof Mock.deleteNotifications = async () => fail('Deleting notifications isn’t available here.');

// Reports and the moderation queue ---------------------------------------------------------------

export const reportContent: typeof Mock.reportContent = async (_claimed, input) => {
  const problems = reportProblems(input.reason, input.note ?? '');
  if (problems.length) return { ok: false, errors: problems };
  const { error } = await supabase().rpc('report_content', { post: input.postId, reason: input.reason, note: (input.note ?? '').trim(), comment: input.commentId ?? null });
  return error ? fail(error) : { ok: true, value: true };
};

interface QueueJson {
  reportId: string; postId: string; commentId: string | null; spaceId: string | null; spaceName: string | null; spaceSlug: string | null;
  author: CardJson; body: string; hasMedia: boolean; hidden: boolean; createdAt: string; firstReportedAt: string;
  reports: { id: string; reason: string; note: string; createdAt: string }[];
}

export function toModerationItem(r: QueueJson): ModerationItem {
  return {
    reportId: r.reportId, postId: r.postId, ...(r.commentId ? { commentId: r.commentId } : {}),
    ...(r.spaceId && r.spaceName && r.spaceSlug ? { space: { id: r.spaceId, name: r.spaceName, slug: r.spaceSlug } } : {}),
    author: toMember(r.author), body: r.body, hasMedia: r.hasMedia, hidden: r.hidden, createdAt: r.createdAt, firstReportedAt: r.firstReportedAt, reports: r.reports,
  };
}

export const getModerationQueue: typeof Mock.getModerationQueue = async () => {
  const { data, error } = await supabase().rpc('moderation_queue');
  if (error) throw new Error(friendly(error));
  return data === null ? null : (data as QueueJson[]).map(toModerationItem);
};

export const resolveReport: typeof Mock.resolveReport = async (_claimed, reportId, action, note = '') => {
  const { data, error } = await supabase().rpc('resolve_report', { report: reportId, action, note });
  return error ? fail(error) : { ok: true, value: (data as number) ?? 0 };
};

// Space invite links ------------------------------------------------------------------------------

interface InviteRow {
  id: string; space_id: string; token_hint: string; created_at: string; expires_at: string; max_uses: number; use_count: number;
  revoked_at: string | null; creator: ProfileCardRow | null;
}
const INVITE_SELECT = `id, space_id, token_hint, created_at, expires_at, max_uses, use_count, revoked_at, creator:profiles!space_invites_created_by_fkey(${AUTHOR_CARD})`;

export function toInvite(r: InviteRow): SpaceInvite {
  const status: SpaceInvite['status'] = r.revoked_at ? 'revoked' : new Date(r.expires_at).getTime() <= Date.now() ? 'expired' : r.use_count >= r.max_uses ? 'used_up' : 'active';
  return {
    id: r.id, spaceId: r.space_id, tokenHint: r.token_hint, createdAt: r.created_at, expiresAt: r.expires_at, maxUses: r.max_uses, useCount: r.use_count,
    status, ...(r.creator ? { createdBy: toMember(r.creator) } : {}), ...(r.revoked_at ? { revokedAt: r.revoked_at } : {}),
  };
}

/** A Space's links, or null when the viewer may not manage them (the database shows them none). */
export const getSpaceInvites: typeof Mock.getSpaceInvites = async (claimed, spaceId) => {
  const { data: space } = await supabase().from('spaces').select(SPACE_SELECT).eq('id', spaceId).maybeSingle<SpaceRow>();
  if (!space) return null;
  const me = claimed.member;
  if (!me || space.kind !== 'group' || !(me.platformRole === 'super_admin' || (space.space_moderators ?? []).some((m) => m.profile_id === me.id))) return null;
  const { data, error } = await supabase().from('space_invites').select(INVITE_SELECT).eq('space_id', spaceId).order('created_at', { ascending: false }).returns<InviteRow[]>();
  if (error) throw new Error(friendly(error));
  return (data ?? []).map(toInvite);
};

export const createSpaceInvite: typeof Mock.createSpaceInvite = async (_claimed, spaceId, limits) => {
  const problems = inviteProblems(limits.days, limits.maxUses);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await supabase().rpc('create_space_invite', { space: spaceId, days: limits.days, max_uses: limits.maxUses });
  if (error || !data) return fail(error);
  const made = data as { id: string; token: string };
  const { data: row } = await supabase().from('space_invites').select(INVITE_SELECT).eq('id', made.id).single<InviteRow>();
  return row ? { ok: true, value: { invite: toInvite(row), token: made.token } } : fail('The link was made, but it could not be shown. Refresh the page.');
};

export const revokeSpaceInvite: typeof Mock.revokeSpaceInvite = async (_claimed, inviteId) => {
  const { error } = await supabase().rpc('revoke_space_invite', { invite: inviteId });
  if (error) return fail(error);
  const { data } = await supabase().from('space_invites').select(INVITE_SELECT).eq('id', inviteId).single<InviteRow>();
  return data ? { ok: true, value: toInvite(data) } : fail('Invite link not found.');
};

export const previewSpaceInvite: typeof Mock.previewSpaceInvite = async (_claimed, token) => {
  const { data, error } = await supabase().rpc('space_invite_preview', { token });
  if (error || !data) return { status: 'invalid' };
  const p = data as { status: InvitePreview['status']; spaceId?: string; slug?: string; name?: string; tagline?: string; visibility?: Space['visibility']; alreadyMember?: boolean; kind?: string; invitedBy?: string | null };
  if (p.status !== 'active') return { status: p.status } as InvitePreview;
  return {
    status: 'active', space: { id: p.spaceId!, slug: p.slug!, name: p.name!, tagline: p.tagline ?? '', visibility: p.visibility! }, alreadyMember: Boolean(p.alreadyMember),
    ...(p.kind === 'lab' ? { lab: { invitedBy: p.invitedBy ?? 'a member' } } : {}),
  };
};

export const acceptSpaceInvite: typeof Mock.acceptSpaceInvite = async (_claimed, token) => {
  const { data, error } = await supabase().rpc('accept_space_invite', { token });
  return error || !data ? fail(error) : { ok: true, value: data as { spaceId: string; slug: string; name: string; alreadyMember: boolean } };
};

// The Admin tab (Joey, 2026-11-12) ------------------------------------------------------------------
// The database decides who may change a page (20261112101500_page_admin.sql): a refused update
// changes no row, so nothing comes back.

const PAGE_TABLE: Record<PageOwner['kind'], 'spaces' | 'events' | 'projects'> = { space: 'spaces', event: 'events', project: 'projects' };
const NOT_ALLOWED = "You can't change this page.";

export const setPageAbout: typeof Mock.setPageAbout = async (_claimed, owner, text) => {
  const checked = checkAbout(owner.kind, text);
  if (!checked.ok) return checked;
  const { data, error } = await supabase().from(PAGE_TABLE[owner.kind]).update({ description: checked.value }).eq('id', owner.id).select('description').maybeSingle<{ description: string }>();
  if (error) return fail(error);
  return data ? { ok: true, value: data.description } : fail(NOT_ALLOWED);
};

export const setPageShowAvatar: typeof Mock.setPageShowAvatar = async (_claimed, owner, on) => {
  if (!HAS_PICTURE_OVER_BANNER[owner.kind]) return fail('This page has no picture over its banner.');
  const { data, error } = await supabase().from(PAGE_TABLE[owner.kind]).update({ show_avatar: on }).eq('id', owner.id).select('show_avatar').maybeSingle<{ show_avatar: boolean }>();
  if (error) return fail(error);
  return data ? { ok: true, value: data.show_avatar } : fail(NOT_ALLOWED);
};

export const setMemberShowAvatar: typeof Mock.setMemberShowAvatar = async (_claimed, memberId, on) => {
  const { data, error } = await supabase().from('profiles').update({ show_avatar: on }).eq('id', memberId).select('show_avatar').maybeSingle<{ show_avatar: boolean }>();
  if (error) return fail(error);
  return data ? { ok: true, value: data.show_avatar } : fail(NOT_ALLOWED);
};

// Media (milestone 4) ------------------------------------------------------------------------------
// Where images live is the media module's switch (../media/provider.ts): Cloudflare R2 through the media Worker
// when VITE_MEDIA_BACKEND=r2, otherwise Supabase Storage. On Supabase: the private incoming bucket, then the optimise-image Edge Function
// (supabase/functions). Private images are read through signed links that are renewed before they run
// out. The Super Admin's videos stay on the Cloudflare Stream mock until Stream is connected
// (VITE_STREAM=cloudflare switches to the stream-video Edge Function).

/** The signed-in member's id and current sign-in token, for the media Worker (VITE_MEDIA_BACKEND=r2). */
export async function mediaSession(): Promise<{ userId: string; token: string } | null> {
  const { data } = await supabase().auth.getSession();
  const s = data.session;
  return s?.access_token && s.user?.id ? { userId: s.user.id, token: s.access_token } : null;
}

let signedUrls: SignedUrlCache | null = null;
export const getSignedUrlCache: typeof Mock.getSignedUrlCache = () => {
  signedUrls ??= new SignedUrlCache(async (bucket, path, ttl) => {
    const cfg = mediaConfig();
    if (cfg.backend === 'r2') return signWithWorker(cfg, (await mediaSession())?.token ?? null, bucket, path, ttl);
    const { data, error } = await supabase().storage.from(bucket).createSignedUrl(path, ttl);
    if (error || !data?.signedUrl) throw new Error('That picture can’t be shown.');
    return { url: data.signedUrl, expiresAt: Date.now() + ttl * 1000 };
  });
  return signedUrls;
};

let stream: StreamAdapter | null = null;
export const getStreamAdapter: typeof Mock.getStreamAdapter = () => {
  stream ??= import.meta.env.VITE_STREAM === 'cloudflare' ? createCloudflareStreamAdapter(supabase() as unknown as FunctionsClient) : mockApi.getStreamAdapter();
  return stream;
};

// Caption files for the Super Admin's videos stay in this browser until Stream is connected.
const localCaptions = createMockUploadAdapter({ tickMs: 20, steps: 4 });

export const uploadAdapterFor: typeof Mock.uploadAdapterFor = (target: UploadTarget): UploadAdapter => {
  const cfg = mediaConfig();
  const images = cfg.backend === 'r2'
    ? createR2UploadAdapter({ cfg, target, session: mediaSession, signed: getSignedUrlCache() })
    : createSupabaseUploadAdapter({ client: supabase() as unknown as StorageClient, target, supabaseUrl: supabaseUrl(), signed: getSignedUrlCache() });
  if (target.purpose === 'picture') return images;
  const videos = streamUploadAdapter(getStreamAdapter());
  return {
    upload: (file, opts) => {
      const kind = kindOf(file);
      return (kind === 'video' ? videos : kind === 'captions' ? localCaptions : images).upload(file, opts);
    },
  };
};

/** The app's own check, then the database's (public.video_link_site): both must name the same site. */
export const checkVideoLink: typeof Mock.checkVideoLink = async (url) => {
  const info = embedFromUrl(url);
  const refused = { ok: false as const, error: t('core:Richtext.cantPlay', { sites: supportedEmbedSites() }) };
  if (!info) return refused;
  const { data, error } = await supabase().rpc('video_link_site', { url: url.trim() });
  if (error) return { ok: false, error: t('core:Richtext.cantCheck') };
  return data === info.site ? { ok: true, site: info.site } : refused;
};

/** Profile pictures and banners: kept by path in the public pictures bucket, with their framing. */
export const setMemberPicture: typeof Mock.setMemberPicture = async (_claimed, memberId, slot, picture) => {
  const { data, error } = await supabase().from('profiles').update({ [slot]: picture ? toPictureJson(picture) : null }).eq('id', memberId).select('id');
  if (error) return fail(error);
  if (!data?.length) return fail('You can only change your own pictures.');
  return loadMember(memberId);
};

/** A Space's banner (with its gradient) or picture, for its moderators and the Super Admin. */
export const setSpacePicture: typeof Mock.setSpacePicture = async (_claimed, spaceId, slot, picture) => {
  const changes: Record<string, unknown> = { [slot === 'banner' ? 'cover' : 'icon']: picture ? toPictureJson(picture) : null };
  if (slot === 'banner' && picture?.shade !== undefined) changes.banner_shade = Math.round(picture.shade);
  const { data, error } = await supabase().from('spaces').update(changes).eq('id', spaceId).select(SPACE_SELECT).returns<SpaceRow[]>();
  if (error) return fail(error);
  if (!data?.length) return fail('Only moderators and the super-admin can change this Room’s pictures.');
  return { ok: true, value: toSpace(data[0]!) };
};

// Milestone 7: the Super Admin's settings on the real backend (./supabaseAdmin.ts).
export { addMember, changeMemberSignIn, addRole, createSpace, editRole, getAdminSettings, getAuditLog, renameRoleGroup, setCommunityModule, setRoleRetired, setSpaceModule, updateSpaceSettings } from './supabaseAdmin';

/** Community at a Glance: live counts from public.community_stats() (20261115170000). Null when they can't be read. */
export const getCommunityStats = async (): Promise<Mock.CommunityStats | null> => {
  const { data, error } = await supabase().rpc('community_stats');
  if (error || !data) return null;
  const d = data as Partial<Mock.CommunityStats>;
  return {
    members: Number(d.members ?? 0), projects: Number(d.projects ?? 0), upcomingEvents: Number(d.upcomingEvents ?? 0),
    // From the Members page file (20261116140000); unset until that file has been run.
    ...(d.events != null ? { events: Number(d.events), states: Number(d.states ?? 0), countries: Number(d.countries ?? 0), statsMin: Number(d.statsMin ?? 50) } : {}),
  };
};
