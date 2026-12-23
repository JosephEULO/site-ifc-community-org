// messenger_chat_heads (MSG-001; owner, Dec 17, 2026): docked chats that work like Messenger chat heads, with one-to-one
// voice and video calls that ring the other member, on the same Cloudflare Realtime app Meetings use (live.js).
//   POST /calls                      { to, kind: 'voice' | 'video' }   starts ringing the other member
//   GET  /calls/incoming                                                 the ringing signal (the app asks every few seconds)
//   GET  /calls/:id                                                      one call, for its two people only
//   POST /calls/:id/answer           { accept }                          the person being called answers or declines
//   POST /calls/:id/end                                                  either person hangs up (or cancels the ring)
//   POST /calls/realtime             { callId, action, ... }             join/publish/pull/renegotiate/close/heartbeat/leave
//   GET  /calls/last-active/:id                                          "Active 3h ago" for someone you already talk to
// Every route answers 404 module_off while the switch is off or its row is missing (moduleGate.js SEEDED_OFF, migration
// 0097), and each handler checks the switch itself as well (strict: row enabled and its parent, Messages, on).
// Ringing: there is no push path for one member (the presence room only broadcasts who is online), so the app asks
// GET /calls/incoming every 4 seconds while it is open and the switch is on (8 seconds while the tab is hidden).
// Rules: only members who may message each other can call (chat.js canMessage: blocks either way, who-can-message, AI
// accounts, deleted or trashed people); one call at a time per person (the other side is busy); a ring lasts 45 seconds,
// then it reads missed. R-003: a call is readable and joinable by its two people only, the Super Admin included; nothing
// is recorded and no message is read. Video counts toward the monthly Realtime cap Meetings use (realtime_usage).
//
// Group calls (MSG-003, switch messenger_group_calls, off to start, migration 0098):
//   POST /calls/:id/invite           { ids: [...] }                      rings more members into a call you are in
// A call becomes a group at its first invite: from then on messenger_call_people says who is in it and who is being rung,
// and only they can read it. A one-to-one call has no rows there, answers exactly as before, and works while the tables
// don't exist yet. A group ends when fewer than two people are left and nobody is being rung. Every reason a member can't
// be added (a block with anyone in the call, who-can-message, an AI account, another call, rung too often) reads the same.
//
// Sharing a screen in a video call (MSG-005, switch messenger_screen_share, migration 0089): the actions screen-start and
// screen-stop of POST /calls/realtime, and `screen` in the heartbeat's answer. See screenShare.js.
import { anyone } from '../policies.js';
import { json, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { viewerOf, authorCards } from '../posts.js';
import { moduleAccessFor } from './community.js';
import { blockedBetween, canMessage, staffMessageAnyone } from './chat.js';
import { ringPush, seenPush, settleCallPushes } from '../callPush.js';
import {
  ICE_SERVERS, REALTIME_NOT_CONNECTED, readRealtimeConfig, isSessionDescription, isTrackName, isMid, newSession, publishTracks, pullTracks,
  renegotiate, closeTracks, readSession, callRealtime, realtimeModuleOn, realtimeGbThisMonth, settingsOf, monthKey, keysOf,
} from './live.js';
import { isPicture, screenNews, startScreen, stopScreen, wantedScreen } from './screenShare.js';

export const MODULE = 'messenger_chat_heads';
export const GROUP_MODULE = 'messenger_group_calls';
export const RING_MS = 45_000;
/** An answered call whose two browsers both stopped checking in for this long has ended. */
const QUIET_MS = 90_000;
/** In a group, a browser that hasn't checked in for this long stops sending and receiving. */
const STALE_MS = 45_000;
const ACTIVE_EVERY_MS = 60_000;
const ID = /^[0-9a-f-]{36}$/i;
const LIVE = "('ringing', 'accepted')";

const say = (status, body) => json(body, status);
const refuse = (message, status = 400, extra = {}) => say(status, { error: message, errors: [message], ...extra });
const parse = (s) => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** The switch, strictly: its own row on and its parent (Messages) open. A missing row is off. */
export async function chatHeadsOn(env) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(MODULE).first();
  return row?.enabled === 1 && (await gateOpen(env, MODULE));
}

/** Group calls: their own switch, strictly, their gate (Messages) and chat heads and calls themselves. */
export async function groupCallsOn(env) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(GROUP_MODULE).first();
  return row?.enabled === 1 && (await gateOpen(env, GROUP_MODULE)) && (await chatHeadsOn(env));
}

let tablesSeen = false;
/** Whether migration 0098 has run here. One-to-one calls must work before it has. */
async function groupTables(env) {
  tablesSeen ||= Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'messenger_call_people'").first());
  return tablesSeen;
}
/** Everyone a group call has rung or had in it; none for a one-to-one call. */
async function peopleOf(env, callId) {
  if (!(await groupTables(env))) return [];
  return (await env.DB.prepare('select * from messenger_call_people where call_id = ?1 order by coalesce(joined_at, rung_at), profile_id').bind(callId).all()).results;
}
const isIn = (p) => p.status === 'in';
const isRinging = (p) => p.status === 'ringing';

async function bodyOf(request, max = 16 * 1024) {
  const text = await request.text();
  if (text.length > max) return null;
  try { const b = text ? JSON.parse(text) : {}; return b && typeof b === 'object' ? b : null; } catch { return null; }
}

