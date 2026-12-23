// meeting_recording (REC-001; owner, Dec 22, 2026: "Meetings only"): the host of a meeting on Cloudflare Realtime can record it
// once everyone in it has agreed. Calls between members (messengerCalls.js) are never recorded: nothing here takes a call.
//   POST   /meeting-recordings              { meeting }         the host asks everyone (and agrees by asking)
//   POST   /meeting-recordings/:id/answer   { agree }           someone in the meeting, or about to enter it, answers; no stops it
//   POST   /meeting-recordings/:id/start    { type }            the host's browser, once everyone here has agreed
//   POST   /meeting-recordings/:id/parts/:n (bytes) ?last=1     the recording, 5 MB at a time, as it is made
//   POST   /meeting-recordings/:id/stop                         the host stops asking or recording
//   POST   /meeting-recordings/:id/finish                       the last part has arrived: it can be watched
//   GET    /meeting-recordings                                  the ones I may watch
//   GET    /meeting-recordings/all                              Super Admin: which exist (never a way to watch them)
//   DELETE /meeting-recordings/:id                              its host, or the Super Admin (audited)
// The meeting itself (live.js realtimeRoom) asks here at every step: with a recording running, nobody who hasn't agreed is
// connected, and its heartbeat tells every page to show the REC sign. The host's browser makes the file; if it goes away,
// the parts that arrived become the recording. Files: MEDIA meeting-recordings/{host}/{id}.{webm|mp4}, watched through the
// media Worker's short-lived links by the host and the people who were in it (canReadRecording). Kept KEEP_DAYS days.
import { anyone, superAdmin } from '../policies.js';
import { HttpError, json, nowIso, readJson } from '../http.js';
import { auditStatement } from '../audit.js';
import { gateOpen } from '../modules.js';
import { viewerOf } from '../posts.js';

export const REC_MODULE = 'meeting_recording';
export const REC_BUCKET = 'meeting-recordings';
export const KEEP_DAYS = 30;
export const PART_BYTES = 5 * 1024 * 1024;
export const MAX_BYTES = 1024 * 1024 * 1024;
export const MAX_MS = 2 * 3600e3;
/** Someone whose browser hasn't checked in for this long isn't in the meeting. */
const QUIET_MS = 45_000;
/** How long the host's browser has to send the rest after it ended. */
const REST_MS = 10 * 60_000;
/** How long a file without a row is left alone before it is deleted. */
const ORPHAN_MS = 86_400_000;
/** A meeting that said no this often isn't asked again. */
const MAX_NOS = 3;
const ID = /^[0-9a-f-]{36}$/i;

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const parse = (s) => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const no = (message, status = 400, extra = {}) => json({ error: message, errors: [message], ...extra }, status);
const keyOf = (r) => `${REC_BUCKET}/${r.path}`;

/** 'missing' before the migration (nothing may be read), 'off', or 'on'. */
export async function recordingSwitch(env) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(REC_MODULE).first();
  if (!row) return 'missing';
  return row.enabled === 1 && (await gateOpen(env, REC_MODULE)) ? 'on' : 'off';
}

const activeIn = (env, meetingId) => env.DB.prepare("select * from meeting_recordings where meeting_id = ?1 and status in ('asking', 'recording')").bind(meetingId).first();
/** The people in the meeting now who haven't agreed to this recording. */
const NOT_AGREED = `from meeting_rtc r where r.meeting_id = ?1 and r.last_beat_at > ?2
  and not exists (select 1 from meeting_recording_people p where p.recording_id = ?3 and p.profile_id = r.profile_id and p.answer = 'agreed')`;

/** Stops asking or recording, for everyone. A recording that was only asked for kept nothing. */
async function stop(env, id, reason) {
  await env.DB.prepare("update meeting_recordings set status = case status when 'recording' then 'ended' else 'none' end, reason = ?2, ended_at = ?3 where id = ?1 and status in ('asking', 'recording')").bind(id, reason, nowIso()).run();
}

