// Green Rooms (migrations/0049_green_rooms.sql). When someone becomes a member through a member's invite link (a new
// referrals row: Join's claimReferral in billing.js, or creditCardReferral in inviteFrontSignup.js on POST
// /onboarding/claim), the inviter gets one Room of their own, "<inviter>'s Green Room", and everyone who joins through
// their link is added to it automatically, with a note saying whose room it is and that they can leave any time.
//
// - The inviter is the room's host: a member and a moderator, so they change its picture, banner and posts like any
//   Room host, and answer requests to join.
// - It's an ordinary group Room with the existing "Application only" visibility: everyone sees it as a preview, and
//   joining takes a request the host (or a Super Admin) approves by hand. A Super Admin's answer is audited (R-003).
// - One per member, never a second: spaces.green_room_of is unique, and a Green Room in the trash keeps its place, so no
//   new one is made. A deleted, trashed or AI inviter gets none; the inviter is never added twice.
// - green_room_auto_adds remembers each automatic add, so a member who leaves is never added back by the backfill.
//
// Switch green_rooms starts off and a missing row also reads as off. While it's off nothing is made or added, and Green
// Rooms are hidden from everyone but the Super Admin (spaces.js asks greenRoomHidden). Turning it on runs the backfill
// at once (admin.js setCommunityModule); the scheduled job 'green-rooms' (senders.js, every 10 minutes) finishes the rest.
import { member, superAdminPasses } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { pushForNotificationStatements } from '../push.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { gateOpen } from '../modules.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
class Denied extends Problems {}
const run = async (fn) => {
  try { return await fn(); } catch (e) {
    if (e instanceof Denied) return fail(e.message, 403);
    if (e instanceof Problems) return fail(e.message);
    throw e;
  }
};
const refuse = (message) => { throw new Problems([message]); };
const deny = (message) => { throw new Denied([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

export const GREEN_ROOM_LIMITS = Object.freeze({ message: 500, backfill: 200 });
const OFF = 'Green Rooms are switched off right now.';

/** The switch: a missing row means off, like the app's MODULES_OFF_BY_DEFAULT. */
export const greenRoomsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'green_rooms'").first())?.enabled === 1
  && (await gateOpen(env, 'green_rooms'));

/** For spaces.js: a Green Room is hidden from everyone but the Super Admin while the switch is off. */
export async function greenRoomHidden(env, v, s) {
  return Boolean(s?.green_room_of) && !v.superAdmin && !(await greenRoomsOn(env));
}

const notice = (env, recipient, kind, actorId, s, detail) => [
  env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, space_id, link, detail, created_at)
    select ?1, ?2, ?3, ?4, ?5, ?6, ?7 where ?1 is not null and ?1 is not ?3 and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null)`)
    .bind(recipient, kind, actorId, s.id, `/spaces/${s.slug}`, detail, nowIso()),
  ...pushForNotificationStatements(env),
];

/** A live, real person: not deleted, not in the trash, not an AI or demo account. */
const realPerson = async (env, id) => {
  const p = id ? await env.DB.prepare('select id, display_name, deleted_at, trashed_at, is_ai, is_demo from profiles where id = ?1').bind(id).first() : null;
  return p && !p.deleted_at && !p.trashed_at && p.is_ai !== 1 && p.is_demo !== 1 ? p : null;
};

async function newSlug(env, name) {
  let base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  if (!base) base = 'green-room';
  let candidate = base; let n = 1;
  while (['lab', 'lounge', 'new', 'invites', 'requests'].includes(candidate) || (await env.DB.prepare('select 1 from spaces where lower(slug) = ?1').bind(candidate).first())) {
    n += 1; candidate = `${base}-${n}`;
  }
  return candidate;
}

/**
 * The inviter's Green Room, made if they have none. Null when they can't have one (deleted, trashed, AI or demo) or when
 * theirs is in the trash (it keeps its place, so no new one is made). Never more than one: the unique index decides a race.
 */
export async function ensureGreenRoom(env, inviterId) {
  const existing = await env.DB.prepare('select * from spaces where green_room_of = ?1').bind(inviterId).first();
  if (existing) return existing.trashed_at ? null : existing;
  const host = await realPerson(env, inviterId);
  if (!host) return null;
  const name = `${String(host.display_name || 'A member').trim()}'s Green Room`.slice(0, 80);
  const id = crypto.randomUUID();
  const now = nowIso();
  const made = await env.DB.prepare(`insert or ignore into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_by, created_at, green_room_of)
    values (?1, ?2, ?3, 'Green Room', ?4, 'application', 'group', '[]', ?5, ?6, ?5)`)
    .bind(id, await newSlug(env, name), name, `The people who joined the Collective through ${host.display_name || 'this member'}'s invite.`.slice(0, 500), inviterId, now).run();
  const room = await env.DB.prepare('select * from spaces where green_room_of = ?1').bind(inviterId).first();
  if (!room || room.trashed_at) return null;
  if (made.meta.changes === 1) {
    await env.DB.batch([
      env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(room.id, inviterId, now),
      env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(room.id, inviterId),
      ...notice(env, inviterId, 'green_room_made', null, room, null),
    ]);
  }
  return room;
}

/**
 * Adds a member who joined through the host's link, once. The host is never added as a guest; a member who left before
 * (their auto-add row stays) is not added back. True when they were added now.
 */
export async function addToGreenRoom(env, room, memberId) {
  if (!room || room.trashed_at || !memberId || memberId === room.green_room_of) return false;
  if (!(await realPerson(env, memberId))) return false;
  const first = await env.DB.prepare('insert or ignore into green_room_auto_adds (space_id, profile_id, added_at) values (?1, ?2, ?3)').bind(room.id, memberId, nowIso()).run();
  if (first.meta.changes !== 1) return false;
  const hostName = (await env.DB.prepare('select display_name from profiles where id = ?1').bind(room.green_room_of).first())?.display_name ?? null;
  await env.DB.batch([
    env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(room.id, memberId, nowIso()),
    env.DB.prepare("update green_room_requests set status = 'accepted', decided_at = ?3 where space_id = ?1 and profile_id = ?2 and status = 'waiting'").bind(room.id, memberId, nowIso()),
    ...notice(env, memberId, 'green_room_added', room.green_room_of, room, hostName),
  ]);
  return true;
}

/** Called after a new referrals row. Never throws: a referral is recorded whatever happens here. */
export async function onNewReferral(env, referrerId, referredId) {
  try {
    if (!referrerId || !referredId || !(await greenRoomsOn(env))) return false;
    const room = await ensureGreenRoom(env, referrerId);
    return room ? await addToGreenRoom(env, room, referredId) : false;
  } catch (e) {
    console.error('green_rooms: referral not handled', e?.message ?? e);
    return false;
  }
}

/**
 * The backfill: every referral not yet handled (no auto-add row in the inviter's Green Room), oldest first, by the same
 * rules as a new member. Runs when the switch is turned on and from the scheduled job; does nothing while it's off.
 * Returns counts only.
 */
export async function runGreenRoomsBackfill(env, limit = GREEN_ROOM_LIMITS.backfill) {
  if (!(await greenRoomsOn(env))) return { rooms: 0, added: 0, checked: 0 };
  const person = (col) => `exists (select 1 from profiles q where q.id = ${col} and q.deleted_at is null and q.trashed_at is null and q.is_ai = 0 and q.is_demo = 0)`;
  const { results } = await env.DB.prepare(`select r.referrer_id, r.referred_id from referrals r
    where ${person('r.referrer_id')} and ${person('r.referred_id')} and r.referrer_id <> r.referred_id
      and not exists (select 1 from spaces s where s.green_room_of = r.referrer_id and s.trashed_at is not null)
      and not exists (select 1 from spaces s join green_room_auto_adds g on g.space_id = s.id
                       where s.green_room_of = r.referrer_id and g.profile_id = r.referred_id)
    order by r.joined_at limit ?1`).bind(limit).all();
  const before = (await env.DB.prepare('select count(*) as n from spaces where green_room_of is not null').first()).n;
  let added = 0;
  for (const r of results) {
    const room = await ensureGreenRoom(env, r.referrer_id);
    if (room && (await addToGreenRoom(env, room, r.referred_id))) added += 1;
  }
  const after = (await env.DB.prepare('select count(*) as n from spaces where green_room_of is not null').first()).n;
  return { rooms: after - before, added, checked: results.length };
}

// Routes ------------------------------------------------------------------------------------------------------------

const roomOf = async (env, id) => (isId(id) ? env.DB.prepare('select * from spaces where id = ?1 and trashed_at is null and green_room_of is not null').bind(id).first() : null);
const hosts = (v, s) => v.signedIn && (v.id === s.green_room_of || v.moderates.has(s.id));

/** A Green Room as its page reads it: the host, the viewer's part in it, and the waiting requests for those who answer them. */
async function greenRoomState({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = await roomOf(env, params.id);
  if (!s || (await greenRoomHidden(env, v, s))) return json(null);
  const isHost = hosts(v, s);
  const canManage = isHost || superAdminPasses(actor);
  const [host, memberRow, autoAdd, mine] = await Promise.all([
    env.DB.prepare('select id, handle, display_name from profiles where id = ?1').bind(s.green_room_of).first(),
    v.signedIn ? env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, v.id).first() : null,
    v.signedIn ? env.DB.prepare('select added_at from green_room_auto_adds where space_id = ?1 and profile_id = ?2').bind(s.id, v.id).first() : null,
    v.signedIn ? env.DB.prepare('select id, status from green_room_requests where space_id = ?1 and profile_id = ?2 order by created_at desc limit 1').bind(s.id, v.id).first() : null,
  ]);
  const requests = canManage ? (await env.DB.prepare(`select r.id, r.message, r.created_at, p.id as profile_id, p.handle, p.display_name, p.avatar
      from green_room_requests r join profiles p on p.id = r.profile_id
     where r.space_id = ?1 and r.status = 'waiting' and p.deleted_at is null and p.trashed_at is null order by r.created_at`).bind(s.id).all()).results
    .map((r) => ({ id: r.id, message: r.message, createdAt: r.created_at, member: { id: r.profile_id, handle: r.handle, displayName: r.display_name, avatar: r.avatar ? JSON.parse(r.avatar) : null } })) : [];
  return json({
    spaceId: s.id, host: host ? { id: host.id, handle: host.handle, displayName: host.display_name } : null,
    on: await greenRoomsOn(env), isHost, canManage, isMember: Boolean(memberRow), addedAutomatically: Boolean(memberRow && autoAdd),
    myRequest: mine?.status ?? null, requests,
  });
}

/** Ask to join a Green Room. One waiting request at a time; the host is told. */
async function askToJoin({ env, actor, request, params }) {
  return run(async () => {
    const b = await readJson(request, 8 * 1024);
    const v = await viewerOf(env, actor);
    if (!(await greenRoomsOn(env))) refuse(OFF);
    const s = await roomOf(env, params.id);
    if (!s) refuse('Green Room not found.');
    if (v.gone || v.isAi) refuse('Join the Collective to ask to join a Green Room.');
    if (hosts(v, s)) refuse('You host this Green Room.');
    if (await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, v.id).first()) refuse('You\'re already in this Green Room.');
    const message = btrim(String(b.message ?? ''));
    if (chars(message) > GREEN_ROOM_LIMITS.message) refuse('Keep your note to 500 characters.');
    const id = crypto.randomUUID();
    const r = await env.DB.prepare(`insert or ignore into green_room_requests (id, space_id, profile_id, status, message, created_at) values (?1, ?2, ?3, 'waiting', ?4, ?5)`)
      .bind(id, s.id, v.id, message || null, nowIso()).run();
    if (r.meta.changes !== 1) refuse('You already asked to join. The host will answer soon.');
    await env.DB.batch(notice(env, s.green_room_of, 'green_room_request', v.id, s, v.name));
    return json({ id, status: 'waiting' });
  });
}

