/** The Spaces page's extras in the preview (Joey's mockup 07, 2026-11-16). The live site's twin is ./supabaseSpacesDir.ts. */
import { adminStore, spaceStore } from '../api/adminStore';
import { buildViewer, createSpace } from '../api/mockApi';
import { communityStore } from '../api/communityStore';
import { membershipStore } from '../api/membershipStore';
import { postStore } from '../api/postStore';
import { store } from '../api/store';
import type { MemberCard } from '../collab/types';
import { DEMO_FEATURED_SPACES, DEMO_SPACE_FACES, DEMO_SPACE_TOPICS } from '../demo/content';
import { canModerate, canModerateInSpace, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { NotificationKind, Viewer } from '../types';
import { readKey, saveSpacesDirState, spacesDirState } from './mockStore';
import { cleanTopics, FEATURED_LIMIT, PENDING_REQUEST_LIMIT, requestProblems, TOPIC_LIMIT, type SpaceDirEntry, type SpaceInviteView, type SpaceRequest, type SpaceRequestInput } from './types';

const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), 60));
const fail = <T,>(msg: string): Promise<WriteResult<T>> => delay({ ok: false, errors: [msg] });
const ok = <T,>(value: T): Promise<WriteResult<T>> => delay({ ok: true, value });
const trusted = (claimed: Viewer) => buildViewer(claimed.member?.id ?? null);
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const demoOn = () => adminStore.isModuleOn('demo_content');
const cardOf = (id: string | null | undefined): MemberCard | null => {
  const m = id ? store.byId(id) : undefined;
  return m ? { id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar } : null;
};
function notify(memberId: string, kind: NotificationKind, actorId: string | undefined, link: string, detail?: string) {
  if (memberId === actorId) return;
  communityStore.addNotification({ memberId, kind, actorId, link, ...(detail ? { detail } : {}) });
}

export function getSpaceDirectory(claimed: Viewer): Promise<SpaceDirEntry[]> {
  const v = trusted(claimed);
  const st = spacesDirState();
  const featured = st.featured ?? (demoOn() ? DEMO_FEATURED_SPACES : []);
  const since = Date.now() - 30 * 86_400_000;
  const posts = postStore.all();
  return delay(spaceStore.all().map((s) => {
    const own = posts.filter((p) => p.spaceId === s.id && !p.hiddenAt);
    const joined = Boolean(v.member && v.spaceIds.includes(s.id));
    const read = v.member ? st.reads[readKey(v.member.id, s.id)] : undefined;
    const faceIds = s.isDemo ? DEMO_SPACE_FACES[s.id] ?? [] : membershipStore.membersOf(s.id).slice(-3).reverse();
    const rank = featured.indexOf(s.id);
    return {
      id: s.id,
      topics: st.topics[s.id] ?? DEMO_SPACE_TOPICS[s.id] ?? [],
      featuredRank: rank >= 0 ? rank + 1 : null,
      activeScore: s.isDemo ? Math.round(s.memberCount / 100) : own.filter((p) => Date.parse(p.createdAt) > since).length,
      hasNew: joined && own.some((p) => p.authorId !== v.member!.id && (!read || p.createdAt > read)),
      faces: v.member ? faceIds.map(cardOf).filter((c): c is MemberCard => Boolean(c)) : [],
    };
  }));
}

export function markSpaceRead(claimed: Viewer, spaceId: string): Promise<void> {
  const v = trusted(claimed);
  if (v.member && v.spaceIds.includes(spaceId)) saveSpacesDirState({ reads: { ...spacesDirState().reads, [readKey(v.member.id, spaceId)]: new Date().toISOString() } });
  return delay(undefined);
}

export function saveSpaceTopics(claimed: Viewer, spaceId: string, topics: string[]): Promise<WriteResult<string[]>> {
  const v = trusted(claimed);
  const space = spaceStore.byId(spaceId);
  if (!space) return fail('That Space isn’t here.');
  if (!canModerateInSpace(v, space)) return fail('Only the team or this Space’s moderators can set its topics.');
  const cleaned = cleanTopics(topics);
  if (cleaned.length > TOPIC_LIMIT) return fail('A Space can have up to 5 topics.');
  saveSpacesDirState({ topics: { ...spacesDirState().topics, [spaceId]: cleaned } });
  return ok(cleaned);
}

