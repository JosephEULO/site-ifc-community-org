/**
 * Community features (milestone 8) on the real backend. Row-level security and the database functions in
 * supabase/migrations/20261113120000_community_features.sql do every check; these functions only shape rows for
 * the screens, the same as their demo twins in ./mockCommunity.ts.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import type { WriteResult } from '../profile/schema';
import type { Member, Post, Viewer } from '../types';
import { supabase } from '../api/supabaseClient';
import { mediaSession, pictureSrc, toMember, toPictureJson } from '../api/supabaseApi';
import { mediaConfig, signWithWorker } from '../media/provider';
import type * as Mock from './mockCommunity';
import { presenceConfig, watchOnlineCloudflare } from './presenceSocket';
import { discussionProblems, listingProblems, pollProblems, resourceEditProblems, tagsIn } from './mockCommunity';
import type {
  Attendance, DiscoverySection, DiscussionCategory, DiscussionThread, NearbyMember, Poll, PostKind, QuestionState, Resource,
  ResourceVersion, RsvpStatus, SearchResults, TalentAccess, TalentContact, TalentListing, TalentSide,
} from './types';

export { discussionProblems, listingProblems, pollProblems, tagsIn };

const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> =>
  ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
const db = () => supabase();
const uid = (v: Viewer) => v.member?.id ?? null;

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<WriteResult<T>> {
  const { data, error } = await db().rpc(name, args);
  return error ? fail<T>(error) : { ok: true, value: data as T };
}

type Card = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>;
interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null }
const toCard = (r: CardRow): Card => {
  const name = r.display_name ?? r.displayName ?? '';
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) } };
};

// Search, tags and saved posts ------------------------------------------------------------------------------

export const search: typeof Mock.search = async (_claimed, q) => {
  const { data, error } = await db().rpc('search', { q });
  if (error || !data) return { query: q.trim() };
  const r = data as SearchResults & { members?: CardRow[] };
  return { ...r, members: r.members?.map(toCard) };
};

export const popularTags: typeof Mock.popularTags = async (_claimed, max = 12) => {
  const { data } = await db().rpc('popular_tags', { max_results: max });
  return ((data ?? []) as { tag: string; uses: number }[]).map((t) => ({ tag: t.tag, uses: Number(t.uses) }));
};

export const savedPostIds: typeof Mock.savedPostIds = async (claimed) => {
  if (!uid(claimed)) return [];
  const { data } = await db().from('saved_posts').select('post_id').order('created_at', { ascending: false });
  return (data ?? []).map((r) => r.post_id as string);
};

/** Saved posts arrive through the feed's own loader, which already shapes posts for the screens. */
export const listSavedPosts: typeof Mock.listSavedPosts = async (claimed) => {
  const ids = await savedPostIds(claimed);
  if (!ids.length) return [];
  const { getFeed } = await import('../api');
  const feed = await getFeed(claimed);
  const byId = new Map(feed.map((f) => [f.post.id, f.post]));
  return ids.map((id) => byId.get(id)).filter((p): p is Post => Boolean(p));
};

export const setSaved: typeof Mock.setSaved = async (claimed, postId, saved) => {
  const me = uid(claimed);
  if (!me) return fail('Sign in to save posts.');
  const q = saved
    ? db().from('saved_posts').upsert({ profile_id: me, post_id: postId }, { onConflict: 'profile_id,post_id', ignoreDuplicates: true })
    : db().from('saved_posts').delete().eq('profile_id', me).eq('post_id', postId);
  const { error } = await q;
  return error ? fail(/row-level security/.test(error.message) ? 'This post isn’t available.' : error) : { ok: true, value: saved };
};

// Events ----------------------------------------------------------------------------------------------------

