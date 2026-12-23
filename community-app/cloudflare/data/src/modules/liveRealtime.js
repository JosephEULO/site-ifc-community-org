// Live from the camera over Cloudflare Realtime (LIVE-004): POST /live/realtime. The host's browser sends its camera and
// sound once; each viewer gets a connection of their own that only receives. The app secret never leaves the Worker, and
// neither do the video service's session ids.
//
//   host:    publish { offer, tracks }   beat   stop
//   viewer:  watch                       answer { answer }   beat   leave
//
// Who is the host and who may watch is asked again on every call (livePassRole in ./live.js), so someone who loses the
// Space or Live's tier loses the picture at their next beat. A viewer's connection is only ever given an answer for the
// tracks the Worker chose, so a viewer can't send anything.
//
// Counting: every viewer's video counts, from when it was connected to their last sign of life. The host's beat (or
// whoever leaves) settles the whole session at once, so a viewer's own beat writes one row, however many are watching.
import { json, nowIso } from '../http.js';
import { viewerOf } from '../posts.js';
import {
  ICE_SERVERS, REALTIME_NOT_CONNECTED, readRealtimeConfig, isSessionDescription, isTrackName, isMid, newSession, publishTracks, pullTracks, renegotiate,
  closeTracks, callRealtime, realtimeModuleOn, settingsOf, monthKey, keysOf, livePassRole, realtimeTotals, capWarnStatements, LIVE_CAP_NOTE, bodyOf, parse,
} from './live.js';

const say = (status, body) => json(body, status);
/** Viewers check in every 30 seconds; one that has been quiet this long is gone, and stops counting. */
export const VIEWER_GONE_MS = 75e3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const list = (s) => { const v = parse(s); return Array.isArray(v) ? v : []; };

const SHARED_CAP_NOTE = 'This month’s video allowance is used up. Live can start again next month.';
const FULL_NOTE = 'Live is full right now.';
const ENDED_NOTE = 'You can’t watch this session.';

const streamOf = (env, id) => env.DB.prepare('select * from live_rtc_streams where session_id = ?1').bind(id).first();
const seatOf = (env, id, who) => env.DB.prepare('select * from live_rtc_viewers where session_id = ?1 and profile_id = ?2').bind(id, who).first();

/**
 * Counts everyone's video since the last count, once: the count only lands if nobody else has settled in between
 * (changes() is the row the first statement moved). `extra` runs in the same batch.
 */
async function settle(env, sessionId, extra = []) {
  const s = await env.DB.prepare('select counted_until from live_rtc_streams where session_id = ?1').bind(sessionId).first();
  if (!s) { if (extra.length) await env.DB.batch(extra); return []; }
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const { results } = await env.DB.prepare('select profile_id, receive_session, mids, video_mids, since, last_beat_at from live_rtc_viewers where session_id = ?1').bind(sessionId).all();
  const from = Date.parse(s.counted_until);
  const minutes = results.reduce((n, v) => {
    const end = Math.min(nowMs, Date.parse(v.last_beat_at) + VIEWER_GONE_MS);
    return n + list(v.video_mids).length * Math.max(end - Math.max(from, Date.parse(v.since)), 0) / 60e3;
  }, 0);
  const out = [env.DB.prepare('update live_rtc_streams set counted_until = ?2 where session_id = ?1 and counted_until = ?3').bind(sessionId, now, s.counted_until)];
  if (minutes > 0) {
    out.push(env.DB.prepare(`insert into realtime_usage (month, stream_minutes, live_stream_minutes, updated_at) select ?1, ?2, ?2, ?3 where changes() = 1
      on conflict (month) do update set stream_minutes = realtime_usage.stream_minutes + excluded.stream_minutes,
        live_stream_minutes = realtime_usage.live_stream_minutes + excluded.live_stream_minutes, updated_at = excluded.updated_at`).bind(monthKey(), minutes, now));
  }
  await env.DB.batch([...out, ...extra]);
  return results;
}

const dropSeat = (env, sessionId, who) => env.DB.prepare('delete from live_rtc_viewers where session_id = ?1 and profile_id = ?2').bind(sessionId, who);

/** One viewer goes: counted, forgotten, and the video service told to stop sending to them. */
async function endSeat(env, config, sessionId, who) {
  const seat = await seatOf(env, sessionId, who);
  if (!seat) return;
  await settle(env, sessionId, [dropSeat(env, sessionId, who)]);
  const mids = list(seat.mids).filter(isMid);
  if (config && seat.receive_session && mids.length) await callRealtime(closeTracks(config, seat.receive_session, mids));
}

/**
 * The broadcast stops for everyone: counted, seats forgotten, and the host's tracks closed at the video service, which
 * ends the picture for every viewer at once. Used when the host stops, the session ends or goes stale, or the cap is reached.
 */