export function saveFeaturedSpaces(claimed: Viewer, spaceIds: string[]): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  if (!canModerate(v)) return fail('Only the team can pick featured Spaces.');
  const picked = [...new Set(spaceIds)];
  if (picked.length > FEATURED_LIMIT) return fail('Feature up to 8 Spaces.');
  if (picked.some((id) => { const s = spaceStore.byId(id); return !s || s.slug === 'lab' || s.id === 'space-collective'; })) return fail('Only Spaces (not the Lounge or the Lab) can be featured.');
  saveSpacesDirState({ featured: picked });
  adminStore.log({ actorId: v.member!.id, area: 'space', summary: 'Changed featured Spaces', detail: `${picked.length} featured` });
  return ok(undefined);
}

const toRequest = (r: ReturnType<typeof spacesDirState>['requests'][number]): SpaceRequest => ({
  id: r.id, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility, topics: r.topics, reason: r.reason,
  status: r.status, note: r.note, requestedBy: cardOf(r.requestedBy), createdAt: r.createdAt,
  spaceSlug: r.spaceId ? spaceStore.byId(r.spaceId)?.slug ?? null : null,
});

export function requestSpace(claimed: Viewer, input: SpaceRequestInput): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  const me = v.member;
  if (!me || me.isAi) return fail('Join the Collective to request a Space.');
  const problems = requestProblems(input);
  if (problems.length) return delay({ ok: false, errors: problems });
  const st = spacesDirState();
  if (st.requests.filter((r) => r.requestedBy === me.id && r.status === 'pending').length >= PENDING_REQUEST_LIMIT) {
    return fail('You have 3 requests waiting already. The team will answer those first.');
  }
  if (spaceStore.all().some((s) => s.name.toLowerCase() === input.name.trim().toLowerCase())) return fail('A Space with that name already exists.');
  const id = newId('sreq');
  saveSpacesDirState({ requests: [...st.requests, {
    id, requestedBy: me.id, name: input.name.trim(), tagline: input.tagline.trim(), description: input.description.trim(), visibility: input.visibility,
    topics: cleanTopics(input.topics), reason: input.reason.trim(), status: 'pending', note: '', createdAt: new Date().toISOString(), spaceId: null,
  }] });
  for (const admin of store.all().filter((m) => m.platformRole === 'super_admin')) notify(admin.id, 'space_request', me.id, '/admin/spaces', input.name.trim());
  return ok(id);
}

export function getMySpaceRequests(claimed: Viewer): Promise<SpaceRequest[]> {
  const me = trusted(claimed).member;
  if (!me) return delay([]);
  return delay(spacesDirState().requests.filter((r) => r.requestedBy === me.id).map(toRequest).reverse());
}

export function listSpaceRequests(claimed: Viewer): Promise<SpaceRequest[]> {
  if (!isSuperAdmin(trusted(claimed))) return delay([]);
  return delay(spacesDirState().requests.map(toRequest).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.createdAt.localeCompare(a.createdAt)));
}

export async function reviewSpaceRequest(claimed: Viewer, requestId: string, approve: boolean, note: string): Promise<WriteResult<{ status: 'approved' | 'declined'; slug?: string }>> {
  const v = trusted(claimed);
  if (!isSuperAdmin(v)) return fail('Only the Super Admin answers Space requests.');
  if (note.length > 500) return fail('Keep the note to 500 characters.');
  const st = spacesDirState();
  const r = st.requests.find((x) => x.id === requestId);
  if (!r) return fail('That request isn’t here.');
  if (r.status !== 'pending') return fail('That request has been answered already.');
  if (!approve) {
    saveSpacesDirState({ requests: st.requests.map((x) => (x.id === r.id ? { ...x, status: 'declined', note: note.trim() } : x)) });
    notify(r.requestedBy, 'space_request_answer', v.member!.id, '/spaces/requests', 'declined');
    adminStore.log({ actorId: v.member!.id, area: 'space', summary: 'Declined a Space request', detail: r.name });
    return { ok: true, value: { status: 'declined' } };
  }
  const made = await createSpace(v, { name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility, moderatorIds: [r.requestedBy], modules: {} });
  if (!made.ok) return made;
  membershipStore.add(r.requestedBy, made.value.id);
  saveSpacesDirState({
    requests: spacesDirState().requests.map((x) => (x.id === r.id ? { ...x, status: 'approved', note: note.trim(), spaceId: made.value.id } : x)),
    topics: { ...spacesDirState().topics, [made.value.id]: r.topics },
  });
  notify(r.requestedBy, 'space_request_answer', v.member!.id, `/spaces/${made.value.slug}`, 'approved');
  return { ok: true, value: { status: 'approved', slug: made.value.slug } };
}