/** The host left, or the meeting ended. */
export async function recordingOver(env, meetingId, who = null) {
  if ((await recordingSwitch(env)) === 'missing') return;
  const r = await activeIn(env, meetingId);
  if (r && (who === null || r.host_id === who)) await stop(env, r.id, who === null ? 'meeting_ended' : 'host_left');
}

/** What someone is told who may not be connected, because this meeting is being recorded and they haven't agreed; else null. */
export async function mustAgree(env, meetingId, me) {
  if ((await recordingSwitch(env)) !== 'on') return null;
  const r = await activeIn(env, meetingId);
  if (r?.status !== 'recording') return null;
  const mine = await env.DB.prepare('select answer from meeting_recording_people where recording_id = ?1 and profile_id = ?2').bind(r.id, me).first();
  if (mine?.answer === 'agreed') return null;
  const host = await env.DB.prepare('select display_name from profiles where id = ?1').bind(r.host_id).first();
  return { error: 'This meeting is being recorded. You can join once you agree.', needsConsent: true, ended: true, recording: { id: r.id, host: (host?.display_name || 'A member').slice(0, 80), keepDays: KEEP_DAYS } };
}

/** The heartbeat's word about recording: nothing at all while the switch is off, so an answer reads as before. */
export async function recordingNews(env, meetingId, me) {
  const on = await recordingSwitch(env);
  if (on === 'missing') return {};
  let r = await activeIn(env, meetingId);
  if (r) {
    const host = await env.DB.prepare('select last_beat_at from meeting_rtc where meeting_id = ?1 and profile_id = ?2').bind(meetingId, r.host_id).first();
    const over = on === 'off' ? 'switched_off' : !host || host.last_beat_at < ago(QUIET_MS) ? 'host_left' : r.status === 'recording' && r.started_at < ago(MAX_MS) ? 'limit' : null;
    if (over) { await stop(env, r.id, over); r = null; }
  }
  if (on === 'off') return {};
  if (!r) {
    // Said for a minute, so every page can tell its member why the sign went.
    const last = await env.DB.prepare(`select m.*, p.answer from meeting_recordings m left join meeting_recording_people p on p.recording_id = m.id and p.profile_id = ?2
      where m.meeting_id = ?1 and m.ended_at > ?3 order by m.ended_at desc limit 1`).bind(meetingId, me, ago(60_000)).first();
    return { recording: last ? { id: last.id, status: 'over', reason: last.reason, wasOn: Boolean(last.started_at), isHost: last.host_id === me, overForMs: Math.max(0, Date.now() - Date.parse(last.ended_at)) } : null };
  }
  const mine = await env.DB.prepare('select answer, told_at from meeting_recording_people where recording_id = ?1 and profile_id = ?2').bind(r.id, me).first();
  if (r.status === 'recording' && mine?.answer === 'agreed' && !mine.told_at) await env.DB.prepare('update meeting_recording_people set told_at = ?3 where recording_id = ?1 and profile_id = ?2').bind(r.id, me, nowIso()).run();
  const host = await env.DB.prepare('select display_name from profiles where id = ?1').bind(r.host_id).first();
  const out = { id: r.id, status: r.status, isHost: r.host_id === me, host: (host?.display_name || 'A member').slice(0, 80), agreed: mine?.answer === 'agreed', keepDays: KEEP_DAYS };
  if (r.host_id === me) {
    const waiting = (await env.DB.prepare(`select (select display_name from profiles where id = r.profile_id) as name ${NOT_AGREED} order by r.profile_id`).bind(meetingId, ago(QUIET_MS), r.id).all()).results;
    const people = (await env.DB.prepare("select profile_id, told_at from meeting_recording_people where recording_id = ?1 and answer = 'agreed'").bind(r.id).all()).results;
    out.waitingFor = waiting.map((w) => (w.name || 'A member').slice(0, 80));
    out.people = people.map((p) => p.profile_id);
    // Every page here shows the sign: only now may the host's browser take the first picture.
    const untold = await env.DB.prepare(`select 1 from meeting_rtc r where r.meeting_id = ?1 and r.last_beat_at > ?2
      and not exists (select 1 from meeting_recording_people p where p.recording_id = ?3 and p.profile_id = r.profile_id and p.told_at is not null)`).bind(meetingId, ago(QUIET_MS), r.id).first();
    out.everyoneTold = r.status === 'recording' && !untold;
  }
  return { recording: out };
}

