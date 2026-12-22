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
// GET /calls/incoming every 4 seconds while it is open and the switch is on (15 seconds while the tab is hidden).
// Rules: only members who may message each other can call (chat.js canMessage: blocks either way, who-can-message, AI
// accounts, deleted or trashed people); one call at a time per person (the other side is busy); a ring lasts 45 seconds,
// then it reads missed. R-003: a call is readable and joinable by its two people only, the Super Admin included; nothing
// is recorded and no message is read. Video counts toward the monthly Realtime cap Meetings use (realtime_usage).
import { anyone } from '../policies.js';
import { json, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { viewerOf, authorCards } from '../posts.js';
import { moduleAccessFor } from './community.js';
import { canMessage, staffMessageAnyone } from './chat.js';
import {
  ICE_SERVERS, REALTIME_NOT_CONNECTED, readRealtimeConfig, isSessionDescription, isTrackName, isMid, newSession, publishTracks, pullTracks,
  renegotiate, closeTracks, callRealtime, realtimeModuleOn, realtimeGbThisMonth, settingsOf, monthKey, keysOf,
} from './live.js';

export const MODULE = 'messenger_chat_heads';
export const RING_MS = 45_000;
/** An answered call whose two browsers both stopped checking in for this long has ended. */
const QUIET_MS = 90_000;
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
  await env.DB.batch([
    env.DB.prepare(`update messenger_calls set status = 'missed', ended_at = ?1 where status = 'ringing' and created_at < ?2
      and (caller_id in (${marks}) or callee_id in (${marks}))`).bind(now, ago(RING_MS), ...list),
    env.DB.prepare(`update messenger_calls set status = 'ended', ended_at = ?1 where status = 'accepted' and answered_at < ?2
      and (caller_id in (${marks}) or callee_id in (${marks}))
      and not exists (select 1 from messenger_call_rtc r where r.call_id = messenger_calls.id and r.last_beat_at >= ?2)`).bind(now, ago(QUIET_MS), ...list),
    env.DB.prepare(`delete from messenger_call_rtc where call_id in (select id from messenger_calls where status not in ${LIVE})`),
  ]);
}

const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'A member';

async function callJson(env, row, me) {
  const other = row.caller_id === me ? row.callee_id : row.caller_id;
  const card = (await authorCards(env, { id: me, demo: true }, [other])).get(other);
  return {
    id: row.id, kind: row.kind, status: row.status, direction: row.caller_id === me ? 'outgoing' : 'incoming',
    otherId: other, otherName: (card?.display_name ?? (await nameOf(env, other))).slice(0, 80), otherHandle: card?.handle ?? null, otherAvatar: card?.avatar ?? null,
    createdAt: row.created_at, answeredAt: row.answered_at ?? null, endedAt: row.ended_at ?? null,
  };
}

/** A call, only for its two people (R-003: no one else, the Super Admin included, can read it). */
async function callFor(env, id, me) {
  if (!ID.test(String(id ?? ''))) return null;
  const row = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(id).first();
  return row && (row.caller_id === me || row.callee_id === me) ? row : null;
}

const liveCallOf = (env, who) => env.DB.prepare(`select * from messenger_calls where status in ${LIVE} and (caller_id = ?1 or callee_id = ?1)
  order by created_at desc limit 1`).bind(who).first();

/** Realtime ready for calls: the realtime_video module on with its keys, and this month's video under the cap. */
async function realtimeReady(env) {
  const config = readRealtimeConfig(keysOf(env));
  if (!config || !(await realtimeModuleOn(env))) return { fail: refuse(REALTIME_NOT_CONNECTED, 503, { connected: false }) };
  const l = await settingsOf(env);
  const gb = await realtimeGbThisMonth(env, l);
  return { config, atCap: gb >= Number(l.realtime_monthly_gb_cap) };
}