const canInviteTo = (v: Viewer, spaceId: string) => {
  const s = spaceStore.byId(spaceId);
  return Boolean(s && s.slug !== 'lab' && s.id !== 'space-collective' && v.member && (isSuperAdmin(v) || (s.moderatorIds ?? []).includes(v.member.id)));
};

export function inviteToSpace(claimed: Viewer, spaceId: string, memberId: string, note: string): Promise<WriteResult<string>> {
  const v = trusted(claimed);
  if (!canInviteTo(v, spaceId)) return fail('Only this Space’s moderators can invite people to it.');
  const who = store.byId(memberId);
  if (!who || who.isAi || who.deletedAt) return fail('Choose a member to invite.');
  if (membershipStore.has(memberId, spaceId)) return fail('They’re in this Space already.');
  if (note.length > 300) return fail('Keep the note to 300 characters.');
  const st = spacesDirState();
  if (st.invites.some((i) => i.spaceId === spaceId && i.inviteeId === memberId && i.status === 'pending')) return fail('They have an invite to this Space waiting already.');
  const id = newId('sinv');
  saveSpacesDirState({ invites: [...st.invites, { id, spaceId, inviteeId: memberId, invitedBy: v.member!.id, note: note.trim(), status: 'pending', createdAt: new Date().toISOString() }] });
  notify(memberId, 'space_invite', v.member!.id, '/spaces/invites', spaceStore.byId(spaceId)?.name);
  return ok(id);
}

export function getMySpaceInvites(claimed: Viewer): Promise<SpaceInviteView[]> {
  const me = trusted(claimed).member;
  if (!me) return delay([]);
  return delay(spacesDirState().invites.filter((i) => i.inviteeId === me.id && i.status === 'pending').flatMap((i) => {
    const s = spaceStore.byId(i.spaceId);
    return s ? [{ id: i.id, note: i.note, createdAt: i.createdAt, invitedBy: cardOf(i.invitedBy),
      space: { id: s.id, slug: s.slug, name: s.name, tagline: s.tagline, visibility: s.visibility, cover: s.cover, memberCount: membershipStore.membersOf(s.id).length } }] : [];
  }).reverse());
}

/** Personal invites still waiting in a Space you run (shown beside the invite links). */
export function listSentSpaceInvites(claimed: Viewer, spaceId: string): Promise<{ id: string; invitee: MemberCard | null; createdAt: string }[]> {
  const v = trusted(claimed);
  if (!canInviteTo(v, spaceId)) return delay([]);
  return delay(spacesDirState().invites.filter((i) => i.spaceId === spaceId && i.status === 'pending').map((i) => ({ id: i.id, invitee: cardOf(i.inviteeId), createdAt: i.createdAt })));
}

export function respondSpaceInvite(claimed: Viewer, inviteId: string, accept: boolean): Promise<WriteResult<{ status: 'accepted' | 'declined'; slug: string }>> {
  const v = trusted(claimed);
  const st = spacesDirState();
  const i = st.invites.find((x) => x.id === inviteId && x.inviteeId === v.member?.id);
  if (!i) return fail('That invite isn’t here.');
  if (i.status !== 'pending') return fail('That invite has been answered already.');
  const s = spaceStore.byId(i.spaceId);
  if (!s) return fail('That Space is gone.');
  saveSpacesDirState({ invites: st.invites.map((x) => (x.id === i.id ? { ...x, status: accept ? 'accepted' : 'declined' } : x)) });
  if (accept) {
    membershipStore.add(v.member!.id, s.id);
    notify(i.invitedBy, 'invite_accepted', v.member!.id, `/spaces/${s.slug}`, s.name);
  }
  return ok({ status: accept ? 'accepted' : 'declined', slug: s.slug });
}

export function cancelSpaceInvite(claimed: Viewer, inviteId: string): Promise<WriteResult<void>> {
  const v = trusted(claimed);
  const st = spacesDirState();
  const i = st.invites.find((x) => x.id === inviteId);
  if (!i || !(i.invitedBy === v.member?.id || canInviteTo(v, i.spaceId))) return fail('That invite isn’t yours to cancel.');
  if (i.status !== 'pending') return fail('That invite has been answered already.');
  saveSpacesDirState({ invites: st.invites.map((x) => (x.id === i.id ? { ...x, status: 'cancelled' } : x)) });
  return ok(undefined);
}