/** Who is asking, if they may use calls at all. A Super Admin viewing the site as a member level cannot place calls. */
async function caller(env, actor) {
  if (!actor.signedIn) return { fail: refuse('Sign in first.', 401) };
  if (!(await chatHeadsOn(env))) return { fail: say(404, { error: 'module_off', errors: ['This feature is switched off right now.'] }) };
  const v = await viewerOf(env, actor);
  if (v.gone) return { fail: refuse('Your account can’t make calls.', 403) };
  if (actor.viewAs) return { fail: refuse('Calls aren’t available while viewing the site as a member level.', 403) };
  if ((await moduleAccessFor(env, v, 'messages')) !== 'full') return { fail: refuse('Messages aren’t part of your membership.', 403) };
  return { v };
}

/** Rings nobody answered become missed; answered calls nobody is on any more become ended. */
async function tidy(env, ids) {
  const now = nowIso();
  const list = ids.filter(Boolean);
  if (!list.length) return;
  const marks = list.map((_, i) => `?${i + 3}`).join(', ');
  const groups = await groupTables(env);
  const oneToOne = groups ? 'and not exists (select 1 from messenger_call_people p where p.call_id = messenger_calls.id)' : '';
  if (groups) await tidyGroups(env, list);
  await env.DB.batch([
    env.DB.prepare(`update messenger_calls set status = 'missed', ended_at = ?1 where status = 'ringing' and created_at < ?2
      and (caller_id in (${marks}) or callee_id in (${marks})) ${oneToOne}`).bind(now, ago(RING_MS), ...list),
    env.DB.prepare(`update messenger_calls set status = 'ended', ended_at = ?1 where status = 'accepted' and answered_at < ?2
      and (caller_id in (${marks}) or callee_id in (${marks}))
      and not exists (select 1 from messenger_call_rtc r where r.call_id = messenger_calls.id and r.last_beat_at >= ?2) ${oneToOne}`).bind(now, ago(QUIET_MS), ...list),
    env.DB.prepare(`delete from messenger_call_rtc where call_id in (select id from messenger_calls where status not in ${LIVE})`),
  ]);
}

/** The same for the group calls these people are in: each ring by itself, and anyone whose browser went quiet has left. */
async function tidyGroups(env, ids) {
  const { results } = await env.DB.prepare(`select distinct c.* from messenger_call_people p join messenger_calls c on c.id = p.call_id
    where p.profile_id in (${ids.map((_, i) => `?${i + 1}`).join(', ')}) and p.status in ('ringing', 'in') and c.status in ${LIVE}`).bind(...ids).all();
  for (const call of results) {
    await env.DB.prepare("update messenger_call_people set status = 'missed', left_at = ?2 where call_id = ?1 and status = 'ringing' and rung_at < ?3")
      .bind(call.id, nowIso(), ago(RING_MS)).run();
    if (call.status === 'accepted') {
      const quiet = await env.DB.prepare(`select p.profile_id from messenger_call_people p where p.call_id = ?1 and p.status = 'in' and p.joined_at < ?2
        and not exists (select 1 from messenger_call_rtc r where r.call_id = p.call_id and r.profile_id = p.profile_id and r.last_beat_at >= ?2)
        and ?3 < ?2`).bind(call.id, ago(QUIET_MS), call.answered_at).all();
      for (const q of quiet.results) await leaveGroup(env, call.id, q.profile_id, 'left');
    }
    await endIfOver(env, call.id);
  }
}

/** Someone is out of a group call: their video is counted, their connections closed at Cloudflare and forgotten. */
async function leaveGroup(env, callId, who, status) {
  await settle(env, callId, who);
  await disconnect(env, callId, who);
  await env.DB.batch([
    env.DB.prepare("update messenger_call_people set status = ?3, left_at = ?4 where call_id = ?1 and profile_id = ?2 and status in ('ringing', 'in')").bind(callId, who, status, nowIso()),
    env.DB.prepare('delete from messenger_call_rtc where call_id = ?1 and profile_id = ?2').bind(callId, who),
  ]);
}

/** Stops everything a person receives, at Cloudflare, so leaving really ends access whatever their browser does. */
async function disconnect(env, callId, who) {
  const row = await env.DB.prepare('select receive_session, receiving_video from messenger_call_rtc where call_id = ?1 and profile_id = ?2').bind(callId, who).first();
  const config = readRealtimeConfig(keysOf(env));
  if (!row || !config) return;
  const seen = await callRealtime(readSession(config, row.receive_session));
  const mids = [...new Set([...(seen.ok ? seen.tracks ?? [] : []).map((t) => t.mid), ...parse(row.receiving_video)])].filter(isMid);
  if (mids.length) await callRealtime(closeTracks(config, row.receive_session, mids));
}

/** A group call is over when fewer than two people are in it and nobody is being rung. */
async function endIfOver(env, callId) {
  const row = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(callId).first();
  if (!row || (row.status !== 'ringing' && row.status !== 'accepted')) return;
  const people = await peopleOf(env, callId);
  const now = people.filter(isIn);
  if (now.length >= 2 || (now.length === 1 && people.some(isRinging))) return;
  await settle(env, callId);
  for (const p of now) await disconnect(env, callId, p.profile_id);
  const status = row.status === 'accepted' ? 'ended' : now.length ? 'missed' : 'cancelled';
  await env.DB.batch([
    env.DB.prepare(`update messenger_calls set status = ?2, ended_at = ?3 where id = ?1 and status in ${LIVE}`).bind(callId, status, nowIso()),
    env.DB.prepare("update messenger_call_people set status = 'missed', left_at = ?2 where call_id = ?1 and status = 'ringing'").bind(callId, nowIso()),
    env.DB.prepare('delete from messenger_call_rtc where call_id = ?1').bind(callId),
  ]);
}

const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'A member';