export async function stopLiveStream(env, sessionId) {
  const s = await streamOf(env, sessionId);
  if (!s) return;
  await settle(env, sessionId, [
    env.DB.prepare('delete from live_rtc_viewers where session_id = ?1').bind(sessionId),
    env.DB.prepare("update live_rtc_streams set publish_session = null, tracks = '[]', mids = '[]' where session_id = ?1").bind(sessionId),
  ]);
  const config = readRealtimeConfig(keysOf(env));
  const mids = list(s.mids).filter(isMid);
  if (config && s.publish_session && mids.length) await callRealtime(closeTracks(config, s.publish_session, mids));
}

async function publish(env, config, sessionId, body, l) {
  const tracks = Array.isArray(body.tracks) ? body.tracks : [];
  if (!isSessionDescription(body.offer, 'offer') || !tracks.length || tracks.length > 2 || !tracks.every((t) => isMid(t?.mid) && isTrackName(t?.trackName))) {
    return say(400, { error: 'That camera or microphone can’t be shared.' });
  }
  const before = await streamOf(env, sessionId);
  const totals = await realtimeTotals(env, l);
  // At Live's own limit no new broadcast starts; one that already began may connect again.
  if (totals.atCap || (totals.liveAtCap && !before)) return say(403, { error: totals.atCap ? SHARED_CAP_NOTE : LIVE_CAP_NOTE, atCap: true });
  const fresh = await callRealtime(newSession(config));
  if (!fresh.ok || !fresh.sessionId) return say(502, { error: fresh.error ?? 'The video service didn’t answer as expected. Try again.' });
  const answer = await callRealtime(publishTracks(config, fresh.sessionId, body.offer, tracks));
  if (!answer.ok || !answer.sessionDescription) return say(502, { error: answer.error ?? 'Your camera couldn’t be shared. Try again.' });
  await env.DB.prepare(`insert into live_rtc_streams (session_id, publish_session, tracks, mids, stream, counted_until) values (?1, ?2, ?3, ?4, 1, ?5)
    on conflict (session_id) do update set publish_session = excluded.publish_session, tracks = excluded.tracks, mids = excluded.mids, stream = live_rtc_streams.stream + 1`)
    .bind(sessionId, fresh.sessionId, JSON.stringify([...new Set(tracks.map((t) => t.trackName))]), JSON.stringify(tracks.map((t) => t.mid)), nowIso()).run();
  const old = list(before?.mids).filter(isMid);
  if (before?.publish_session && old.length) await callRealtime(closeTracks(config, before.publish_session, old));
  return say(200, { sessionDescription: answer.sessionDescription });
}

async function hostBeat(env, config, sessionId, l) {
  const seats = await settle(env, sessionId);
  const gone = ago(VIEWER_GONE_MS);
  // Closed browsers: their seats go back, a few at a time.
  for (const v of seats.filter((x) => x.last_beat_at <= gone).slice(0, 10)) await endSeat(env, config, sessionId, v.profile_id);
  const totals = await realtimeTotals(env, l);
  const warn = [
    ...(await capWarnStatements(env, l, totals)),
    ...(await capWarnStatements(env, l, totals, true)),
  ];
  if (warn.length) await env.DB.batch(warn);
  if (totals.atCap) {
    await stopLiveStream(env, sessionId);
    return say(200, { atCap: true, error: SHARED_CAP_NOTE });
  }
  return say(200, {
    viewers: seats.filter((x) => x.last_beat_at > gone && list(x.mids).length).length, viewerLimit: Number(l.live_viewer_limit),
    nearLimit: totals.liveNearCap, liveAtCap: totals.liveAtCap, liveGb: totals.liveGb, liveCap: totals.liveCap,
  });
}