// Routes ------------------------------------------------------------------------------------------------------------------

async function me(env, actor, { on = true } = {}) {
  if (!actor.signedIn) return { fail: no('Sign in first.', 401) };
  const state = await recordingSwitch(env);
  if (state === 'missing' || (on && state !== 'on')) return { fail: json({ error: 'module_off', errors: ['Recording meetings is turned off.'] }, 404) };
  const v = await viewerOf(env, actor);
  if (!v.signedIn || v.isAi) return { fail: no('Sign in first.', 401) };
  return { v };
}
const rowOf = (env, id) => (ID.test(String(id ?? '')) ? env.DB.prepare('select * from meeting_recordings where id = ?1').bind(id).first() : null);
const inMeeting = (env, meetingId, who) => env.DB.prepare('select 1 from meeting_rtc where meeting_id = ?1 and profile_id = ?2 and last_beat_at > ?3').bind(meetingId, who, ago(QUIET_MS)).first();
const answered = (env, id, who, answer) => env.DB.prepare(`insert into meeting_recording_people (recording_id, profile_id, answer, answered_at) values (?1, ?2, ?3, ?4)
  on conflict (recording_id, profile_id) do update set answer = excluded.answer, answered_at = excluded.answered_at`).bind(id, who, answer, nowIso());

async function ask({ env, actor, request }) {
  const c = await me(env, actor);
  if (c.fail) return c.fail;
  const { meeting = null } = (await readJson(request)) ?? {};
  const m = ID.test(String(meeting ?? '')) ? await env.DB.prepare("select id, host_id, title from meetings where id = ?1 and status = 'live'").bind(meeting).first() : null;
  if (!m) return no('That meeting can’t be found.', 404);
  if (m.host_id !== c.v.id) return no('Only the host can record this meeting.', 403);
  if (!(await inMeeting(env, m.id, c.v.id))) return no('Join the meeting first.', 409);
  if (!env.MEDIA) return no('Recordings can’t be stored right now.', 503);
  const nos = (await env.DB.prepare("select count(*) as n from meeting_recordings where meeting_id = ?1 and reason in ('declined', 'withdrew')").bind(m.id).first()).n;
  if (nos >= MAX_NOS) return no('People in this meeting have said no to recording, so they won’t be asked again.', 409);
  const id = crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare("insert into meeting_recordings (id, meeting_id, host_id, title, status, asked_at) values (?1, ?2, ?3, ?4, 'asking', ?5)").bind(id, m.id, c.v.id, m.title, nowIso()),
      answered(env, id, c.v.id, 'agreed'),
    ]);
  } catch (e) {
    if (/unique/i.test(String(e?.message))) return no('This meeting is already being recorded.', 409);
    throw e;
  }
  return json({ id });
}

async function answer({ env, actor, params, request }) {
  const c = await me(env, actor);
  if (c.fail) return c.fail;
  const { agree = null } = (await readJson(request)) ?? {};
  const r = await rowOf(env, params.id);
  // Someone in the meeting, or someone at its door: the seat was theirs when they were told they have to agree first.
  const seat = r?.meeting_id && (await env.DB.prepare('select 1 from meeting_participants where meeting_id = ?1 and profile_id = ?2 and last_seen_at > ?3').bind(r.meeting_id, c.v.id, ago(MAX_MS)).first());
  if (!r || !seat) return no('That recording can’t be found.', 404);
  if (r.status !== 'asking' && r.status !== 'recording') return json({ ok: true });
  if (agree === true) { await answered(env, r.id, c.v.id, 'agreed').run(); return json({ ok: true }); }
  if (agree !== false) return no('Choose to agree or not.');
  const was = await env.DB.prepare("select 1 from meeting_recording_people where recording_id = ?1 and profile_id = ?2 and answer = 'agreed'").bind(r.id, c.v.id).first();
  // Not agreeing at the door only keeps that person out: the people inside had all agreed.
  if (r.status === 'recording' && !was) return json({ ok: true });
  await answered(env, r.id, c.v.id, was ? 'withdrew' : 'declined').run();
  await stop(env, r.id, was ? 'withdrew' : 'declined');
  return json({ ok: true });
}

