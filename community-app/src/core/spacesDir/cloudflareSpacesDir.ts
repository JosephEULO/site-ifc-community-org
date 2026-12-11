/**
 * The Spaces page's extras on the Cloudflare data service (piece 3 of App-Switch-Map.md). The data service follows the
 * same rules as supabase/migrations/20261116170000_spaces_directory.sql; these only shape rows, as supabaseSpacesDir.ts does.
 */
import { pictureSrc } from '../api/supabaseApi';
import { call, read, type DataError } from '../api/cloudflareClient';
import type { MemberCard } from '../collab/types';
import type { WriteResult } from '../profile/schema';
import type * as Mock from './mockSpacesDir';
import { requestProblems, type SpaceRequest } from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
interface CardJson { id: string; handle: string; display_name: string; avatar: { url?: string; path?: string } | null }
const card = (r: CardJson | null | undefined): MemberCard | null =>
  r ? { id: r.id, handle: r.handle, displayName: r.display_name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: r.display_name, src: pictureSrc(r.avatar) } } : null;
const done = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));

export const getSpaceDirectory: typeof Mock.getSpaceDirectory = async () =>
  (await read<{ id: string; topics: string[]; featuredRank: number | null; activeScore: number; hasNew: boolean; faces: CardJson[] }[]>('/spaces/directory'))
    .map((r) => ({ ...r, faces: r.faces.map(card).filter((c): c is MemberCard => Boolean(c)) }));

export const markSpaceRead: typeof Mock.markSpaceRead = async (claimed, spaceId) => {
  if (claimed.member) await call(`/spaces/${encodeURIComponent(spaceId)}/read`, { body: {} });
};

export const saveSpaceTopics: typeof Mock.saveSpaceTopics = async (_claimed, spaceId, topics) =>
  done(await call<string[]>(`/spaces/${encodeURIComponent(spaceId)}/topics`, { body: { topics } }));

export const saveFeaturedSpaces: typeof Mock.saveFeaturedSpaces = async (_claimed, spaceIds) => {
  const r = await call('/spaces/featured', { body: { spaces: spaceIds } });
  return r.ok ? { ok: true, value: undefined } : fail(r.error);
};

interface RequestRow {
  id: string; name: string; tagline: string; description: string; visibility: SpaceRequest['visibility']; topics: string[]; reason: string;
  status: SpaceRequest['status']; note: string; created_at: string; requester: CardJson | null; space: { slug: string } | null;
}
const toRequest = (r: RequestRow): SpaceRequest => ({
  id: r.id, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility, topics: r.topics, reason: r.reason,
  status: r.status, note: r.note, createdAt: r.created_at, requestedBy: card(r.requester), spaceSlug: r.space?.slug ?? null,
});

export const requestSpace: typeof Mock.requestSpace = async (_claimed, input) => {
  const problems = requestProblems(input);
  if (problems.length) return { ok: false, errors: problems };
  return done(await call<string>('/space-requests', { body: { name: input.name, tagline: input.tagline, description: input.description,
    visibility: input.visibility, topics: input.topics, reason: input.reason } }));
};

export const getMySpaceRequests: typeof Mock.getMySpaceRequests = async (claimed) => {
  if (!claimed.member) return [];
  const r = await call<RequestRow[]>('/space-requests');
  return r.ok ? r.value.map(toRequest) : [];
};

export const listSpaceRequests: typeof Mock.listSpaceRequests = async () => {
  const r = await call<RequestRow[]>('/space-requests?all=1');
  return (r.ok ? r.value.map(toRequest) : []).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
};

export const reviewSpaceRequest: typeof Mock.reviewSpaceRequest = async (_claimed, requestId, approve, note) =>
  done(await call<{ status: 'approved' | 'declined'; slug?: string }>(`/space-requests/${encodeURIComponent(requestId)}/review`, { body: { approve, note } }));

export const inviteToSpace: typeof Mock.inviteToSpace = async (_claimed, spaceId, memberId, note) =>
  done(await call<string>(`/spaces/${encodeURIComponent(spaceId)}/invite-member`, { body: { member: memberId, note } }));

export const getMySpaceInvites: typeof Mock.getMySpaceInvites = async (claimed) => {
  if (!claimed.member) return [];
  type Row = { id: string; note: string; createdAt: string; invitedBy: CardJson | null;
    space: { id: string; slug: string; name: string; tagline: string; visibility: SpaceRequest['visibility']; cover: { url?: string; path?: string } | null; memberCount: number } };
  const r = await call<Row[]>('/space-invites/mine');
  if (!r.ok) return [];
  return r.value.map((x) => ({ id: x.id, note: x.note, createdAt: x.createdAt, invitedBy: card(x.invitedBy),
    space: { ...x.space, cover: { from: '#2a2118', to: '#0b0b0d', alt: x.space.name, src: pictureSrc(x.space.cover) } } }));
};

export const listSentSpaceInvites: typeof Mock.listSentSpaceInvites = async (_claimed, spaceId) => {
  const r = await call<{ id: string; created_at: string; invitee: CardJson | null }[]>(`/spaces/${encodeURIComponent(spaceId)}/sent-invites`);
  return r.ok ? r.value.map((x) => ({ id: x.id, createdAt: x.created_at, invitee: card(x.invitee) })) : [];
};

export const respondSpaceInvite: typeof Mock.respondSpaceInvite = async (_claimed, inviteId, accept) =>
  done(await call<{ status: 'accepted' | 'declined'; slug: string }>(`/space-invites/${encodeURIComponent(inviteId)}/respond`, { body: { accept } }));

export const cancelSpaceInvite: typeof Mock.cancelSpaceInvite = async (_claimed, inviteId) => {
  const r = await call(`/space-invites/${encodeURIComponent(inviteId)}/cancel`, { body: {} });
  return r.ok ? { ok: true, value: undefined } : fail(r.error);
};