export const getAttendance: typeof Mock.getAttendance = async (claimed, eventId) => {
  const { data, error } = await db().rpc('event_attendance', { event: eventId });
  if (error || !data) return null;
  const a = data as Omit<Attendance, 'goingPeople'>;
  let goingPeople: Card[] = [];
  if (uid(claimed)) {
    const { data: rows } = await db().from('event_rsvps').select('profile:profiles(id, handle, display_name, avatar)').eq('event_id', eventId).eq('status', 'going').order('created_at').limit(6);
    goingPeople = ((rows ?? []) as unknown as { profile: CardRow | null }[]).flatMap((r) => (r.profile ? [toCard(r.profile)] : []));
  }
  return { ...a, going: Number(a.going), interested: Number(a.interested), waitlist: Number(a.waitlist), goingPeople };
};

export const setRsvp: typeof Mock.setRsvp = async (claimed, eventId, wanted) => {
  const me = uid(claimed);
  if (!me) return fail('Sign in to RSVP.');
  if (wanted === null) {
    const { error } = await db().from('event_rsvps').delete().eq('event_id', eventId).eq('profile_id', me);
    return error ? fail(error) : { ok: true, value: null };
  }
  const { data, error } = await db().from('event_rsvps').upsert({ event_id: eventId, profile_id: me, status: wanted }, { onConflict: 'event_id,profile_id' }).select('status').single();
  return error ? fail(error) : { ok: true, value: (data?.status ?? wanted) as RsvpStatus };
};

export const getRegistration: typeof Mock.getRegistration = async (eventId) => {
  const { data } = await db().from('events').select('capacity, registration_required, registration_closes_at').eq('id', eventId).maybeSingle();
  return { capacity: data?.capacity ?? null, registrationRequired: data?.registration_required ?? false, registrationClosesAt: data?.registration_closes_at ?? null };
};

export const setEventRegistration: typeof Mock.setEventRegistration = async (_claimed, eventId, reg) => {
  const { data, error } = await db().from('events').update({ capacity: reg.capacity, registration_required: reg.registrationRequired, registration_closes_at: reg.registrationClosesAt }).eq('id', eventId).select('id');
  if (error) return fail(error);
  return data?.length ? { ok: true, value: reg } : fail('Only the event’s organisers can change this.');
};

// Actors & Crew ---------------------------------------------------------------------------------------------

export const getTalentAccess: typeof Mock.getTalentAccess = async () => {
  const { data } = await db().rpc('my_talent_access');
  const a = (data ?? {}) as Partial<TalentAccess>;
  return { canList: Boolean(a.canList), canSearch: Boolean(a.canSearch), listTier: 'talent', searchTier: 'filmmaker' };
};

interface ListingRow {
  listed: boolean; headline: string; availability: TalentListing['availability']; available_from: string | null; travel: TalentListing['travel'];
  skills: string[]; reel_url: string | null; playing_age_min: number | null; playing_age_max: number | null; union_status: TalentListing['unionStatus'];
  experience: TalentListing['experience']; gear: string[]; day_rate: string; updated_at?: string;
}
export function toListing(r: ListingRow): TalentListing {
  return {
    listed: r.listed ?? true, headline: r.headline ?? '', availability: r.availability, availableFrom: r.available_from, travel: r.travel, skills: r.skills ?? [],
    reelUrl: r.reel_url, playingAgeMin: r.playing_age_min, playingAgeMax: r.playing_age_max, unionStatus: r.union_status, experience: r.experience,
    gear: r.gear ?? [], dayRate: r.day_rate ?? '', updatedAt: r.updated_at,
  };
}
const fromListing = (l: TalentListing) => ({
  listed: l.listed, headline: l.headline.trim(), availability: l.availability, available_from: l.availability === 'from' ? l.availableFrom : null, travel: l.travel,
  skills: l.skills, reel_url: l.reelUrl?.trim() || null, playing_age_min: l.playingAgeMin, playing_age_max: l.playingAgeMax, union_status: l.unionStatus,
  experience: l.experience, gear: l.gear, day_rate: l.dayRate.trim(),
});

export const getUnionAsk: typeof Mock.getUnionAsk = async () => ({ ask: false, agreed: false });
export const getMyListing: typeof Mock.getMyListing = async (claimed) => {
  const me = uid(claimed);
  if (!me) return null;
  const { data } = await db().from('talent_listings').select('*').eq('profile_id', me).maybeSingle();
  return data ? toListing(data as ListingRow) : null;
};