/** What a group call looks like to one of its people: the usual call, plus who is in it and who is being rung. */
async function groupJson(env, row, me, people) {
  const mine = people.find((p) => p.profile_id === me);
  const live = row.status === 'ringing' || row.status === 'accepted';
  // Somebody who has left or declined is told only that.
  const now = mine && (isIn(mine) || isRinging(mine)) ? people.filter((p) => isIn(p) || (live && isRinging(p))) : [];
  const rung = Boolean(mine?.invited_by);
  const other = mine?.invited_by ?? (row.caller_id === me ? row.callee_id : row.caller_id);
  const cards = await authorCards(env, { id: me, demo: true }, [...new Set([other, ...now.map((p) => p.profile_id)])]);
  const card = async (id) => ({ id, name: (cards.get(id)?.display_name ?? (await nameOf(env, id))).slice(0, 80), handle: cards.get(id)?.handle ?? null, avatar: cards.get(id)?.avatar ?? null });
  const o = await card(other);
  const status = !mine || mine.status === 'left' ? 'ended' : mine.status === 'declined' || mine.status === 'missed' ? mine.status : isRinging(mine) ? 'ringing' : row.status;
  return {
    id: row.id, kind: row.kind, status, direction: rung ? 'incoming' : 'outgoing',
    otherId: o.id, otherName: o.name, otherHandle: o.handle, otherAvatar: o.avatar,
    createdAt: row.created_at, answeredAt: row.answered_at ?? null, endedAt: row.ended_at ?? null,
    people: await Promise.all(now.map(async (p) => ({ ...(await card(p.profile_id)), state: p.status, muted: p.muted === 1, cameraOff: p.camera_off === 1 }))),
    ...((await groupCallsOn(env)) ? { maxPeople: (await settingsOf(env)).meeting_participant_cap } : {}),
  };
}

async function callJson(env, row, me) {
  const people = await peopleOf(env, row.id);
  if (people.length) return groupJson(env, row, me, people);
  const other = row.caller_id === me ? row.callee_id : row.caller_id;
  const card = (await authorCards(env, { id: me, demo: true }, [other])).get(other);
  return {
    id: row.id, kind: row.kind, status: row.status, direction: row.caller_id === me ? 'outgoing' : 'incoming',
    otherId: other, otherName: (card?.display_name ?? (await nameOf(env, other))).slice(0, 80), otherHandle: card?.handle ?? null, otherAvatar: card?.avatar ?? null,
    createdAt: row.created_at, answeredAt: row.answered_at ?? null, endedAt: row.ended_at ?? null,
    ...((await groupCallsOn(env)) ? { maxPeople: (await settingsOf(env)).meeting_participant_cap } : {}),
  };
}

/**
 * A call, only for its two people, or for a group call the people in it or being rung (R-003: no one else, the Super Admin
 * included, can read it). Someone who declined, missed it or left is out until they are rung again.
 */
async function callFor(env, id, me) {
  if (!ID.test(String(id ?? ''))) return null;
  const row = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(id).first();
  if (!row) return null;
  const people = await peopleOf(env, row.id);
  if (people.length) return people.some((p) => p.profile_id === me && (isIn(p) || isRinging(p))) ? { ...row, people } : null;
  return row.caller_id === me || row.callee_id === me ? row : null;
}

/** The call a member is on or being rung for, one-to-one or group. `w` is where the member's id is in the query. */
const LIVE_GROUPS_FOR = (w) => `c.status in ${LIVE} and (exists (select 1 from messenger_call_people p where p.call_id = c.id and p.profile_id = ${w} and p.status in ('ringing', 'in'))
  or ((c.caller_id = ${w} or c.callee_id = ${w}) and not exists (select 1 from messenger_call_people p where p.call_id = c.id)))`;
const liveCallOf = async (env, who) => env.DB.prepare((await groupTables(env))
  ? `select c.* from messenger_calls c where ${LIVE_GROUPS_FOR('?1')} order by c.created_at desc limit 1`
  : `select * from messenger_calls where status in ${LIVE} and (caller_id = ?1 or callee_id = ?1) order by created_at desc limit 1`).bind(who).first();

/** Realtime ready for calls: the realtime_video module on with its keys, and this month's video under the cap. */
async function realtimeReady(env) {
  const config = readRealtimeConfig(keysOf(env));
  if (!config || !(await realtimeModuleOn(env))) return { fail: refuse(REALTIME_NOT_CONNECTED, 503, { connected: false }) };
  const l = await settingsOf(env);
  const gb = await realtimeGbThisMonth(env, l);
  return { config, atCap: gb >= Number(l.realtime_monthly_gb_cap) };
}

async function startCall({ env, actor, request, later }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const body = await bodyOf(request);
  if (!body) return refuse('That request can’t be read.');
  const to = String(body.to ?? '');
  const kind = body.kind === 'video' ? 'video' : body.kind === 'voice' ? 'voice' : null;
  if (!kind) return refuse('Choose a voice or a video call.');
  if (!ID.test(to) || to === me) return refuse('That member can’t be called.', 404);
  // The same rule as starting a conversation: blocks either way, who-can-message, AI accounts, deleted or trashed people.
  // A refusal never says which, so a block stays private.
  if (!(await canMessage(env, me, to, await staffMessageAnyone(env, c.v)))) return refuse('You can’t call this member.', 403);
  const rt = await realtimeReady(env);
  if (rt.fail) return rt.fail;
  if (rt.atCap) return refuse('This month’s video allowance is used up, so calls can start again next month.', 403, { atCap: true });
  await tidy(env, [me, to]);
  if (await liveCallOf(env, me)) return refuse('You’re already on a call.', 409);
  if (await liveCallOf(env, to)) return refuse('They’re on another call. Try again in a little while.', 409, { busy: true, code: 'busy' });
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.prepare("insert into messenger_calls (id, caller_id, callee_id, kind, status, created_at) values (?1, ?2, ?3, ?4, 'ringing', ?5)")
    .bind(id, me, to, kind, now).run();
  later(ringPush(env, { callId: id, callerId: me, ids: [to] }));
  const row = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(id).first();
  return say(200, { call: await callJson(env, row, me) });
}

