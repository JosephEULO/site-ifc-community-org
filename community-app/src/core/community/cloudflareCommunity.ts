/**
 * Community features on the Cloudflare data service (piece 6 of App-Switch-Map.md): search, tags, saved posts, Actors &
 * Crew, polls and questions, the resource library, discussions and Discovery. The data service follows the rules in
 * supabase/migrations/20261113120000_community_features.sql and later changes; these only shape rows, as
 * supabaseCommunity.ts does. Event RSVPs and registration move with the events routes; who's online is in
 * cloudflarePresence.ts.
 */
import type { Member, Post, Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { pictureSrc, toMember, toPictureJson, toPost, type PostRow } from '../api/supabaseApi';
import { resourceFileLink } from '../api/cloudflareMedia';
import { call, type DataError } from '../api/cloudflareClient';
import type * as Mock from './mockCommunity';
import { discussionProblems, listingProblems, pollProblems, resourceEditProblems, tagsIn } from './mockCommunity';
import { toListing } from './supabaseCommunity';
import type {
  DiscoverySection, DiscussionCategory, DiscussionThread, NearbyMember, Poll, PostKind, QuestionState, Resource, ResourceVersion,
  SearchResults, TalentAccess, TalentContact, TalentListing, UnionAsk,
} from './types';

export { discussionProblems, listingProblems, pollProblems, tagsIn };

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const uid = (v: Viewer) => v.member?.id ?? null;
const id = (s: string) => encodeURIComponent(s);
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
/** Reads the screens treat as "nothing yet" when they fail, as the Supabase reads did. */
async function quiet<T>(path: string, empty: T): Promise<T> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}

type Card = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>;
interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null }
const toCard = (r: CardRow): Card => {
  const name = r.display_name ?? r.displayName ?? '';
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) } };
};

// Search, tags and saved posts ------------------------------------------------------------------------------

export const search: typeof Mock.search = async (_claimed, q) => {
  const r = await call<SearchResults & { members?: CardRow[] }>(`/search?q=${encodeURIComponent(q)}`);
  if (!r.ok || !r.value) return { query: q.trim() };
  return { ...r.value, members: r.value.members?.map(toCard) };
};

export const popularTags: typeof Mock.popularTags = async (_claimed, max = 12) =>
  (await quiet<{ tag: string; uses: number }[]>(`/tags/popular?max=${max}`, [])).map((t) => ({ tag: t.tag, uses: Number(t.uses) }));

export const savedPostIds: typeof Mock.savedPostIds = async (claimed) => (uid(claimed) ? quiet<string[]>('/saved-posts', []) : []);

/** Saved posts the reader may still see, in the feed's shape, newest save first. */
export const listSavedPosts: typeof Mock.listSavedPosts = async (claimed) => {
  if (!uid(claimed)) return [];
  const { rows } = await quiet<{ rows: PostRow[] }>('/saved-posts/posts', { rows: [] });
  return rows.filter((r) => r.author).map((r): Post => toPost(r));
};

export const setSaved: typeof Mock.setSaved = async (claimed, postId, saved) => {
  if (!uid(claimed)) return fail('Sign in to save posts.');
  const r = await call<boolean>('/saved-posts', { body: { post: postId, saved } });
  return r.ok ? { ok: true, value: saved } : fail(r.error);
};

// Actors & Crew ---------------------------------------------------------------------------------------------

export const getTalentAccess: typeof Mock.getTalentAccess = async () => {
  const a = await quiet<Partial<TalentAccess>>('/talent/access', {});
  return { canList: Boolean(a.canList), canSearch: Boolean(a.canSearch), listTier: 'talent', searchTier: 'filmmaker' };
};

type ListingRow = Parameters<typeof toListing>[0];
const fromListing = (l: TalentListing) => ({
  listed: l.listed, headline: l.headline.trim(), availability: l.availability, available_from: l.availability === 'from' ? l.availableFrom : null, travel: l.travel,
  skills: l.skills, reel_url: l.reelUrl?.trim() || null, playing_age_min: l.playingAgeMin, playing_age_max: l.playingAgeMax, union_status: l.unionStatus,
  experience: l.experience, gear: l.gear, day_rate: l.dayRate.trim(), ...(l.unionAgreed === undefined ? {} : { union_agreed: l.unionAgreed }),
});