export const saveMyListing: typeof Mock.saveMyListing = async (claimed, listing) => {
  const me = uid(claimed);
  if (!me) return fail('Sign in first.');
  const errors = listingProblems(listing);
  if (errors.length) return { ok: false, errors };
  const { data, error } = await db().from('talent_listings').upsert({ profile_id: me, ...fromListing(listing) }, { onConflict: 'profile_id' }).select('*').single();
  if (error) return fail(/row-level security/.test(error.message) ? 'An Actors & Crew listing needs Collective+ Talent or above.' : error);
  return { ok: true, value: toListing(data as ListingRow) };
};

export const removeMyListing: typeof Mock.removeMyListing = async (claimed) => {
  const me = uid(claimed);
  if (!me) return fail('Sign in first.');
  const { error } = await db().from('talent_listings').delete().eq('profile_id', me);
  return error ? fail(error) : { ok: true, value: true };
};

interface TalentRow extends ListingRow { profile_id: string; handle: string; display_name: string; avatar: CardRow['avatar']; location: string; roles: { roleId: string; rank: number; displayLabel: string | null }[] }

export const findTalent: typeof Mock.findTalent = async (_claimed, side: TalentSide, filters = {}) => {
  const { data, error } = await db().rpc('find_talent', {
    side, role: filters.roleId || null, skill: filters.skill?.trim() || null, place: filters.place?.trim() || null, available_only: Boolean(filters.availableOnly),
  });
  if (error) return null;
  return ((data ?? []) as TalentRow[]).map((r) => ({
    member: toMember({ id: r.profile_id, handle: r.handle, display_name: r.display_name, avatar: r.avatar, location: r.location, platform_role: 'member',
      profile_roles: r.roles.map((x) => ({ role_id: x.roleId, rank: x.rank, display_label: x.displayLabel })) } as never),
    listing: toListing({ ...r, listed: true }),
  }));
};

export const contactListing: typeof Mock.contactListing = async (_claimed, memberId, input) => {
  const r = await rpc<string>('contact_listing', { member: memberId, project: input.project, message: input.message });
  return r.ok ? { ok: true, value: true } : r;
};

export const myContacts: typeof Mock.myContacts = async (claimed) => {
  const me = uid(claimed);
  if (!me) return [];
  const { data } = await db().from('talent_contacts').select('id, project, message, created_at, read_at, sender:profiles!talent_contacts_from_id_fkey(id, handle, display_name, avatar)').eq('to_id', me).order('created_at', { ascending: false });
  return ((data ?? []) as unknown as { id: string; project: string; message: string; created_at: string; read_at: string | null; sender: CardRow }[])
    .map((c): TalentContact => ({ id: c.id, from: toCard(c.sender), project: c.project, message: c.message, createdAt: c.created_at, readAt: c.read_at }));
};

// Polls and questions ----------------------------------------------------------------------------------------

export const getPostExtra: typeof Mock.getPostExtra = async (_claimed, postId) => {
  const { data } = await db().from('posts').select('kind, title, category_id').eq('id', postId).maybeSingle();
  return { kind: (data?.kind ?? 'post') as PostKind, title: data?.title ?? null, categoryId: data?.category_id ?? null };
};

export const createPoll: typeof Mock.createPoll = async (_claimed, postId, options, closesAt) => {
  const errors = pollProblems(options, closesAt);
  if (errors.length) return { ok: false, errors };
  const r = await rpc<null>('create_poll', { post: postId, options: options.map((o) => o.trim()).filter(Boolean), closes_at: closesAt });
  return r.ok ? { ok: true, value: true } : r;
};

export const getPoll: typeof Mock.getPoll = async (_claimed, postId) => {
  const { data, error } = await db().rpc('poll_results', { post: postId });
  if (error || !data) return null;
  const p = data as Poll;
  return { ...p, total: p.total == null ? null : Number(p.total), options: (p.options ?? []).map((o) => ({ ...o, votes: o.votes == null ? null : Number(o.votes) })) };
};