/** The ringing signal: the newest call ringing for me, and my own call if one is going on. Also notes "last active". */
async function incoming({ env, actor, later }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  await tidy(env, [me]);
  const last = await env.DB.prepare('select last_active_at from messenger_last_active where profile_id = ?1').bind(me).first();
  if (!last || last.last_active_at < ago(ACTIVE_EVERY_MS)) {
    await env.DB.prepare(`insert into messenger_last_active (profile_id, last_active_at) values (?1, ?2)
      on conflict (profile_id) do update set last_active_at = excluded.last_active_at`).bind(me, nowIso()).run();
  }
  const groups = await groupTables(env);
  const ringing = await env.DB.prepare(`select * from messenger_calls where callee_id = ?1 and status = 'ringing'
    ${groups ? 'and not exists (select 1 from messenger_call_people p where p.call_id = messenger_calls.id)' : ''} order by created_at desc limit 1`).bind(me).first();
  // A member who blocked the caller after the ring started never sees it.
  const shown = ringing && (await canMessage(env, ringing.caller_id, me, true)) ? ringing : groups ? await groupRinging(env, me) : null;
  if (shown) later(seenPush(env, shown.id, me));
  const mine = await liveCallOf(env, me);
  return say(200, { incoming: shown ? await callJson(env, shown, me) : null, current: mine ? await callJson(env, mine, me) : null });
}

/** A group call ringing for me, unless group calls are off now or a block has come between me and anyone in it. */
async function groupRinging(env, me) {
  const row = await env.DB.prepare(`select c.*, p.invited_by from messenger_call_people p join messenger_calls c on c.id = p.call_id
    where p.profile_id = ?1 and p.status = 'ringing' and c.status in ${LIVE} order by p.rung_at desc limit 1`).bind(me).first();
  return row && (await mayJoin(env, row, me)) ? row : null;
}
async function mayJoin(env, call, me) {
  const people = await peopleOf(env, call.id);
  const mine = people.find((p) => p.profile_id === me);
  // The first person called was rung as in any one-to-one call, so they can still answer if group calls are switched off.
  if (!mine || (call.callee_id !== me && !(await groupCallsOn(env)))) return false;
  if (mine.invited_by && !(await canMessage(env, mine.invited_by, me, true))) return false;
  for (const p of people.filter(isIn)) if (p.profile_id !== me && (await blockedBetween(env, p.profile_id, me))) return false;
  return true;
}

async function getCall({ env, actor, params, later }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  await tidy(env, [c.v.id]);
  const row = await callFor(env, params.id, c.v.id);
  // Nobody answered: the caller's own screen is the first to know. Anything else is settled within a minute (settle-call-pushes).
  if (row?.status === 'missed' && row.caller_id === c.v.id) later(settleCallPushes(env, row.id));
  return row ? say(200, { call: await callJson(env, row, c.v.id) }) : refuse('That call can’t be found.', 404);
}

async function answerCall({ env, actor, params, request }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  await tidy(env, [me]);
  const row = await callFor(env, params.id, me);
  if (row?.people) return answerGroup(env, row, me, ((await bodyOf(request)) ?? {}).accept === true);
  if (!row || row.callee_id !== me) return refuse('That call can’t be found.', 404);
  if (row.status !== 'ringing') return refuse('That call has already ended.', 409, { call: await callJson(env, row, me) });
  const body = (await bodyOf(request)) ?? {};
  const accept = body.accept === true;
  if (accept && !(await canMessage(env, row.caller_id, me, true))) return refuse('You can’t take this call.', 403);
  const now = nowIso();
  const groups = await groupTables(env);
  await env.DB.prepare(`update messenger_calls set status = ?2, answered_at = ?3, ended_at = ?4 where id = ?1 and status = 'ringing'
    ${groups ? 'and not exists (select 1 from messenger_call_people p where p.call_id = messenger_calls.id)' : ''}`)
    .bind(row.id, accept ? 'accepted' : 'declined', accept ? now : null, accept ? null : now).run();
  // The caller added somebody at the same moment: it is a group call now.
  const grown = await callFor(env, row.id, me);
  if (grown?.people) return answerGroup(env, grown, me, accept);
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me) });
}

async function answerGroup(env, row, me, accept) {
  const mine = row.people.find((p) => p.profile_id === me);
  const again = async () => env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  if (!mine || !isRinging(mine) || (row.status !== 'ringing' && row.status !== 'accepted')) return refuse('That call has already ended.', 409, { call: await callJson(env, row, me) });
  if (!accept) {
    await leaveGroup(env, row.id, me, 'declined');
    await endIfOver(env, row.id);
    return say(200, { call: await callJson(env, await again(), me) });
  }
  if (!(await mayJoin(env, row, me))) return refuse('You can’t take this call.', 403);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`update messenger_call_people set status = 'in', joined_at = ?3, left_at = null, muted = 0, camera_off = 0 where call_id = ?1 and profile_id = ?2 and status = 'ringing'
      and exists (select 1 from messenger_calls c where c.id = ?1 and c.status in ${LIVE})`).bind(row.id, me, now),
    env.DB.prepare(`update messenger_calls set status = 'accepted', answered_at = ?2 where id = ?1 and status = 'ringing'
      and (select count(*) from messenger_call_people p where p.call_id = ?1 and p.status = 'in') >= 2`).bind(row.id, now),
  ]);
  return say(200, { call: await callJson(env, await again(), me) });
}

