/**
 * The preview's Green Rooms, with the same rules as cloudflare/data/src/modules/greenRooms.js: one room per inviter,
 * made the first time someone becomes a member through their link while the switch is on; each such member added once
 * (a member who leaves isn't added back); the host can't be added twice; deleted or AI inviters get none; a room in the
 * trash is never replaced. Other members ask to join; the host or a Super Admin answers (a Super Admin's answer is
 * audited). Referrals come from the preview's billing store, plus one seeded inviter so the preview has a room to show.
 * Reading runs the backfill, as the data service's switch-on and scheduled job do.
 */
import { adminStore, spaceStore } from '../api/adminStore';
import { communityStore } from '../api/communityStore';
import { membershipStore } from '../api/membershipStore';
import { store } from '../api/store';
import { demoReferrals, onDemoReferral } from '../billing/mockBilling';
import { isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Member, Space, Viewer } from '../types';
import type { GreenRoomRequest, GreenRoomRequestStatus, GreenRoomState } from './types';

/** The preview's seeded invites: Maya brought in Theo and Rosa. */
const SEEDED: readonly { referrerId: string; referredId: string }[] = [
  { referrerId: 'm-maya', referredId: 'm-theo' },
  { referrerId: 'm-maya', referredId: 'm-rosa' },
];

interface StoredRequest { id: string; spaceId: string; memberId: string; status: GreenRoomRequestStatus; message: string | null; createdAt: string }
let autoAdds = new Set<string>();
let requests: StoredRequest[] = [];
export function resetDemoGreenRooms() { autoAdds = new Set(); requests = []; }

const on = () => adminStore.isModuleOn('green_rooms');
const ok = <T>(value: T): Promise<WriteResult<T>> => Promise.resolve({ ok: true, value });
const fail = (message: string): Promise<WriteResult<null>> => Promise.resolve({ ok: false, errors: [message] });
const realPerson = (id: string): Member | null => {
  const m = store.byId(id);
  return m && !m.deletedAt && !m.isAi && !m.isDemo ? m : null;
};
const key = (spaceId: string, memberId: string) => `${spaceId}:${memberId}`;
/** A notice, as greenRooms.js sends one: never to yourself or a deleted account. */
function notify(memberId: string | undefined, kind: 'green_room_made' | 'green_room_added' | 'green_room_request' | 'green_room_answer', room: Space, actorId?: string, detail?: string) {
  if (!memberId || memberId === actorId || store.byId(memberId)?.deletedAt) return;
  communityStore.addNotification({ memberId, kind, ...(actorId ? { actorId } : {}), spaceId: room.id, link: `/spaces/${room.slug}`, ...(detail ? { detail } : {}) });
}
/** Every Green Room, the ones in the trash too. */
const roomOf = (hostId: string) => spaceStore.withTrashed().find((s) => s.greenRoom?.hostId === hostId);
const liveRoom = (spaceId: string) => spaceStore.all().find((s) => s.id === spaceId && s.greenRoom);
const slugFor = (name: string) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'green-room';
  let slug = base; let n = 1;
  while (spaceStore.withTrashed().some((s) => s.slug === slug)) slug = `${base}-${++n}`;
  return slug;
};

function ensureRoom(hostId: string): Space | null {
  const existing = roomOf(hostId);
  if (existing) return spaceStore.all().some((s) => s.id === existing.id) ? existing : null;
  const host = realPerson(hostId);
  if (!host) return null;
  const name = `${host.displayName}'s Green Room`;
  const space: Space = {
    id: `green-room-${host.id}`, slug: slugFor(name), name, tagline: 'Green Room',
    description: `The people who joined the Collective through ${host.displayName}'s invite.`,
    visibility: 'application', accent: 'tungsten', memberCount: 0, moderatorIds: [host.id],
    cover: { from: '#2f5d46', to: '#0d0c0b', alt: '', angle: 135 },
    greenRoom: { hostId: host.id, hostName: host.displayName },
  };
  adminStore.addSpace(space);
  membershipStore.addToGreenRoom(host.id, space.id);
  notify(host.id, 'green_room_made', space);
  return space;
}

function addMember(room: Space, memberId: string): boolean {
  if (memberId === room.greenRoom?.hostId || !realPerson(memberId) || autoAdds.has(key(room.id, memberId))) return false;
  autoAdds.add(key(room.id, memberId));
  membershipStore.addToGreenRoom(memberId, room.id);
  requests = requests.map((r) => (r.spaceId === room.id && r.memberId === memberId && r.status === 'waiting' ? { ...r, status: 'accepted' } : r));
  notify(memberId, 'green_room_added', room, room.greenRoom?.hostId, room.greenRoom?.hostName);
  return true;
}