export const voteInPoll: typeof Mock.voteInPoll = async (_claimed, postId, choice) => {
  const r = await rpc<null>('vote_in_poll', { post: postId, choice });
  return r.ok ? { ok: true, value: true } : r;
};

export const askQuestion: typeof Mock.askQuestion = async (_claimed, postId) => {
  const r = await rpc<null>('ask_question', { post: postId });
  return r.ok ? { ok: true, value: true } : r;
};

export const getQuestion: typeof Mock.getQuestion = async (claimed, postId) => {
  const { data: p } = await db().from('posts').select('kind, best_answer_id').eq('id', postId).maybeSingle();
  if (!p || p.kind !== 'question') return null;
  const { data: votes } = await db().from('answer_votes').select('comment_id, profile_id, comments!inner(post_id)').eq('comments.post_id', postId);
  const out: QuestionState['votes'] = {};
  for (const v of (votes ?? []) as { comment_id: string; profile_id: string }[]) {
    const cur = out[v.comment_id] ?? { count: 0, mine: false };
    out[v.comment_id] = { count: cur.count + 1, mine: cur.mine || v.profile_id === uid(claimed) };
  }
  return { bestAnswerId: p.best_answer_id ?? null, votes: out };
};

export const voteAnswer: typeof Mock.voteAnswer = async (claimed, _postId, commentId, up) => {
  const me = uid(claimed);
  if (!me) return fail('Sign in to vote.');
  const { error } = up
    ? await db().from('answer_votes').insert({ comment_id: commentId, profile_id: me })
    : await db().from('answer_votes').delete().eq('comment_id', commentId).eq('profile_id', me);
  return error ? fail(/row-level security/.test(error.message) ? 'You can’t vote up your own answer.' : error) : { ok: true, value: true };
};

export const chooseBestAnswer: typeof Mock.chooseBestAnswer = async (_claimed, postId, commentId) => {
  const r = await rpc<null>('choose_best_answer', { post: postId, answer: commentId });
  return r.ok ? { ok: true, value: true } : r;
};

// Resource library -------------------------------------------------------------------------------------------

interface VersionRow { version: number; file_name: string; link_url: string | null; file_path: string | null; size_bytes: number | null; note: string; created_at: string }
interface ResourceRow { id: string; title: string; description: string; category_id: string; min_tier: Resource['minTier']; current_version: number; updated_at: string; image?: { path?: string; url?: string; focusX?: number; focusY?: number; zoom?: number } | null; resource_versions?: VersionRow[] }
const toVersion = (v: VersionRow): ResourceVersion => ({ version: v.version, fileName: v.file_name, linkUrl: v.link_url, filePath: v.file_path, sizeBytes: v.size_bytes, note: v.note, createdAt: v.created_at });

export const listResources: typeof Mock.listResources = async (claimed) => {
  if (!uid(claimed)) return null;
  const { data, error } = await db().from('resources').select('*, resource_versions(*)').is('trashed_at', null).order('title');
  if (error) return null;
  return ((data ?? []) as ResourceRow[]).map((r) => {
    const versions = (r.resource_versions ?? []).map(toVersion).sort((a, b) => b.version - a.version);
    const src = pictureSrc(r.image);
    const image = src ? { src, focusX: r.image?.focusX ?? 50, focusY: r.image?.focusY ?? 50, zoom: r.image?.zoom ?? 1 } : null;
    return { id: r.id, title: r.title, description: r.description, categoryId: r.category_id, minTier: r.min_tier, currentVersion: r.current_version, updatedAt: r.updated_at, versions, canOpen: versions.length > 0, image };
  });
};

export const addResource: typeof Mock.addResource = async (_claimed, input) => {
  if (!/^https:\/\/\S+$/.test(input.linkUrl.trim())) return fail('Add a link that starts with https://.');
  const { data, error } = await db().from('resources').insert({ title: input.title.trim(), description: input.description.trim(), category_id: input.categoryId, min_tier: input.minTier }).select('*').single();
  if (error) return fail(/row-level security/.test(error.message) ? 'Only the community team can add resources.' : error);
  const v = await db().from('resource_versions').insert({ resource_id: data.id, version: 1, link_url: input.linkUrl.trim(), file_name: input.fileName.trim() || input.title.trim(), note: input.note.trim() });
  if (v.error) return fail(v.error);
  const row = data as ResourceRow;
  return { ok: true, value: { id: row.id, title: row.title, description: row.description, categoryId: row.category_id, minTier: row.min_tier, currentVersion: 1, updatedAt: row.updated_at, versions: [], canOpen: true } };
};