/** The most people one invite may name, and how often anyone may be rung for a group call. */
const INVITE_AT_ONCE = 50;
const RINGS_PER_CALL = 3;
const RING_AGAIN_MS = 120_000;
const RINGS_PER_PAIR_HOUR = 5;
const RINGS_PER_INVITEE_HOUR = 10;
const INVITES_PER_HOUR = 60;

/** Rings more members into a call the asker is in. The first time, the call becomes a group call. */
async function invite({ env, actor, params, request, later }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  if (!(await groupCallsOn(env)) || !(await groupTables(env))) return say(404, { error: 'module_off', errors: ['This feature is switched off right now.'] });
  const me = c.v.id;
  await tidy(env, [me]);
  const row = await callFor(env, params.id, me);
  const mine = row?.people?.find((p) => p.profile_id === me);
  if (!row || (row.people && !isIn(mine)) || (!row.people && row.status === 'ringing' && row.caller_id !== me)) return refuse('That call can’t be found.', 404);
  if (row.status !== 'ringing' && row.status !== 'accepted') return refuse('That call has already ended.', 409);
  const body = await bodyOf(request);
  const here = row.people ? row.people.filter((p) => isIn(p) || isRinging(p)).map((p) => p.profile_id) : [row.caller_id, row.callee_id];
  const ids = [...new Set((Array.isArray(body?.ids) ? body.ids : []).filter((x) => typeof x === 'string' && ID.test(x)))].filter((x) => !here.includes(x));
  if (!ids.length) return refuse('Choose at least one person to add.');
  const max = (await settingsOf(env)).meeting_participant_cap;
  if (here.length + ids.length > max || ids.length > INVITE_AT_ONCE) return refuse(`A call can have up to ${max} people.`, 409, { full: true, maxPeople: max });
  const rt = await realtimeReady(env);
  if (rt.fail) return rt.fail;
  if (rt.atCap) return refuse('This month’s video allowance is used up, so nobody can be added.', 403, { atCap: true });
  const hour = ago(3_600_000);
  const sent = (await env.DB.prepare('select count(*) as n from messenger_call_invites where inviter_id = ?1 and created_at > ?2').bind(me, hour).first()).n;
  if (sent + ids.length > Math.max(INVITES_PER_HOUR, max * 2)) return refuse('You’ve added a lot of people in the last hour. Try again later.', 429, { tooMany: true });

  const now = nowIso();
  const staff = await staffMessageAnyone(env, c.v);
  const ring = [];
  for (const id of ids) if (await mayAdd(env, row.id, me, id, here, staff)) ring.push(id);
  if (ring.length) {
    // The two people of a one-to-one call first, as they stand at this moment (the other may be answering right now).
    await env.DB.batch([
      env.DB.prepare(`insert or ignore into messenger_call_people (call_id, profile_id, invited_by, status, rung_at, joined_at)
        select id, caller_id, null, 'in', created_at, created_at from messenger_calls where id = ?1 and status in ${LIVE}
          and not exists (select 1 from messenger_call_people p where p.call_id = ?1)`).bind(row.id),
      env.DB.prepare(`insert or ignore into messenger_call_people (call_id, profile_id, invited_by, status, rung_at, joined_at)
        select id, callee_id, caller_id, case when status = 'accepted' then 'in' else 'ringing' end, created_at, answered_at from messenger_calls where id = ?1 and status in ${LIVE}
          and (select count(*) from messenger_call_people p where p.call_id = ?1) = 1`).bind(row.id),
      env.DB.prepare('delete from messenger_call_invites where created_at < ?1').bind(ago(86_400_000)),
    ]);
  }
  const rung = [];
  for (const id of ring) {
    // Checked again in the same statement that writes, so two people adding at once can't pass the limit or ring someone twice.
    const done = await env.DB.prepare(`insert into messenger_call_people (call_id, profile_id, invited_by, status, rung_at)
      select ?1, ?2, ?3, 'ringing', ?4 where exists (select 1 from messenger_calls c where c.id = ?1 and c.status in ${LIVE})
        and (select count(*) from messenger_call_people p where p.call_id = ?1 and p.status in ('ringing', 'in')) < ?5
        and not exists (select 1 from messenger_calls c where ${LIVE_GROUPS_FOR('?2')})
      on conflict (call_id, profile_id) do update set invited_by = excluded.invited_by, status = 'ringing', rung_at = excluded.rung_at, joined_at = null, left_at = null, muted = 0, camera_off = 0
        where messenger_call_people.status not in ('ringing', 'in')`).bind(row.id, id, me, now, max).run();
    if (!done.meta.changes) continue;
    rung.push(id);
    await env.DB.prepare('insert into messenger_call_invites (id, call_id, inviter_id, invitee_id, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(crypto.randomUUID(), row.id, me, id, now).run();
  }
  later(ringPush(env, { callId: row.id, callerId: me, ids: rung }));
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me), notAdded: ids.filter((id) => !rung.includes(id)) });
}

/** Whether `id` may be rung for this call. One yes or no for every reason, so a block can't be told from a full evening. */
async function mayAdd(env, callId, me, id, here, staff) {
  if (!(await canMessage(env, me, id, staff))) return false;
  for (const p of here) if (await blockedBetween(env, p, id)) return false;
  await tidy(env, [id]);
  if (await liveCallOf(env, id)) return false;
  const hour = ago(3_600_000);
  const n = await env.DB.prepare(`select count(case when call_id = ?1 then 1 end) as here, count(case when call_id = ?1 and created_at > ?4 then 1 end) as just,
      count(case when inviter_id = ?3 and created_at > ?5 then 1 end) as pair, count(case when created_at > ?5 then 1 end) as anyone
    from messenger_call_invites where invitee_id = ?2`).bind(callId, id, me, ago(RING_AGAIN_MS), hour).first();
  return n.here < RINGS_PER_CALL && n.just === 0 && n.pair < RINGS_PER_PAIR_HOUR && n.anyone < RINGS_PER_INVITEE_HOUR;
}