function handle(referrerId: string, referredId: string) {
  if (!on()) return;
  const room = ensureRoom(referrerId);
  if (room) addMember(room, referredId);
}
onDemoReferral(handle);

/** The backfill: every referral not handled yet, by the same rules. Nothing while the switch is off. */
export function syncDemoGreenRooms() {
  if (!on()) return;
  for (const r of [...SEEDED, ...demoReferrals()]) {
    const room = roomOf(r.referrerId);
    if (room && autoAdds.has(key(room.id, r.referredId))) continue;
    handle(r.referrerId, r.referredId);
  }
}

const hosts = (viewer: Viewer, room: Space) => Boolean(viewer.member && (viewer.member.id === room.greenRoom?.hostId || room.moderatorIds?.includes(viewer.member.id)));

export async function getGreenRoomState(viewer: Viewer, spaceId: string): Promise<GreenRoomState | null> {
  syncDemoGreenRooms();
  const room = liveRoom(spaceId);
  if (!room || !viewer.member || (!on() && !isSuperAdmin(viewer))) return null;
  const me = viewer.member.id;
  const isHost = hosts(viewer, room);
  const canManage = isHost || isSuperAdmin(viewer);
  const isMember = membershipStore.has(me, room.id);
  const host = store.byId(room.greenRoom!.hostId);
  const mine = requests.filter((r) => r.spaceId === room.id && r.memberId === me).at(-1);
  const waiting: GreenRoomRequest[] = canManage ? requests.filter((r) => r.spaceId === room.id && r.status === 'waiting').flatMap((r) => {
    const m = store.byId(r.memberId);
    return m && !m.deletedAt ? [{ id: r.id, message: r.message, createdAt: r.createdAt, member: { id: m.id, handle: m.handle, displayName: m.displayName } }] : [];
  }) : [];
  return {
    spaceId: room.id, host: host ? { id: host.id, handle: host.handle, displayName: host.displayName } : null, on: on(), isHost, canManage,
    isMember, addedAutomatically: isMember && autoAdds.has(key(room.id, me)), myRequest: mine?.status ?? null, requests: waiting,
  };
}

export async function askToJoinGreenRoom(viewer: Viewer, spaceId: string, message: string): Promise<WriteResult<null>> {
  if (!on()) return fail('Green Rooms are switched off right now.');
  const room = liveRoom(spaceId);
  if (!room) return fail('Green Room not found.');
  if (!viewer.member || viewer.member.deletedAt || viewer.member.isAi) return fail('Join the Collective to ask to join a Green Room.');
  if (hosts(viewer, room)) return fail('You host this Green Room.');
  if (membershipStore.has(viewer.member.id, room.id)) return fail('You’re already in this Green Room.');
  if (message.trim().length > 500) return fail('Keep your note to 500 characters.');
  if (requests.some((r) => r.spaceId === room.id && r.memberId === viewer.member!.id && r.status === 'waiting')) return fail('You already asked to join. The host will answer soon.');
  requests = [...requests, { id: crypto.randomUUID(), spaceId: room.id, memberId: viewer.member.id, status: 'waiting', message: message.trim() || null, createdAt: new Date().toISOString() }];
  notify(room.greenRoom?.hostId, 'green_room_request', room, viewer.member.id);
  return ok(null);
}

export async function withdrawGreenRoomRequest(viewer: Viewer, spaceId: string): Promise<WriteResult<null>> {
  const r = requests.find((x) => x.spaceId === spaceId && x.memberId === viewer.member?.id && x.status === 'waiting');
  if (!r) return fail('There is no request to take back.');
  requests = requests.map((x) => (x === r ? { ...x, status: 'withdrawn' } : x));
  return ok(null);
}

export async function answerGreenRoomRequest(viewer: Viewer, requestId: string, accept: boolean): Promise<WriteResult<null>> {
  if (!on() && !isSuperAdmin(viewer)) return fail('Green Rooms are switched off right now.');
  const req = requests.find((r) => r.id === requestId);
  const room = req ? liveRoom(req.spaceId) : undefined;
  if (!req || !room) return fail('Request not found.');
  const isHost = hosts(viewer, room);
  if (!isHost && !isSuperAdmin(viewer)) return fail('Only the host of this Green Room can answer requests.');
  if (req.status !== 'waiting') return fail('This request was already answered.');
  requests = requests.map((r) => (r === req ? { ...r, status: accept ? 'accepted' : 'declined' } : r));
  if (accept) membershipStore.addToGreenRoom(req.memberId, room.id);
  notify(req.memberId, 'green_room_answer', room, viewer.member?.id, accept ? 'accepted' : 'declined');
  if (!isHost && viewer.member) {
    adminStore.log({ actorId: viewer.member.id, area: 'space', summary: `${accept ? 'Approved' : 'Declined'} a request to join ${room.name}` });
  }
  return ok(null);
}