const onlyTeam = (error: PostgrestError | null, what: string): WriteResult<true> | null => (error ? fail(/row-level security|permission denied/.test(error.message) ? `Only the community team can ${what}.` : error) : null);

/** Staff edit a resource (Joey, 2026-11-15); the database logs who changed it. */
export const updateResource: typeof Mock.updateResource = async (_claimed, resourceId, input) => {
  const problems = resourceEditProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().from('resources').update({ title: input.title.trim(), description: input.description.trim(), category_id: input.categoryId, min_tier: input.minTier }).eq('id', resourceId).select('id');
  return onlyTeam(error, 'edit resources') ?? (data?.length ? { ok: true, value: true } : fail('Only the community team can edit resources.'));
};

export const setResourceImage: typeof Mock.setResourceImage = async (_claimed, resourceId, image) => {
  const { data, error } = await db().from('resources').update({ image: image ? toPictureJson(image) : null }).eq('id', resourceId).select('id');
  return onlyTeam(error, 'change a resource’s picture') ?? (data?.length ? { ok: true, value: true } : fail('Only the community team can change a resource’s picture.'));
};

/** To the Trash, where the Super Admin can bring it back. */
export const removeResource: typeof Mock.removeResource = async (_claimed, resourceId) => {
  const { error } = await db().rpc('remove_resource', { resource: resourceId });
  return error ? fail(error) : { ok: true, value: true };
};

export const addResourceVersion: typeof Mock.addResourceVersion = async (_claimed, resourceId, input) => {
  const { data: r } = await db().from('resources').select('current_version').eq('id', resourceId).single();
  if (!r) return fail('This resource isn’t available.');
  const { error } = await db().from('resource_versions').insert({ resource_id: resourceId, version: r.current_version + 1, link_url: input.linkUrl.trim(), file_name: input.fileName.trim(), note: input.note.trim() });
  return error ? fail(error) : { ok: true, value: true };
};

/** A file opens through a link that works for five minutes; a link resource opens as is. */
export const resourceDownload: typeof Mock.resourceDownload = async (_claimed, _resourceId, version) => {
  if (version.linkUrl) return version.linkUrl;
  if (!version.filePath) return null;
  const cfg = mediaConfig();
  if (cfg.backend === 'r2') {
    try { return (await signWithWorker(cfg, (await mediaSession())?.token ?? null, 'resources', version.filePath, 300, version.fileName)).url; } catch { return null; }
  }
  const { data } = await db().storage.from('resources').createSignedUrl(version.filePath, 300, { download: version.fileName });
  return data?.signedUrl ?? null;
};

// Discussions -------------------------------------------------------------------------------------------------

export const listDiscussionCategories: typeof Mock.listDiscussionCategories = async (spaceId) => {
  const { data } = await db().from('discussion_categories').select('id, space_id, name, description').eq('space_id', spaceId).order('position').order('name');
  return ((data ?? []) as { id: string; space_id: string; name: string; description: string }[]).map((c): DiscussionCategory => ({ id: c.id, spaceId: c.space_id, name: c.name, description: c.description }));
};

export const addDiscussionCategory: typeof Mock.addDiscussionCategory = async (_claimed, spaceId, name, description = '') => {
  const { data, error } = await db().from('discussion_categories').insert({ space_id: spaceId, name: name.trim(), description: description.trim() }).select('id, space_id, name, description').single();
  if (error) return fail(error.code === '23505' ? 'There’s already a category with that name.' : /row-level security/.test(error.message) ? 'Only this Room’s moderators can add categories.' : error);
  return { ok: true, value: { id: data.id, spaceId: data.space_id, name: data.name, description: data.description } };
};