/** Leaving a group call: it goes on for the others while two are left, or one is and somebody is being rung. */
async function endGroup(env, row, me) {
  if (row.status === 'ringing' || row.status === 'accepted') {
    await leaveGroup(env, row.id, me, isRinging(row.people.find((p) => p.profile_id === me)) ? 'declined' : 'left');
    await endIfOver(env, row.id);
  }
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me) });
}

async function endCall({ env, actor, params }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const row = await callFor(env, params.id, me);
  if (!row) return refuse('That call can’t be found.', 404);
  if (row.people) return endGroup(env, row, me);
  if (row.status === 'ringing' || row.status === 'accepted') {
    const status = row.status === 'accepted' ? 'ended' : row.caller_id === me ? 'cancelled' : 'declined';
    const guard = (await groupTables(env)) ? 'and not exists (select 1 from messenger_call_people p where p.call_id = ?1)' : '';
    await settle(env, row.id);
    await env.DB.batch([
      env.DB.prepare(`update messenger_calls set status = ?2, ended_at = ?3 where id = ?1 ${guard}`).bind(row.id, status, nowIso()),
      env.DB.prepare(`delete from messenger_call_rtc where call_id = ?1 ${guard}`).bind(row.id),
    ]);
    // Somebody was added at the same moment: it is a group call now, and this is one person leaving it.
    const grown = guard ? await callFor(env, row.id, me) : null;
    if (grown?.people) return endGroup(env, grown, me);
  }
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me) });
}

/**
 * Counts the video each person of the call (or only `who`) received since the last count toward this month's Realtime usage:
 * every picture a person receives counts, for every person. A row is counted only from the time it was read with, so two
 * people reporting at the same moment can't count the same minutes twice.
 */
async function settle(env, callId, who = null) {
  const { results } = await env.DB.prepare('select profile_id, receiving_video, last_usage_at from messenger_call_rtc where call_id = ?1 and (?2 is null or profile_id = ?2)').bind(callId, who).all();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const out = [];
  for (const r of results) {
    const minutes = parse(r.receiving_video).length * Math.max((nowMs - Date.parse(r.last_usage_at)) / 60e3, 0);
    if (minutes > 0) {
      out.push(env.DB.prepare(`insert into realtime_usage (month, stream_minutes, updated_at)
        select ?1, ?2, ?3 where exists (select 1 from messenger_call_rtc where call_id = ?4 and profile_id = ?5 and last_usage_at = ?6)
        on conflict (month) do update set stream_minutes = realtime_usage.stream_minutes + excluded.stream_minutes, updated_at = excluded.updated_at`).bind(monthKey(), minutes, now, callId, r.profile_id, r.last_usage_at));
    }
    out.push(env.DB.prepare('update messenger_call_rtc set last_usage_at = ?3 where call_id = ?1 and profile_id = ?2 and last_usage_at = ?4').bind(callId, r.profile_id, now, r.last_usage_at));
  }
  if (out.length) await env.DB.batch(out);
}

/** The other people of a group call whose browsers are sharing now. */
async function groupPeers(env, callId, me) {
  const { results } = await env.DB.prepare(`select r.profile_id, r.publish_session, r.tracks, p.muted, p.camera_off, pr.display_name from messenger_call_rtc r
    join messenger_call_people p on p.call_id = r.call_id and p.profile_id = r.profile_id and p.status = 'in' left join profiles pr on pr.id = r.profile_id
    where r.call_id = ?1 and r.profile_id <> ?2 and r.last_beat_at > ?3 order by p.joined_at`).bind(callId, me, ago(STALE_MS)).all();
  return results.map((r) => ({ profileId: r.profile_id, name: (r.display_name || 'A member').slice(0, 80), sessionId: r.publish_session, tracks: parse(r.tracks), muted: r.muted === 1, cameraOff: r.camera_off === 1 })).filter((p) => p.tracks.length);
}

/** Someone in a group whose browser went quiet stops receiving, so a call left open can't run up video unseen. */
async function closeQuiet(env, callId) {
  const { results } = await env.DB.prepare("select profile_id from messenger_call_rtc where call_id = ?1 and last_beat_at < ?2 and receiving_video <> '[]' limit 10").bind(callId, ago(STALE_MS)).all();
  for (const r of results) {
    await settle(env, callId, r.profile_id);
    await disconnect(env, callId, r.profile_id);
    await env.DB.prepare("update messenger_call_rtc set receiving_video = '[]' where call_id = ?1 and profile_id = ?2").bind(callId, r.profile_id).run();
  }
}