/** The recording, if I am its host. */
async function hosted(env, actor, id, options) {
  const c = await me(env, actor, options);
  if (c.fail) return c;
  const r = await rowOf(env, id);
  return r && r.host_id === c.v.id ? { v: c.v, r } : { fail: no('That recording can’t be found.', 404) };
}

async function start({ env, actor, params, request }) {
  const c = await hosted(env, actor, params.id);
  if (c.fail) return c.fail;
  const { r } = c;
  const { type = null } = (await readJson(request)) ?? {};
  const ext = { 'video/webm': 'webm', 'video/mp4': 'mp4' }[type];
  if (!ext) return no('This browser can’t record in a format we can keep.');
  if (r.status !== 'asking') return no('This recording has already started or stopped.', 409);
  const path = `${r.host_id}/${r.id}.${ext}`;
  const upload = await env.MEDIA.createMultipartUpload(`${REC_BUCKET}/${path}`, { httpMetadata: { contentType: type } });
  // Checked and started in one step, so nobody can come in between.
  const done = await env.DB.prepare(`update meeting_recordings set status = 'recording', started_at = ?4, type = ?5, path = ?6, upload_id = ?7
    where id = ?3 and status = 'asking' and exists (select 1 from meeting_rtc h where h.meeting_id = ?1 and h.profile_id = meeting_recordings.host_id and h.last_beat_at > ?2) and not exists (select 1 ${NOT_AGREED})`)
    .bind(r.meeting_id, ago(QUIET_MS), r.id, nowIso(), type, path, upload.uploadId).run();
  if (!done.meta.changes) { await upload.abort().catch(() => undefined); return no('Not everyone here has agreed yet.', 409, { code: 'waiting' }); }
  // Connections of people who had gone quiet and never agreed: they are asked when they come back.
  await env.DB.prepare(`delete from meeting_rtc where meeting_id = ?1 and not exists (select 1 from meeting_recording_people p where p.recording_id = ?2 and p.profile_id = meeting_rtc.profile_id and p.answer = 'agreed')`).bind(r.meeting_id, r.id).run();
  return json({ ok: true, partBytes: PART_BYTES, maxMs: MAX_MS });
}

const isVideo = (b, type) => (type === 'video/mp4' ? String.fromCharCode(...b.slice(4, 8)) === 'ftyp' : b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3);

async function part({ env, actor, params, request }) {
  const c = await hosted(env, actor, params.id, { on: false });
  if (c.fail) return c.fail;
  const { r } = c;
  const n = Number(params.n);
  const last = new URL(request.url).searchParams.get('last') === '1';
  const parts = parse(r.parts);
  if (r.status !== 'recording' && !(r.status === 'ended' && r.ended_at > ago(REST_MS))) return no('This recording is over.', 409, { over: true });
  if (!Number.isInteger(n) || n < 1 || n > parts.length + 1) return no('A part of the recording is missing.', 409);
  if (n <= parts.length) return json({ ok: true, parts: parts.length });
  if (Number(request.headers.get('Content-Length') ?? 0) > PART_BYTES) return no('That part is too large.', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > PART_BYTES || (!last && bytes.length !== PART_BYTES)) return no('That part isn’t the right size.', 400);
  if (n === 1 && !isVideo(bytes, r.type)) return no('That isn’t a recording.', 415);
  if (r.bytes + bytes.length > MAX_BYTES) { await stop(env, r.id, 'limit'); return no('The recording reached its largest size.', 409, { over: true }); }
  const sent = await env.MEDIA.resumeMultipartUpload(keyOf(r), r.upload_id).uploadPart(n, bytes);
  const kept = await env.DB.prepare('update meeting_recordings set parts = ?2, bytes = ?3 where id = ?1 and parts = ?4').bind(r.id, JSON.stringify([...parts, { n, etag: sent.etag }]), r.bytes + bytes.length, r.parts).run();
  if (!kept.meta.changes) return no('A part of the recording is missing.', 409);
  return json({ ok: true, parts: n });
}