/** GET /talent/union-ask; a site without it yet (or a failed read) doesn't ask, and the data service still refuses if it must. */
export const getUnionAsk: typeof Mock.getUnionAsk = async (claimed) => {
  if (!uid(claimed)) return { ask: false, agreed: false };
  const a = await quiet<Partial<UnionAsk>>('/talent/union-ask', {});
  return { ask: a.ask === true, agreed: a.agreed === true };
};

export const getMyListing: typeof Mock.getMyListing = async (claimed) => {
  if (!uid(claimed)) return null;
  const row = await quiet<ListingRow | null>('/talent/listing', null);
  return row ? toListing(row) : null;
};

export const saveMyListing: typeof Mock.saveMyListing = async (claimed, listing) => {
  if (!uid(claimed)) return fail('Sign in first.');
  const errors = listingProblems(listing);
  if (errors.length) return { ok: false, errors };
  const r = await call<ListingRow>('/talent/listing', { body: fromListing(listing) });
  return r.ok ? { ok: true, value: toListing(r.value) } : fail(r.error);
};

export const removeMyListing: typeof Mock.removeMyListing = async (claimed) => {
  if (!uid(claimed)) return fail('Sign in first.');
  return done(await call('/talent/listing/remove', { body: {} }));
};

interface TalentRow extends ListingRow { profile_id: string; handle: string; display_name: string; avatar: CardRow['avatar']; location: string; roles: { roleId: string; rank: number; displayLabel: string | null }[] }

export const findTalent: typeof Mock.findTalent = async (_claimed, side, filters = {}) => {
  const r = await call<TalentRow[]>('/talent/find', { body: {
    side, role: filters.roleId || null, skill: filters.skill?.trim() || null, place: filters.place?.trim() || null, available_only: Boolean(filters.availableOnly),
  } });
  if (!r.ok) return null;
  return (r.value ?? []).map((t) => ({
    member: toMember({ id: t.profile_id, handle: t.handle, display_name: t.display_name, avatar: t.avatar, location: t.location, platform_role: 'member',
      profile_roles: t.roles.map((x) => ({ role_id: x.roleId, rank: x.rank, display_label: x.displayLabel })) } as never),
    listing: toListing({ ...t, listed: true }),
  }));
};

export const contactListing: typeof Mock.contactListing = async (_claimed, memberId, input) =>
  done(await call<string>('/talent/contact', { body: { member: memberId, project: input.project, message: input.message } }));

export const myContacts: typeof Mock.myContacts = async (claimed) => {
  if (!uid(claimed)) return [];
  const rows = await quiet<{ id: string; project: string; message: string; created_at: string; read_at: string | null; sender: CardRow }[]>('/talent/contacts', []);
  return rows.map((c): TalentContact => ({ id: c.id, from: toCard(c.sender), project: c.project, message: c.message, createdAt: c.created_at, readAt: c.read_at }));
};

// Polls and questions ----------------------------------------------------------------------------------------

export const getPostExtra: typeof Mock.getPostExtra = async (_claimed, postId) => {
  const d = await quiet<{ kind?: PostKind; title?: string | null; category_id?: string | null }>(`/posts/${id(postId)}/extra`, {});
  return { kind: d.kind ?? 'post', title: d.title ?? null, categoryId: d.category_id ?? null };
};

export const createPoll: typeof Mock.createPoll = async (_claimed, postId, options, closesAt) => {
  const errors = pollProblems(options, closesAt);
  if (errors.length) return { ok: false, errors };
  return done(await call(`/posts/${id(postId)}/poll`, { body: { options: options.map((o) => o.trim()).filter(Boolean), closes_at: closesAt } }));
};

export const getPoll: typeof Mock.getPoll = async (_claimed, postId) => {
  const p = await quiet<Poll | null>(`/posts/${id(postId)}/poll`, null);
  if (!p) return null;
  return { ...p, total: p.total == null ? null : Number(p.total), options: (p.options ?? []).map((o) => ({ ...o, votes: o.votes == null ? null : Number(o.votes) })) };
};

export const voteInPoll: typeof Mock.voteInPoll = async (_claimed, postId, choice) => done(await call(`/posts/${id(postId)}/poll/vote`, { body: { choice } }));