async function watch(env, config, sessionId, me, l) {
  const s = await streamOf(env, sessionId);
  if (!s?.publish_session) return say(200, { waiting: true });
  const totals = await realtimeTotals(env, l);
  const mine = await seatOf(env, sessionId, me);
  // At Live's own limit nobody new comes in; someone already watching may connect again.
  if (totals.atCap || (totals.liveAtCap && !mine)) return say(403, { error: totals.atCap ? SHARED_CAP_NOTE : LIVE_CAP_NOTE, atCap: true });
  if (mine) await settle(env, sessionId);
  const now = nowIso();
  // The seat is taken in one statement, so two people can't both get the last one.
  const seat = await env.DB.prepare(`insert into live_rtc_viewers (session_id, profile_id, since, last_beat_at) select ?1, ?2, ?3, ?3
    where exists (select 1 from live_rtc_viewers where session_id = ?1 and profile_id = ?2)
      or (select count(*) from live_rtc_viewers where session_id = ?1 and last_beat_at > ?4) < ?5
    on conflict (session_id, profile_id) do update set receive_session = null, mids = '[]', video_mids = '[]', since = excluded.since, last_beat_at = excluded.last_beat_at`)
    .bind(sessionId, me, now, ago(VIEWER_GONE_MS), Number(l.live_viewer_limit)).run();
  if (!seat.meta.changes) return say(403, { error: FULL_NOTE, full: true });
  const old = list(mine?.mids).filter(isMid);
  if (mine?.receive_session && old.length) await callRealtime(closeTracks(config, mine.receive_session, old));
  const fresh = await callRealtime(newSession(config));
  const pulled = fresh.ok && fresh.sessionId ? await callRealtime(pullTracks(config, fresh.sessionId, list(s.tracks).filter(isTrackName).map((trackName) => ({ sessionId: s.publish_session, trackName })))) : fresh;
  const got = (pulled.tracks ?? []).filter((t) => !t.error && isMid(t.mid));
  if (!pulled.ok || !pulled.sessionDescription || !got.length) {
    await dropSeat(env, sessionId, me).run();
    return say(502, { error: pulled.error ?? 'The picture couldn’t be connected. Try again.' });
  }
  await env.DB.prepare('update live_rtc_viewers set receive_session = ?3, mids = ?4, video_mids = ?5, stream = ?6, since = ?7, last_beat_at = ?7 where session_id = ?1 and profile_id = ?2')
    .bind(sessionId, me, fresh.sessionId, JSON.stringify(got.map((t) => t.mid)), JSON.stringify(got.filter((t) => t.trackName === 'video').map((t) => t.mid)), s.stream, nowIso()).run();
  return say(200, { sessionDescription: pulled.sessionDescription, iceServers: ICE_SERVERS });
}

async function viewerBeat(env, sessionId, me) {
  const row = await env.DB.prepare(`select s.publish_session, s.stream, v.stream as mine from live_rtc_streams s
    left join live_rtc_viewers v on v.session_id = s.session_id and v.profile_id = ?2 where s.session_id = ?1`).bind(sessionId, me).first();
  if (!row?.publish_session) return say(200, { waiting: true });
  // The host has connected again, or this seat was given back: connect again.
  if (row.mine === null || row.mine !== row.stream) return say(200, { again: true });
  await env.DB.prepare('update live_rtc_viewers set last_beat_at = ?3 where session_id = ?1 and profile_id = ?2').bind(sessionId, me, nowIso()).run();
  return say(200, { ok: true });
}

export async function liveRealtime({ env, actor, request }) {
  if (!actor.signedIn) return say(401, { error: 'Sign in first.' });
  const v = await viewerOf(env, actor);
  const body = await bodyOf(request, 256 * 1024);
  if (!body) return say(400, { error: 'That request can’t be read.' });
  const sessionId = String(body.sessionId ?? '');
  if (!UUID.test(sessionId)) return say(404, { error: 'That session can’t be found.' });
  const action = String(body.action ?? '');
  const config = readRealtimeConfig(keysOf(env));

  if (action === 'leave') { await endSeat(env, config, sessionId, v.id); return say(200, { ok: true }); }

  const role = await livePassRole(env, v, sessionId);
  const session = role ? await env.DB.prepare('select kind, provider from live_sessions where id = ?1').bind(sessionId).first() : null;
  if (!session || session.kind !== 'camera' || session.provider !== 'cloudflare_realtime') {
    await endSeat(env, config, sessionId, v.id);
    return say(403, { error: ENDED_NOTE, ended: true });
  }
  if (!config || !(await realtimeModuleOn(env))) return say(503, { error: REALTIME_NOT_CONNECTED, connected: false });

  if (role === 'host') {
    if (action === 'stop') { await stopLiveStream(env, sessionId); return say(200, { ok: true }); }
    if (action === 'publish') return publish(env, config, sessionId, body, await settingsOf(env));
    if (action === 'beat') return hostBeat(env, config, sessionId, await settingsOf(env));
    return say(400, { error: 'Choose publish, beat or stop.' });
  }
  if (action === 'watch') return watch(env, config, sessionId, v.id, await settingsOf(env));
  if (action === 'beat') return viewerBeat(env, sessionId, v.id);
  if (action === 'answer') {
    const seat = await seatOf(env, sessionId, v.id);
    if (!seat?.receive_session) return say(409, { error: 'Join the session first.', again: true });
    if (!isSessionDescription(body.answer, 'answer')) return say(400, { error: 'That can’t be connected.' });
    const r = await callRealtime(renegotiate(config, seat.receive_session, body.answer));
    return r.ok ? say(200, { ok: true }) : say(502, { error: r.error ?? 'The picture couldn’t be connected. Try again.' });
  }
  return say(400, { error: 'Choose watch, answer, beat or leave.' });
}