/** Puts the parts that arrived together. Nothing arrived: nothing is kept. */
async function complete(env, r) {
  const parts = parse(r.parts);
  const upload = r.upload_id ? env.MEDIA.resumeMultipartUpload(keyOf(r), r.upload_id) : null;
  if (!parts.length) {
    await upload?.abort().catch(() => undefined);
    await env.DB.prepare("update meeting_recordings set status = 'none', upload_id = null, path = null where id = ?1 and status = 'ended'").bind(r.id).run();
    return false;
  }
  await upload.complete(parts.map((p) => ({ partNumber: p.n, etag: p.etag })));
  await env.DB.prepare("update meeting_recordings set status = 'ready', upload_id = null, expires_at = ?2 where id = ?1 and status = 'ended'").bind(r.id, new Date(Date.now() + KEEP_DAYS * 86_400_000).toISOString()).run();
  return true;
}

async function stopMine({ env, actor, params }) {
  const c = await hosted(env, actor, params.id, { on: false });
  if (c.fail) return c.fail;
  await stop(env, c.r.id, c.r.status === 'recording' ? 'stopped' : 'cancelled');
  return json({ ok: true });
}

async function finish({ env, actor, params }) {
  const c = await hosted(env, actor, params.id, { on: false });
  if (c.fail) return c.fail;
  if (c.r.status === 'ready' || c.r.status === 'none') return json({ kept: c.r.status === 'ready' });
  if (c.r.status !== 'ended') return no('Stop the recording first.', 409);
  return json({ kept: await complete(env, c.r) });
}

const shape = (r, extra) => ({ id: r.id, meetingId: r.meeting_id, spaceId: r.space_id ?? null, title: r.title, host: r.host_name || 'A member', startedAt: r.started_at, endedAt: r.ended_at, bytes: r.bytes, expiresAt: r.expires_at, ...extra });
const SHAPED = 'select m.*, t.space_id, h.display_name as host_name from meeting_recordings m left join meetings t on t.id = m.meeting_id left join profiles h on h.id = m.host_id';
/** Who may watch: its host, and whoever agreed and was in it while it ran. */
const MAY_WATCH = "m.status = 'ready' and m.expires_at > ?2 and (m.host_id = ?1 or exists (select 1 from meeting_recording_people p where p.recording_id = m.id and p.profile_id = ?1 and p.told_at is not null))";

async function list({ env, actor }) {
  const c = await me(env, actor, { on: false });
  if (c.fail) return c.fail;
  const { results } = await env.DB.prepare(`${SHAPED} where ${MAY_WATCH} order by m.started_at desc limit 50`).bind(c.v.id, nowIso()).all();
  return json(results.map((r) => shape(r, { path: r.path, mine: r.host_id === c.v.id })));
}

/** Super Admin: every recording there is. No path, so no way to watch from here. */
async function listAll({ env, actor }) {
  const c = await me(env, actor, { on: false });
  if (c.fail) return c.fail;
  const { results } = await env.DB.prepare(`${SHAPED} where m.status in ('recording', 'ended', 'ready') order by m.started_at desc limit 200`).all();
  return json(results.map((r) => shape(r, { status: r.status })));
}

async function remove(env, r) {
  if (r.upload_id && r.path) await env.MEDIA.resumeMultipartUpload(keyOf(r), r.upload_id).abort().catch(() => undefined);
  if (r.path) await env.MEDIA.delete(keyOf(r));
  await env.DB.prepare('delete from meeting_recordings where id = ?1').bind(r.id).run();
}

async function drop({ env, actor, params }) {
  const c = await me(env, actor, { on: false });
  if (c.fail) return c.fail;
  const r = await rowOf(env, params.id);
  const boss = actor.role === 'super_admin';
  if (!r || (r.host_id !== c.v.id && !boss)) return no('That recording can’t be found.', 404);
  if (r.status === 'recording' || r.status === 'asking') await stop(env, r.id, 'deleted');
  await remove(env, r);
  await auditStatement(env, c.v.id, 'live', `Deleted a meeting recording: ${r.title}`, { action: 'delete', before: { recording: r.id, meeting: r.meeting_id, host: r.host_id, startedAt: r.started_at, bytes: r.bytes }, detail: { byHost: r.host_id === c.v.id } }).run();
  return json(true);
}