export const askQuestion: typeof Mock.askQuestion = async (_claimed, postId) => done(await call(`/posts/${id(postId)}/question`, { body: {} }));

export const getQuestion: typeof Mock.getQuestion = async (claimed, postId) => {
  const q = await quiet<{ best_answer_id: string | null; votes: { comment_id: string; profile_id: string }[] } | null>(`/posts/${id(postId)}/question`, null);
  if (!q) return null;
  const out: QuestionState['votes'] = {};
  for (const v of q.votes ?? []) {
    const cur = out[v.comment_id] ?? { count: 0, mine: false };
    out[v.comment_id] = { count: cur.count + 1, mine: cur.mine || v.profile_id === uid(claimed) };
  }
  return { bestAnswerId: q.best_answer_id ?? null, votes: out };
};

export const voteAnswer: typeof Mock.voteAnswer = async (claimed, _postId, commentId, up) => {
  if (!uid(claimed)) return fail('Sign in to vote.');
  return done(await call(`/comments/${id(commentId)}/answer-vote`, { body: { up } }));
};

export const chooseBestAnswer: typeof Mock.chooseBestAnswer = async (_claimed, postId, commentId) =>
  done(await call(`/posts/${id(postId)}/best-answer`, { body: { answer: commentId } }));

// Resource library -------------------------------------------------------------------------------------------

interface VersionRow { version: number; file_name: string; link_url: string | null; file_path: string | null; size_bytes: number | null; note: string; created_at: string }
interface ResourceRow { id: string; space_id?: string | null; title: string; description: string; category_id: string; min_tier: Resource['minTier']; current_version: number; updated_at: string; image?: { path?: string; url?: string; focusX?: number; focusY?: number; zoom?: number } | null; resource_versions?: VersionRow[] }
const toVersion = (v: VersionRow): ResourceVersion => ({ version: v.version, fileName: v.file_name, linkUrl: v.link_url, filePath: v.file_path, sizeBytes: v.size_bytes, note: v.note, createdAt: v.created_at });

export const listResources: typeof Mock.listResources = async (claimed) => {
  if (!uid(claimed)) return null;
  const r = await call<ResourceRow[]>('/resources');
  if (!r.ok) return null;
  return (r.value ?? []).map((row) => {
    const versions = (row.resource_versions ?? []).map(toVersion).sort((a, b) => b.version - a.version);
    const src = pictureSrc(row.image);
    const image = src ? { src, focusX: row.image?.focusX ?? 50, focusY: row.image?.focusY ?? 50, zoom: row.image?.zoom ?? 1 } : null;
    return { id: row.id, title: row.title, description: row.description, categoryId: row.category_id, minTier: row.min_tier, currentVersion: row.current_version, updatedAt: row.updated_at, versions, canOpen: versions.length > 0, image, spaceId: row.space_id ?? null };
  });
};

export const addResource: typeof Mock.addResource = async (_claimed, input) => {
  if (!/^https:\/\/\S+$/.test(input.linkUrl.trim())) return fail('Add a link that starts with https://.');
  const r = await call<ResourceRow>('/resources', { body: {
    title: input.title.trim(), description: input.description.trim(), category_id: input.categoryId, min_tier: input.minTier,
    link_url: input.linkUrl.trim(), file_name: input.fileName.trim() || input.title.trim(), note: input.note.trim(),
    ...(input.spaceId !== undefined ? { space_id: input.spaceId } : {}),
  } });
  if (!r.ok) return fail(r.error);
  const row = r.value;
  return { ok: true, value: { id: row.id, title: row.title, description: row.description, categoryId: row.category_id, minTier: row.min_tier, currentVersion: 1, updatedAt: row.updated_at, versions: [], canOpen: true, spaceId: row.space_id ?? null } };
};

/** Staff edit a resource (Joey, 2026-11-15); the data service logs who changed it. */
export const updateResource: typeof Mock.updateResource = async (_claimed, resourceId, input) => {
  const problems = resourceEditProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  return done(await call(`/resources/${id(resourceId)}/edit`, { body: {
    title: input.title.trim(), description: input.description.trim(), category_id: input.categoryId, min_tier: input.minTier,
    ...(input.spaceId !== undefined ? { space_id: input.spaceId } : {}),
  } }));
};

export const setResourceImage: typeof Mock.setResourceImage = async (_claimed, resourceId, image) =>
  done(await call(`/resources/${id(resourceId)}/image`, { body: { image: image ? toPictureJson(image) : null } }));