async function startCall({ env, actor, request }) {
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
  if (await liveCallOf(env, to)) return refuse('They’re on another call. Try again in a little while.', 409, { busy: true });
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.prepare("insert into messenger_calls (id, caller_id, callee_id, kind, status, created_at) values (?1, ?2, ?3, ?4, 'ringing', ?5)")
    .bind(id, me, to, kind, now).run();
  const row = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(id).first();
  return say(200, { call: await callJson(env, row, me) });
}

/** The ringing signal: the newest call ringing for me, and my own call if one is going on. Also notes "last active". */
async function incoming({ env, actor }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  await tidy(env, [me]);
  const last = await env.DB.prepare('select last_active_at from messenger_last_active where profile_id = ?1').bind(me).first();
  if (!last || last.last_active_at < ago(ACTIVE_EVERY_MS)) {
    await env.DB.prepare(`insert into messenger_last_active (profile_id, last_active_at) values (?1, ?2)
      on conflict (profile_id) do update set last_active_at = excluded.last_active_at`).bind(me, nowIso()).run();
  }
  const ringing = await env.DB.prepare("select * from messenger_calls where callee_id = ?1 and status = 'ringing' order by created_at desc limit 1").bind(me).first();
  // A member who blocked the caller after the ring started never sees it.
  const shown = ringing && (await canMessage(env, ringing.caller_id, me, true)) ? ringing : null;
  const mine = await liveCallOf(env, me);
  return say(200, { incoming: shown ? await callJson(env, shown, me) : null, current: mine ? await callJson(env, mine, me) : null });
}

async function getCall({ env, actor, params }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  await tidy(env, [c.v.id]);
  const row = await callFor(env, params.id, c.v.id);
  return row ? say(200, { call: await callJson(env, row, c.v.id) }) : refuse('That call can’t be found.', 404);
}

async function answerCall({ env, actor, params, request }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  await tidy(env, [me]);
  const row = await callFor(env, params.id, me);
  if (!row || row.callee_id !== me) return refuse('That call can’t be found.', 404);
  if (row.status !== 'ringing') return refuse('That call has already ended.', 409, { call: await callJson(env, row, me) });
  const body = (await bodyOf(request)) ?? {};
  const accept = body.accept === true;
  if (accept && !(await canMessage(env, row.caller_id, me, true))) return refuse('You can’t take this call.', 403);
  const now = nowIso();
  await env.DB.prepare(`update messenger_calls set status = ?2, answered_at = ?3, ended_at = ?4 where id = ?1 and status = 'ringing'`)
    .bind(row.id, accept ? 'accepted' : 'declined', accept ? now : null, accept ? null : now).run();
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me) });
}

async function endCall({ env, actor, params }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const row = await callFor(env, params.id, me);
  if (!row) return refuse('That call can’t be found.', 404);
  if (row.status === 'ringing' || row.status === 'accepted') {
    const status = row.status === 'accepted' ? 'ended' : row.caller_id === me ? 'cancelled' : 'declined';
    await settle(env, row.id);
    await env.DB.batch([
      env.DB.prepare('update messenger_calls set status = ?2, ended_at = ?3 where id = ?1').bind(row.id, status, nowIso()),
      env.DB.prepare('delete from messenger_call_rtc where call_id = ?1').bind(row.id),
    ]);
  }
  const after = await env.DB.prepare('select * from messenger_calls where id = ?1').bind(row.id).first();
  return say(200, { call: await callJson(env, after, me) });
}

/** Counts the video each person of the call received since the last count toward this month's Realtime usage. */
async function settle(env, callId) {
  const { results } = await env.DB.prepare('select profile_id, receiving_video, last_usage_at from messenger_call_rtc where call_id = ?1').bind(callId).all();
  const nowMs = Date.now();
  const feed = results.reduce((n, r) => n + parse(r.receiving_video).length * Math.max((nowMs - Date.parse(r.last_usage_at)) / 60e3, 0), 0);
  const now = new Date(nowMs).toISOString();
  const out = [env.DB.prepare('update messenger_call_rtc set last_usage_at = ?2 where call_id = ?1').bind(callId, now)];
  if (feed > 0) {
    out.push(env.DB.prepare(`insert into realtime_usage (month, stream_minutes, updated_at) values (?1, ?2, ?3)
      on conflict (month) do update set stream_minutes = realtime_usage.stream_minutes + excluded.stream_minutes, updated_at = excluded.updated_at`).bind(monthKey(), feed, now));
  }
  await env.DB.batch(out);
}

