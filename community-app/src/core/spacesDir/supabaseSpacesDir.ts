/**
 * The Spaces page's extras on the real backend. Row-level security and the functions in
 * supabase/migrations/20261116170000_spaces_directory.sql decide everything; these only shape rows.
 */
import type { PostgrestError } from '@supabase/supabase-js';
import { pictureSrc } from '../api/supabaseApi';
import { supabase } from '../api/supabaseClient';
import type { MemberCard } from '../collab/types';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockSpacesDir';
import { requestProblems, type SpaceRequest } from './types';

const db = () => supabase();
const fail = <T,>(e: PostgrestError | string | null | undefined): WriteResult<T> => ({ ok: false, errors: [typeof e === 'string' ? e : e?.message ?? 'That didn’t work. Try again.'] });
interface CardJson { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null }
const card = (r: CardJson | null | undefined): MemberCard | null =>
  r ? { id: r.id, handle: r.handle, displayName: r.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.display_name, src: pictureSrc(r.avatar) } } : null;

export const getSpaceDirectory: typeof Mock.getSpaceDirectory = async () => {
  const { data, error } = await db().rpc('space_directory');
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; topics: string[]; featuredRank: number | null; activeScore: number; hasNew: boolean; faces: CardJson[] }[])
    .map((r) => ({ ...r, faces: r.faces.map(card).filter((c): c is MemberCard => Boolean(c)) }));
};

export const markSpaceRead: typeof Mock.markSpaceRead = async (claimed, spaceId) => {
  if (claimed.member) await db().rpc('mark_space_read', { space: spaceId });
};

export const saveSpaceTopics: typeof Mock.saveSpaceTopics = async (_claimed, spaceId, topics) => {
  const { data, error } = await db().rpc('save_space_topics', { space: spaceId, topics });
  return error ? fail(error) : { ok: true, value: (data ?? []) as string[] };
};

export const saveFeaturedSpaces: typeof Mock.saveFeaturedSpaces = async (_claimed, spaceIds) => {
  const { error } = await db().rpc('save_featured_spaces', { spaces: spaceIds });
  return error ? fail(error) : { ok: true, value: undefined };
};

interface RequestRow {
  id: string; name: string; tagline: string; description: string; visibility: SpaceRequest['visibility']; topics: string[]; reason: string;
  status: SpaceRequest['status']; note: string; created_at: string; requester: CardJson | null; space: { slug: string } | null;
}
const REQUEST_SELECT = 'id, name, tagline, description, visibility, topics, reason, status, note, created_at, requester:profiles!space_requests_requested_by_fkey(id, handle, display_name, avatar), space:spaces(slug)';
const toRequest = (r: RequestRow): SpaceRequest => ({
  id: r.id, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility, topics: r.topics, reason: r.reason,
  status: r.status, note: r.note, createdAt: r.created_at, requestedBy: card(r.requester), spaceSlug: r.space?.slug ?? null,
});

export const requestSpace: typeof Mock.requestSpace = async (_claimed, input) => {
  const problems = requestProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await db().rpc('request_space', { name: input.name, tagline: input.tagline, description: input.description,
    visibility: input.visibility, topics: input.topics, reason: input.reason });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const getMySpaceRequests: typeof Mock.getMySpaceRequests = async (claimed) => {
  if (!claimed.member) return [];
  const { data } = await db().from('space_requests').select(REQUEST_SELECT).eq('requested_by', claimed.member.id).order('created_at', { ascending: false }).returns<RequestRow[]>();
  return (data ?? []).map(toRequest);
};

export const listSpaceRequests: typeof Mock.listSpaceRequests = async () => {
  const { data } = await db().from('space_requests').select(REQUEST_SELECT).order('created_at', { ascending: false }).limit(100).returns<RequestRow[]>();
  return (data ?? []).map(toRequest).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
};

export const reviewSpaceRequest: typeof Mock.reviewSpaceRequest = async (_claimed, requestId, approve, note) => {
  const { data, error } = await db().rpc('review_space_request', { request: requestId, approve, note });
  return error ? fail(error) : { ok: true, value: data as { status: 'approved' | 'declined'; slug?: string } };
};

export const inviteToSpace: typeof Mock.inviteToSpace = async (_claimed, spaceId, memberId, note) => {
  const { data, error } = await db().rpc('invite_to_space', { space: spaceId, member: memberId, note });
  return error ? fail(error) : { ok: true, value: data as string };
};

export const getMySpaceInvites: typeof Mock.getMySpaceInvites = async (claimed) => {
  if (!claimed.member) return [];
  const { data, error } = await db().rpc('my_space_invites');
  if (error) return [];
  type Row = { id: string; note: string; createdAt: string; invitedBy: CardJson | null;
    space: { id: string; slug: string; name: string; tagline: string; visibility: SpaceRequest['visibility']; cover: { url?: string; path?: string } | null; memberCount: number } };
  return ((data ?? []) as Row[]).map((r) => ({ id: r.id, note: r.note, createdAt: r.createdAt, invitedBy: card(r.invitedBy),
    space: { ...r.space, cover: { from: '#2a2118', to: '#0b0b0d', alt: r.space.name, src: pictureSrc(r.space.cover) } } }));
};

export const listSentSpaceInvites: typeof Mock.listSentSpaceInvites = async (_claimed, spaceId) => {
  const { data } = await db().from('space_member_invites').select('id, created_at, invitee:profiles!space_member_invites_invitee_id_fkey(id, handle, display_name, avatar)')
    .eq('space_id', spaceId).eq('status', 'pending').order('created_at').returns<{ id: string; created_at: string; invitee: CardJson | null }[]>();
  return (data ?? []).map((r) => ({ id: r.id, createdAt: r.created_at, invitee: card(r.invitee) }));
};

export const respondSpaceInvite: typeof Mock.respondSpaceInvite = async (_claimed, inviteId, accept) => {
  const { data, error } = await db().rpc('respond_space_invite', { invite: inviteId, accept });
  return error ? fail(error) : { ok: true, value: data as { status: 'accepted' | 'declined'; slug: string } };
};

export const cancelSpaceInvite: typeof Mock.cancelSpaceInvite = async (_claimed, inviteId) => {
  const { error } = await db().rpc('cancel_space_invite', { invite: inviteId });
  return error ? fail(error) : { ok: true, value: undefined };
};