/** To the Trash, where the Super Admin can bring it back. */
export const removeResource: typeof Mock.removeResource = async (_claimed, resourceId) => done(await call(`/resources/${id(resourceId)}/remove`, { body: {} }));

export const addResourceVersion: typeof Mock.addResourceVersion = async (_claimed, resourceId, input) =>
  done(await call(`/resources/${id(resourceId)}/versions`, { body: { link_url: input.linkUrl.trim(), file_name: input.fileName.trim(), note: input.note.trim() } }));

/** A link resource opens as is; a file opens through a five-minute link from the media Worker (R2 only). */
export const resourceDownload: typeof Mock.resourceDownload = async (_claimed, _resourceId, version) => {
  if (version.linkUrl) return version.linkUrl;
  if (!version.filePath) return null;
  return resourceFileLink(version.filePath, version.fileName);
};

// Discussions -------------------------------------------------------------------------------------------------

interface CategoryRow { id: string; space_id: string; name: string; description: string }
const toCategory = (c: CategoryRow): DiscussionCategory => ({ id: c.id, spaceId: c.space_id, name: c.name, description: c.description });

export const listDiscussionCategories: typeof Mock.listDiscussionCategories = async (spaceId) =>
  (await quiet<CategoryRow[]>(`/spaces/${id(spaceId)}/discussion-categories`, [])).map(toCategory);

export const addDiscussionCategory: typeof Mock.addDiscussionCategory = async (_claimed, spaceId, name, description = '') => {
  const r = await call<CategoryRow>(`/spaces/${id(spaceId)}/discussion-categories`, { body: { name: name.trim(), description: description.trim() } });
  return r.ok ? { ok: true, value: toCategory(r.value) } : fail(r.error);
};

export const listDiscussions: typeof Mock.listDiscussions = async (_claimed, spaceId, categoryId) => {
  const r = await call<{ post_id: string; title: string; category_id: string | null; author_id: string; created_at: string; replies: number; last_activity: string; pinned: boolean }[]>(
    `/spaces/${id(spaceId)}/discussions${categoryId ? `?category=${id(categoryId)}` : ''}`);
  if (!r.ok) return null;
  return (r.value ?? []).map((t): DiscussionThread => ({ postId: t.post_id, title: t.title, categoryId: t.category_id, authorId: t.author_id, createdAt: t.created_at, replies: Number(t.replies), lastActivity: t.last_activity, pinned: t.pinned }));
};

export const markDiscussion: typeof Mock.markDiscussion = async (_claimed, postId, input) =>
  done(await call(`/posts/${id(postId)}/discussion`, { body: { title: input.title.trim(), category_id: input.categoryId } }));

// Discovery ---------------------------------------------------------------------------------------------------

export const getDiscoverySettings: typeof Mock.getDiscoverySettings = async () =>
  (await quiet<DiscoverySection[]>('/discovery', [])).map((s) => ({ ...s, hidden: Boolean(s.hidden) }));

export const saveDiscoverySettings: typeof Mock.saveDiscoverySettings = async (_claimed, sections) => {
  const r = await call('/discovery', { body: { sections } });
  return r.ok ? { ok: true, value: sections } : fail(r.error);
};

export const membersNear: typeof Mock.membersNear = async (claimed, roleId, wide) => {
  if (!uid(claimed)) return [];
  type Row = CardRow & { location: string; availability?: NearbyMember['availability'] | null; is_new?: boolean; roles: { role_id: string; rank: 1 | 2 | 3; display_label: string | null }[] };
  const rows = await quiet<Row[]>(`/discovery/near${roleId ? `?role=${id(roleId)}` : wide ? '?wide=1' : ''}`, []);
  return rows.map((m): NearbyMember => ({
    ...toCard(m), location: m.location, ...(m.availability ? { availability: m.availability } : {}), ...(m.is_new ? { isNew: true } : {}),
    roles: [...(m.roles ?? [])].sort((a, b) => a.rank - b.rank).map((r) => ({ roleId: r.role_id, rank: r.rank, ...(r.display_label ? { displayLabel: r.display_label } : {}) })),
  }));
};

export const resetDemoCommunity: typeof Mock.resetDemoCommunity = () => {};