/** The call's media, for the people in it only, once it has been answered: the same steps as /meetings/realtime. */
async function realtime({ env, actor, request }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const body = await bodyOf(request, 256 * 1024);
  if (!body) return refuse('That request can’t be read.');
  const row = await callFor(env, body.callId, me);
  const group = Boolean(row?.people);
  // Being rung is not being in the call: no media before accepting, and none after leaving.
  if (!row || (group && !isIn(row.people.find((p) => p.profile_id === me)))) return refuse('That call can’t be found.', 404, { ended: true });
  const action = String(body.action ?? '');
  if (action === 'leave') {
    await settle(env, row.id, group ? me : null);
    await stopScreen(env, 'call', row.id, me);
    if (group) await disconnect(env, row.id, me);
    await env.DB.prepare('delete from messenger_call_rtc where call_id = ?1 and profile_id = ?2').bind(row.id, me).run();
    return say(200, { ok: true });
  }
  if (row.status !== 'accepted') return refuse(row.status === 'ringing' ? 'The call hasn’t been answered yet.' : 'The call has ended.', 403, { ended: row.status !== 'ringing' });
  const other = row.caller_id === me ? row.callee_id : row.caller_id;
  const rt = await realtimeReady(env);
  if (rt.fail) return rt.fail;
  const { config } = rt;
  const mine = async () => {
    const r = await env.DB.prepare('select * from messenger_call_rtc where call_id = ?1 and profile_id = ?2').bind(row.id, me).first();
    return r ? { ...r, tracks: parse(r.tracks) } : null;
  };

  if (action === 'join') {
    if (rt.atCap) return refuse('This month’s video allowance is used up, so the call has stopped.', 403, { atCap: true, ended: true });
    const pub = await callRealtime(newSession(config));
    const rec = await callRealtime(newSession(config));
    if (!pub.ok || !rec.ok || !pub.sessionId || !rec.sessionId) return refuse(pub.error ?? rec.error ?? 'The video service didn’t answer as expected. Try again.', 502);
    await settle(env, row.id);
    // Connecting again: whatever this member's browser was sharing before is gone.
    await stopScreen(env, 'call', row.id, me);
    const now = nowIso();
    await env.DB.prepare(`insert into messenger_call_rtc (call_id, profile_id, publish_session, receive_session, tracks, receiving_video, last_usage_at, last_beat_at)
      values (?1, ?2, ?3, ?4, '[]', '[]', ?5, ?5) on conflict (call_id, profile_id) do update set publish_session = excluded.publish_session,
      receive_session = excluded.receive_session, tracks = '[]', receiving_video = '[]', last_usage_at = excluded.last_usage_at, last_beat_at = excluded.last_beat_at`)
      .bind(row.id, me, pub.sessionId, rec.sessionId, now).run();
    return say(200, { role: 'participant', iceServers: ICE_SERVERS });
  }

  const mineRow = await mine();
  if (!mineRow) return refuse('Join the call first.', 409);
  const otherRow = async () => {
    const r = await env.DB.prepare('select publish_session, tracks from messenger_call_rtc where call_id = ?1 and profile_id = ?2').bind(row.id, other).first();
    return r ? { sessionId: r.publish_session, tracks: parse(r.tracks) } : null;
  };

  if (action === 'publish') {
    const tracks = Array.isArray(body.tracks) ? body.tracks : [];
    if (!isSessionDescription(body.offer, 'offer') || !tracks.length || tracks.length > 2 || !tracks.every((t) => isMid(t?.mid) && isTrackName(t?.trackName))) {
      return refuse('That camera or microphone can’t be shared.');
    }
    const answer = await callRealtime(publishTracks(config, mineRow.publish_session, body.offer, tracks));
    if (!answer.ok || !answer.sessionDescription) return refuse(answer.error ?? 'Your camera couldn’t be shared. Try again.', 502);
    const names = [...new Set([...mineRow.tracks, ...tracks.map((t) => t.trackName)])];
    await env.DB.prepare('update messenger_call_rtc set tracks = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, JSON.stringify(names)).run();
    return say(200, { sessionDescription: answer.sessionDescription });
  }

  if (action === 'screen-start') {
    if (rt.atCap) return refuse('This month’s video allowance is used up, so the call has stopped.', 403, { atCap: true, ended: true });
    if (row.kind !== 'video') return refuse('A screen can be shared in video calls only.');
    const r = await startScreen(env, { kind: 'call', id: row.id, me, config, body });
    return say(r.status, r.body);
  }

  if (action === 'screen-stop') {
    await stopScreen(env, 'call', row.id, me);
    return say(200, { ok: true });
  }

  if (action === 'pull' && group) {
    const peers = new Map((await groupPeers(env, row.id, me)).map((p) => [p.profileId, p]));
    // Only people in this call, and only tracks they are publishing now. The browser asks again for any beyond the first 60.
    const remote = (Array.isArray(body.tracks) ? body.tracks : [])
      .filter((t) => typeof t?.profileId === 'string' && isTrackName(t.trackName) && peers.get(t.profileId)?.tracks.includes(t.trackName))
      .slice(0, 60).map((t) => ({ profileId: t.profileId, sessionId: peers.get(t.profileId).sessionId, trackName: t.trackName }))
      .concat(await wantedScreen(env, 'call', row.id, me, body.tracks));
    if (!remote.length) return say(200, { tracks: [] });
    const answer = await callRealtime(pullTracks(config, mineRow.receive_session, remote));
    if (!answer.ok) return refuse(answer.error ?? 'Their video couldn’t be connected. Try again.', 502);
    const whose = new Map(remote.map((r) => [`${r.sessionId}/${r.trackName}`, r.profileId]));
    const video = (answer.tracks ?? []).filter((t) => !t.error && isMid(t.mid) && isPicture(t.trackName)).map((t) => t.mid);
    await settle(env, row.id, me);
    await env.DB.prepare('update messenger_call_rtc set receiving_video = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, JSON.stringify([...new Set([...parse(mineRow.receiving_video), ...video])])).run();
    return say(200, {
      requiresImmediateRenegotiation: answer.requiresImmediateRenegotiation, sessionDescription: answer.sessionDescription,
      tracks: (answer.tracks ?? []).map((t) => ({ mid: t.mid, trackName: t.trackName, profileId: whose.get(`${t.sessionId}/${t.trackName}`) ?? null, error: t.error })),
    });
  }

  if (action === 'pull') {
    const peer = await otherRow();
    const wanted = Array.isArray(body.tracks) ? body.tracks : [];
    // Only the other person of this call, and only tracks they are publishing now.
    const remote = wanted.filter((t) => t?.profileId === other && isTrackName(t.trackName) && peer?.tracks.includes(t.trackName))
      .slice(0, 2).map((t) => ({ profileId: other, sessionId: peer.sessionId, trackName: t.trackName }))
      .concat(await wantedScreen(env, 'call', row.id, me, body.tracks));
    if (!remote.length) return say(200, { tracks: [] });
    const answer = await callRealtime(pullTracks(config, mineRow.receive_session, remote));
    if (!answer.ok) return refuse(answer.error ?? 'Their video couldn’t be connected. Try again.', 502);
    const connected = (answer.tracks ?? []).filter((t) => !t.error && isMid(t.mid));
    const video = [...new Set([...parse(mineRow.receiving_video), ...connected.filter((t) => isPicture(t.trackName)).map((t) => t.mid)])];
    await settle(env, row.id);
    await env.DB.prepare('update messenger_call_rtc set receiving_video = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, JSON.stringify(video)).run();
    return say(200, {
      requiresImmediateRenegotiation: answer.requiresImmediateRenegotiation, sessionDescription: answer.sessionDescription,
      tracks: (answer.tracks ?? []).map((t) => ({ mid: t.mid, trackName: t.trackName, profileId: other, error: t.error })),
    });
  }

  if (action === 'renegotiate') {
    if (!isSessionDescription(body.answer, 'answer')) return refuse('That can’t be connected.');
    const answer = await callRealtime(renegotiate(config, mineRow.receive_session, body.answer));
    return answer.ok ? say(200, { ok: true }) : refuse(answer.error ?? 'Their video couldn’t be connected. Try again.', 502);
  }

  if (action === 'close') {
    const mids = Array.isArray(body.mids) ? body.mids.filter(isMid).slice(0, group ? 60 : 10) : [];
    if (mids.length) {
      const closed = await callRealtime(closeTracks(config, mineRow.receive_session, mids));
      if (closed.ok) {
        await settle(env, row.id, group ? me : null);
        const video = parse(mineRow.receiving_video).filter((m) => !mids.includes(m));
        await env.DB.prepare('update messenger_call_rtc set receiving_video = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, JSON.stringify(video)).run();
      }
    }
    return say(200, { ok: true });
  }

  if (action === 'heartbeat' && group) {
    await settle(env, row.id, me);
    await env.DB.batch([
      env.DB.prepare('update messenger_call_rtc set last_beat_at = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, nowIso()),
      env.DB.prepare('update messenger_call_people set muted = ?3, camera_off = ?4 where call_id = ?1 and profile_id = ?2 and (muted <> ?3 or camera_off <> ?4)').bind(row.id, me, body.muted === true ? 1 : 0, body.cameraOff === true ? 1 : 0),
    ]);
    await closeQuiet(env, row.id);
    const peers = (await groupPeers(env, row.id, me)).map((p) => ({ profileId: p.profileId, name: p.name, tracks: p.tracks, muted: p.muted, cameraOff: p.cameraOff }));
    return say(200, { peers, atCap: Boolean((await realtimeReady(env)).atCap), ...(await screenNews(env, 'call', row.id)) });
  }

  if (action === 'heartbeat') {
    await settle(env, row.id);
    await env.DB.prepare('update messenger_call_rtc set last_beat_at = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, nowIso()).run();
    const peer = await otherRow();
    const peers = peer && peer.tracks.length ? [{ profileId: other, name: (await nameOf(env, other)).slice(0, 80), tracks: peer.tracks }] : [];
    const after = await realtimeReady(env);
    return say(200, { peers, atCap: Boolean(after.atCap), ...(await screenNews(env, 'call', row.id)) });
  }

  return refuse('Choose join, publish, pull, renegotiate, close, heartbeat or leave.');
}

/** "Active 3h ago": only for someone you already have a conversation with, never across a block, and only when their
 *  "Show when I'm online" is on. Anyone else reads null. */
async function lastActive({ env, actor, params }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const them = String(params.id ?? '');
  if (!ID.test(them) || them === me) return say(200, { lastActiveAt: null });
  const key = me < them ? `${me}:${them}` : `${them}:${me}`;
  const talk = await env.DB.prepare('select 1 from conversations where pair_key = ?1').bind(key).first();
  if (!talk || !(await canMessage(env, me, them, true))) return say(200, { lastActiveAt: null });
  const shows = (await env.DB.prepare('select show_online from account_settings where profile_id = ?1').bind(them).first())?.show_online ?? 1;
  if (shows !== 1) return say(200, { lastActiveAt: null });
  const row = await env.DB.prepare('select last_active_at from messenger_last_active where profile_id = ?1').bind(them).first();
  return say(200, { lastActiveAt: row?.last_active_at ?? null });
}

/** Answering, declining or hanging up settles that call's notifications (MSG-008), once the answer is ready. */
const settled = (handler) => async (ctx) => {
  const res = await handler(ctx);
  if (res.status === 200) ctx.later(settleCallPushes(ctx.env, ctx.params.id));
  return res;
};

export const messengerCallRoutes = [
  { method: 'POST', path: '/calls', module: MODULE, allow: anyone, handler: startCall },
  { method: 'GET', path: '/calls/incoming', module: MODULE, allow: anyone, handler: incoming },
  { method: 'POST', path: '/calls/realtime', module: MODULE, allow: anyone, handler: realtime },
  { method: 'GET', path: '/calls/last-active/:id', module: MODULE, allow: anyone, handler: lastActive },
  { method: 'GET', path: '/calls/:id', module: MODULE, allow: anyone, handler: getCall },
  { method: 'POST', path: '/calls/:id/answer', module: MODULE, allow: anyone, handler: settled(answerCall) },
  { method: 'POST', path: '/calls/:id/invite', module: GROUP_MODULE, allow: anyone, handler: invite },
  { method: 'POST', path: '/calls/:id/end', module: MODULE, allow: anyone, handler: settled(endCall) },
];