/** The call's media, for its two people only, once it has been answered: the same steps as /meetings/realtime. */
async function realtime({ env, actor, request }) {
  const c = await caller(env, actor);
  if (c.fail) return c.fail;
  const me = c.v.id;
  const body = await bodyOf(request, 256 * 1024);
  if (!body) return refuse('That request can’t be read.');
  const row = await callFor(env, body.callId, me);
  if (!row) return refuse('That call can’t be found.', 404);
  const action = String(body.action ?? '');
  if (action === 'leave') {
    await settle(env, row.id);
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

  if (action === 'pull') {
    const peer = await otherRow();
    const wanted = Array.isArray(body.tracks) ? body.tracks : [];
    // Only the other person of this call, and only tracks they are publishing now.
    const remote = wanted.filter((t) => t?.profileId === other && isTrackName(t.trackName) && peer?.tracks.includes(t.trackName))
      .slice(0, 2).map((t) => ({ profileId: other, sessionId: peer.sessionId, trackName: t.trackName }));
    if (!remote.length) return say(200, { tracks: [] });
    const answer = await callRealtime(pullTracks(config, mineRow.receive_session, remote));
    if (!answer.ok) return refuse(answer.error ?? 'Their video couldn’t be connected. Try again.', 502);
    const connected = (answer.tracks ?? []).filter((t) => !t.error && isMid(t.mid));
    const video = [...new Set([...parse(mineRow.receiving_video), ...connected.filter((t) => t.trackName === 'video').map((t) => t.mid)])];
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
    const mids = Array.isArray(body.mids) ? body.mids.filter(isMid).slice(0, 10) : [];
    if (mids.length) {
      const closed = await callRealtime(closeTracks(config, mineRow.receive_session, mids));
      if (closed.ok) {
        await settle(env, row.id);
        const video = parse(mineRow.receiving_video).filter((m) => !mids.includes(m));
        await env.DB.prepare('update messenger_call_rtc set receiving_video = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, JSON.stringify(video)).run();
      }
    }
    return say(200, { ok: true });
  }

  if (action === 'heartbeat') {
    await settle(env, row.id);
    await env.DB.prepare('update messenger_call_rtc set last_beat_at = ?3 where call_id = ?1 and profile_id = ?2').bind(row.id, me, nowIso()).run();
    const peer = await otherRow();
    const peers = peer && peer.tracks.length ? [{ profileId: other, name: (await nameOf(env, other)).slice(0, 80), tracks: peer.tracks }] : [];
    const after = await realtimeReady(env);
    return say(200, { peers, atCap: Boolean(after.atCap) });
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

export const messengerCallRoutes = [
  { method: 'POST', path: '/calls', module: MODULE, allow: anyone, handler: startCall },
  { method: 'GET', path: '/calls/incoming', module: MODULE, allow: anyone, handler: incoming },
  { method: 'POST', path: '/calls/realtime', module: MODULE, allow: anyone, handler: realtime },
  { method: 'GET', path: '/calls/last-active/:id', module: MODULE, allow: anyone, handler: lastActive },
  { method: 'GET', path: '/calls/:id', module: MODULE, allow: anyone, handler: getCall },
  { method: 'POST', path: '/calls/:id/answer', module: MODULE, allow: anyone, handler: answerCall },
  { method: 'POST', path: '/calls/:id/end', module: MODULE, allow: anyone, handler: endCall },
];