/** Take back a waiting request. */
async function withdraw({ env, actor, params }) {
  return run(async () => {
    const s = await roomOf(env, params.id);
    if (!s) refuse('Green Room not found.');
    const r = await env.DB.prepare("update green_room_requests set status = 'withdrawn', decided_at = ?3 where space_id = ?1 and profile_id = ?2 and status = 'waiting'")
      .bind(s.id, actor.id, nowIso()).run();
    if (!r.meta.changes) refuse('There is no request to take back.');
    return json(true);
  });
}

/** The host (or a Super Admin) approves or declines a request. A Super Admin who doesn't host the room is audited. */
async function answer({ env, actor, request, params }) {
  return run(async () => {
    const b = await readJson(request, 4 * 1024);
    const v = await viewerOf(env, actor);
    if (!(await greenRoomsOn(env)) && !superAdminPasses(actor)) refuse(OFF);
    const req = isId(params.id) ? await env.DB.prepare('select * from green_room_requests where id = ?1').bind(params.id).first() : null;
    const s = req ? await roomOf(env, req.space_id) : null;
    if (!req || !s) refuse('Request not found.');
    const isHost = hosts(v, s);
    if (!isHost && !superAdminPasses(actor)) deny('Only the host of this Green Room can answer requests.');
    if (req.status !== 'waiting') refuse('This request was already answered.');
    const accept = b.accept === true;
    const now = nowIso();
    const status = accept ? 'accepted' : 'declined';
    const out = [
      env.DB.prepare("update green_room_requests set status = ?2, decided_by = ?3, decided_at = ?4 where id = ?1 and status = 'waiting'").bind(req.id, status, v.id, now),
      ...(accept ? [env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) select ?1, ?2, ?3 where exists (select 1 from profiles p where p.id = ?2 and p.deleted_at is null)').bind(s.id, req.profile_id, now)] : []),
      ...notice(env, req.profile_id, 'green_room_answer', v.id, s, status),
    ];
    if (!isHost) {
      out.push(auditStatement(env, v.id, 'green_room', `${accept ? 'Approved' : 'Declined'} a request to join ${s.name}`,
        { kind: 'space', target: s.id, action: accept ? 'approve' : 'decline', after: { request: req.id, status } }));
    }
    await env.DB.batch(out);
    return json({ status });
  });
}

/** The host (or a Super Admin) takes a member out of the room. The host stays. A Super Admin's removal is audited by
 *  greenRoomAudit.js like every Super Admin write in a room they don't host. */
async function removeMember({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const s = await roomOf(env, params.id);
    if (!s) refuse('Green Room not found.');
    if (!hosts(v, s) && !superAdminPasses(actor)) deny('Only the host of this Green Room can remove members.');
    if (params.pid === s.green_room_of) refuse('The host stays in their Green Room.');
    const r = await env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, params.pid).run();
    if (!r.meta.changes) refuse('That member isn\'t in this Green Room.');
    return json(true);
  });
}

export const greenRoomRoutes = [
  { method: 'POST', path: '/green-rooms/:id/members/:pid/remove', module: 'green_rooms', allow: member, handler: removeMember },
  { method: 'GET', path: '/green-rooms/:id', module: 'green_rooms', allow: member, handler: greenRoomState },
  { method: 'POST', path: '/green-rooms/:id/ask', module: 'green_rooms', allow: member, handler: askToJoin },
  { method: 'POST', path: '/green-rooms/:id/withdraw', module: 'green_rooms', allow: member, handler: withdraw },
  { method: 'POST', path: '/green-room-requests/:id/answer', module: 'green_rooms', allow: member, handler: answer },
];