/** The media Worker asks before it hands out a link. */
export async function canReadRecording(env, v, path) {
  if (!v.signedIn || (await recordingSwitch(env)) === 'missing') return false;
  return Boolean(await env.DB.prepare(`select 1 from meeting_recordings m where m.path = ?3 and ${MAY_WATCH}`).bind(v.id, nowIso(), path).first());
}

/** Every 10 minutes: finishes what a closed browser left behind, and deletes what has been kept long enough. */
export async function runMeetingRecordings(env) {
  if ((await recordingSwitch(env)) === 'missing' || !env.MEDIA) return { status: 200, body: { finished: 0, deleted: 0 } };
  const rows = async (where, ...b) => (await env.DB.prepare(`select * from meeting_recordings m where ${where} limit 50`).bind(...b).all()).results;
  // Nobody's browser is checking in any more, so no heartbeat has noticed.
  for (const r of await rows("m.status in ('asking', 'recording') and not exists (select 1 from meeting_rtc x where x.meeting_id = m.meeting_id and x.profile_id = m.host_id and x.last_beat_at > ?1)", ago(QUIET_MS))) await stop(env, r.id, 'host_left');
  let finished = 0;
  for (const r of await rows("m.status = 'ended' and m.ended_at < ?1", ago(REST_MS))) {
    try { if (await complete(env, r)) finished++; } catch (e) { console.error('meeting recording:', r.id, e?.message ?? e); }
  }
  const old = await rows("m.status = 'ready' and m.expires_at < ?1", nowIso());
  for (const r of old) await remove(env, r);
  return { status: 200, body: { finished, deleted: old.length + (await dropOrphans(env)) } };
}

/** A file whose row is gone: its host closed their account, or was removed for good, which deletes rows and not files. A day's
 *  grace, so a file is never judged by a moment. Only ever looks under meeting-recordings/. */
async function dropOrphans(env) {
  let dropped = 0;
  let cursor;
  do {
    const page = await env.MEDIA.list({ prefix: `${REC_BUCKET}/`, cursor, limit: 1000 });
    const aged = page.objects.filter((o) => o.uploaded.getTime() < Date.now() - ORPHAN_MS).map((o) => o.key);
    for (let i = 0; i < aged.length; i += 50) {
      const some = aged.slice(i, i + 50);
      const { results } = await env.DB.prepare(`select path from meeting_recordings where path in (${some.map((_, n) => `?${n + 1}`).join(', ')})`).bind(...some.map((k) => k.slice(REC_BUCKET.length + 1))).all();
      const known = new Set(results.map((r) => `${REC_BUCKET}/${r.path}`));
      const gone = some.filter((k) => !known.has(k));
      if (gone.length) await env.MEDIA.delete(gone);
      dropped += gone.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return dropped;
}

export const meetingRecordingRoutes = [
  { method: 'GET', path: '/meeting-recordings', module: REC_MODULE, allow: anyone, handler: list },
  { method: 'GET', path: '/meeting-recordings/all', module: REC_MODULE, allow: superAdmin, handler: listAll },
  { method: 'POST', path: '/meeting-recordings', module: REC_MODULE, allow: anyone, handler: ask },
  { method: 'POST', path: '/meeting-recordings/:id/answer', module: REC_MODULE, allow: anyone, handler: answer },
  { method: 'POST', path: '/meeting-recordings/:id/start', module: REC_MODULE, allow: anyone, handler: start },
  { method: 'POST', path: '/meeting-recordings/:id/parts/:n', module: REC_MODULE, allow: anyone, handler: part },
  { method: 'POST', path: '/meeting-recordings/:id/stop', module: REC_MODULE, allow: anyone, handler: stopMine },
  { method: 'POST', path: '/meeting-recordings/:id/finish', module: REC_MODULE, allow: anyone, handler: finish },
  { method: 'DELETE', path: '/meeting-recordings/:id', module: REC_MODULE, allow: anyone, handler: drop },
];
