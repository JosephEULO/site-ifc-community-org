// messenger_screen_share (MSG-005; owner, Dec 22, 2026): one person at a time shares their screen with the others in a video
// call (messengerCalls.js) or a meeting on Cloudflare Realtime (live.js). Both ask for the member's place in the room first,
// then come here, so only people in the room can start, see or connect to a share. The screen is sent on its own Cloudflare
// session, apart from the camera and microphone. Whoever receives it receives one more video, counted by the room as any
// other. It ends when they stop, leave, go quiet, or the switch goes off. Nothing shown is stored.
import { nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { callRealtime, ICE_SERVERS, isMid, isSessionDescription, newSession, publishTracks } from './live.js';

export const SCREEN_MODULE = 'messenger_screen_share';
export const SCREEN = 'screen';
/** What counts toward the monthly video limit: a camera or a screen. */
export const isPicture = (trackName) => trackName === 'video' || trackName === SCREEN;
/** Someone whose browser hasn't checked in for this long isn't sharing any more. */
const QUIET_MS = 45_000;
/** A start that never finished stops holding the room after this long. */
const STARTING_MS = 20_000;

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const no = (status, message, extra = {}) => ({ status, body: { error: message, errors: [message], ...extra } });

/** Whether the person in screen_shares is still in the room, with a browser that is checking in (?1 the room's id, ?2 since when). */
const STILL_IN = {
  call: `exists (select 1 from messenger_call_rtc r join messenger_calls c on c.id = r.call_id and c.status = 'accepted'
    where r.call_id = ?1 and r.profile_id = screen_shares.profile_id and r.last_beat_at > ?2)`,
  meeting: `exists (select 1 from meeting_rtc r join meeting_participants p on p.meeting_id = r.meeting_id and p.profile_id = r.profile_id and p.left_at is null
    where r.meeting_id = ?1 and r.profile_id = screen_shares.profile_id and r.last_beat_at > ?2)`,
};

/** The switch, strictly: its own row on and its gate open. A missing row is off. */
export async function screenShareOn(env) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(SCREEN_MODULE).first();
  return row?.enabled === 1 && (await gateOpen(env, SCREEN_MODULE));
}

/** The screen being shared in this room now, or null; undefined while the switch is off. */
export async function screenIn(env, kind, id) {
  if (!(await screenShareOn(env))) return undefined;
  const r = await env.DB.prepare(`select share_id, profile_id, publish_session, (select display_name from profiles where id = screen_shares.profile_id) as name
    from screen_shares where room = ?3 and publish_session is not null and ${STILL_IN[kind]}`).bind(id, ago(QUIET_MS), `${kind}:${id}`).first();
  return r ? { id: r.share_id, profileId: r.profile_id, name: (r.name || 'A member').slice(0, 80), sessionId: r.publish_session } : null;
}

/** What a heartbeat says about it: nothing at all while the switch is off, so an answer reads as before. */
export async function screenNews(env, kind, id) {
  const s = await screenIn(env, kind, id);
  return s === undefined ? {} : { screen: s && { id: s.id, profileId: s.profileId, name: s.name } };
}

/** The shared screen among the tracks a browser asked for, if it is really being shared now by somebody else. */
export async function wantedScreen(env, kind, id, me, tracks) {
  const asked = (Array.isArray(tracks) ? tracks : []).find((t) => t?.trackName === SCREEN && typeof t.profileId === 'string');
  if (!asked) return [];
  const s = await screenIn(env, kind, id);
  return s && s.profileId === asked.profileId && s.profileId !== me ? [{ profileId: s.profileId, sessionId: s.sessionId, trackName: SCREEN }] : [];
}

/** Starts sharing: takes the room's one place first, then connects. */
export async function startScreen(env, { kind, id, me, config, body }) {
  if (!(await screenShareOn(env))) return no(404, 'Screen sharing is turned off.');
  if (!isSessionDescription(body.offer, 'offer') || !isMid(body.mid)) return no(400, 'That screen can’t be shared.');
  const room = `${kind}:${id}`;
  const shareId = crypto.randomUUID();
  await env.DB.prepare('delete from screen_shares where created_at < ?1').bind(ago(86_400_000)).run();
  // One place per room: taken only when it is free, already mine, or its holder has gone.
  const taken = await env.DB.prepare(`insert into screen_shares (room, profile_id, share_id, publish_session, created_at) values (?3, ?4, ?5, null, ?6)
    on conflict (room) do update set profile_id = excluded.profile_id, share_id = excluded.share_id, publish_session = null, created_at = excluded.created_at
    where screen_shares.profile_id = excluded.profile_id or (screen_shares.publish_session is null and screen_shares.created_at < ?7) or not ${STILL_IN[kind]}`)
    .bind(id, ago(QUIET_MS), room, me, shareId, nowIso(), ago(STARTING_MS)).run();
  if (!taken.meta.changes) return no(409, 'Someone else is already sharing their screen.', { code: 'busy' });
  const free = () => env.DB.prepare('delete from screen_shares where room = ?1 and share_id = ?2').bind(room, shareId).run();
  const session = await callRealtime(newSession(config));
  const answer = session.ok && session.sessionId ? await callRealtime(publishTracks(config, session.sessionId, body.offer, [{ mid: body.mid, trackName: SCREEN }])) : session;
  if (!answer.ok || !answer.sessionDescription) { await free(); return no(502, answer.error ?? 'Your screen couldn’t be shared. Try again.'); }
  const kept = await env.DB.prepare('update screen_shares set publish_session = ?3 where room = ?1 and share_id = ?2').bind(room, shareId, session.sessionId).run();
  if (!kept.meta.changes) return no(409, 'Someone else is already sharing their screen.', { code: 'busy' });
  return { status: 200, body: { shareId, sessionDescription: answer.sessionDescription, iceServers: ICE_SERVERS } };
}

/** My share in this room is over (I pressed Stop, left, or connected again). Safe before migration 0089 has run. */
export async function stopScreen(env, kind, id, me) {
  if (await screenShareOn(env)) await env.DB.prepare('delete from screen_shares where room = ?1 and profile_id = ?2').bind(`${kind}:${id}`, me).run();
}