export const listDiscussions: typeof Mock.listDiscussions = async (_claimed, spaceId, categoryId) => {
  const { data, error } = await db().rpc('space_discussions', { space: spaceId, category: categoryId ?? null });
  if (error) return null;
  return ((data ?? []) as { post_id: string; title: string; category_id: string | null; author_id: string; created_at: string; replies: number; last_activity: string; pinned: boolean }[])
    .map((t): DiscussionThread => ({ postId: t.post_id, title: t.title, categoryId: t.category_id, authorId: t.author_id, createdAt: t.created_at, replies: Number(t.replies), lastActivity: t.last_activity, pinned: t.pinned }));
};

export const markDiscussion: typeof Mock.markDiscussion = async (_claimed, postId, input) => {
  const { error } = await db().from('posts').update({ kind: 'discussion', title: input.title.trim(), category_id: input.categoryId }).eq('id', postId);
  return error ? fail(error) : { ok: true, value: true };
};

// Discovery ---------------------------------------------------------------------------------------------------

export const getDiscoverySettings: typeof Mock.getDiscoverySettings = async () => {
  const { data } = await db().from('discovery_settings').select('sections').maybeSingle();
  return ((data?.sections ?? []) as DiscoverySection[]).map((s) => ({ ...s, hidden: Boolean(s.hidden) }));
};

export const saveDiscoverySettings: typeof Mock.saveDiscoverySettings = async (_claimed, sections) => {
  const r = await rpc<null>('save_discovery_settings', { sections });
  return r.ok ? { ok: true, value: sections } : r;
};

export const membersNear: typeof Mock.membersNear = async (_claimed, roleId) => {
  const { data } = await db().rpc('members_near', { role: roleId ?? null });
  const rows = (data ?? []) as (CardRow & { location: string })[];
  // Roles are public; one more read fetches them for the cards (milestone 9: Discover shows each member's roles).
  const { data: roleRows } = rows.length
    ? await db().from('profile_roles').select('profile_id, role_id, rank, display_label').in('profile_id', rows.map((m) => m.id))
    : { data: [] };
  const rolesFor = (id: string) => ((roleRows ?? []) as { profile_id: string; role_id: string; rank: 1 | 2 | 3; display_label: string | null }[])
    .filter((r) => r.profile_id === id).sort((a, b) => a.rank - b.rank)
    .map((r) => ({ roleId: r.role_id, rank: r.rank, ...(r.display_label ? { displayLabel: r.display_label } : {}) }));
  return rows.map((m): NearbyMember => ({ ...toCard(m), location: m.location, roles: rolesFor(m.id) }));
};

// Who's online. Only people with "Show when I'm online" on announce themselves. The presence switch picks Cloudflare's
// Durable Object (presenceSocket.ts) or the Supabase Realtime channel; the channel is also the automatic fallback.

export const watchOnline: typeof Mock.watchOnline = (viewerId, showOnline, onChange) => {
  const cfg = presenceConfig();
  if (cfg.backend !== 'cloudflare') return watchOnlineSupabase(viewerId, showOnline, onChange);
  return watchOnlineCloudflare(cfg.url, viewerId, showOnline, onChange, {
    token: async () => (await db().auth.getSession()).data.session?.access_token ?? null,
    fallback: () => watchOnlineSupabase(viewerId, showOnline, onChange),
  });
};

const watchOnlineSupabase: typeof Mock.watchOnline = (viewerId, showOnline, onChange) => {
  const channel = db().channel('online-now', { config: { presence: { key: viewerId ?? 'visitor' } } });
  channel.on('presence', { event: 'sync' }, () => {
    const ids = new Set(Object.keys(channel.presenceState()).filter((k) => k !== 'visitor'));
    onChange(ids);
  }).subscribe(async (status) => {
    if (status === 'SUBSCRIBED' && viewerId && showOnline) await channel.track({ at: new Date().toISOString() });
  });
  return () => { void db().removeChannel(channel); };
};

export const resetDemoCommunity = () => {};
