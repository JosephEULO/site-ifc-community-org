// Self-tape uploads (self_tape_upload; CAST-001; docs/collective-plus/modules/10-self-tape-uploads). Mounted by
// `pnpm gen:modules`. Every route names this module and its access rule; the switch (and its parent, Casting calls) is
// checked before the handler runs (moduleGate.js: a missing row reads OFF). Uses the data service only through its door.
//
// On a casting call that asks for a self-tape (audition self_tape or either), the applicant applies as usual and says
// they'll upload (auditions.js takes `tapeUpload` while this switch is on), then uploads one video here:
//   PUT    /m/self-tape-upload/applications/:id/tape     the video itself as the body (MP4, MOV or WebM, MAX_BYTES at most,
//                                                        checked from its first bytes); replaces the one before
//   DELETE /m/self-tape-upload/applications/:id/tape     the applicant takes it down (or the Super Admin, audited)
//   POST   /m/self-tape-upload/applications/:id/play     a link that plays it for PLAY_MINUTES, for the applicant, the
//                                                        call's poster or the Super Admin (audited when not the poster)
//   GET    /m/self-tape-upload/play/:token               the video, with Range support, for whoever holds a live link
//   GET    /m/self-tape-upload/mine                      the applicant's own tape calls and tapes
//   GET    /m/self-tape-upload/calls/:id                 the poster's list: which applicants uploaded a tape
//   GET    /m/self-tape-upload/limits                    the size and kinds allowed, and whether uploads work here
// The videos live in the MEDIA bucket under self-tapes/, private. The daily job (worker/jobs.js) removes each one 90 days
// after its call closes, at once when its application is withdrawn, and when its application, call or account is gone.
import { auditStatement, json, kitModuleOn, anyone, member, nowIso, requireLevel, superAdmin } from '../../../cloudflare/data/src/public.js';
import { sweepTapes } from './jobs.js';

const ID = 'self_tape_upload';
export const MAX_BYTES = 100 * 1024 * 1024;
/** The size limit in force: MAX_BYTES, or a smaller one set with the Worker setting SELF_TAPE_MAX_BYTES. */
export const maxBytes = (env) => {
  const n = Number(env?.SELF_TAPE_MAX_BYTES);
  return Number.isInteger(n) && n > 0 && n < MAX_BYTES ? n : MAX_BYTES;
};
const mb = (bytes) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
export { KEEP_DAYS } from './jobs.js';
import { KEEP_DAYS } from './jobs.js';
export const PLAY_MINUTES = 10;
const PREFIX = 'self-tapes/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isAdmin = (actor) => actor?.signedIn && actor.role === 'super_admin' && !actor.viewAs;
const today = () => nowIso().slice(0, 10);
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
/** Takes self-tapes: the call's audition kind. */
export const takesTapes = (audition) => audition === 'self_tape' || audition === 'either';
/** Open for tapes: open, and not past its closing day. */
export const callOpen = (c) => c.status === 'open' && (c.apply_by === null || c.apply_by === undefined || c.apply_by >= today());

/**
 * What a video really is, from its first bytes (never the name or the type the browser said): MP4 or MOV (an ISO box,
 * "ftyp", with "qt  " for QuickTime; older MOVs start with a moov, mdat, wide or free box) or WebM (the EBML header). Null
 * when it is none of them.
 */
export function videoType(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head ?? []);
  if (b.length < 12) return null;
  const box = String.fromCharCode(b[4], b[5], b[6], b[7]);
  if (box === 'ftyp') return String.fromCharCode(b[8], b[9], b[10], b[11]) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (['moov', 'mdat', 'wide', 'free'].includes(box)) return 'video/quicktime';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The application with its call, or null. */
async function applicationOf(env, id) {
  if (!UUID.test(String(id ?? ''))) return null;
  return env.DB.prepare(`select a.id, a.applicant_id, a.status, a.casting_call_id, c.id as call_id, c.created_by as poster, c.status as call_status,
      c.apply_by, c.audition, c.title from applications a join casting_calls c on c.id = a.casting_call_id where a.id = ?1`).bind(id).first();
}

/** The tape row (null before the migration or when there is none). */
async function tapeOf(env, applicationId) {
  try { return await env.DB.prepare('select * from self_tapes where application_id = ?1 and removed_at is null').bind(applicationId).first(); }
  catch (e) { if (noTable(e)) return null; throw e; }
}

/**
 * The applicant still counts: not deleted, trashed or hibernated, and no block between them and the viewer either way
 * (the rules every module follows). The applicant and the Super Admin always see their own way.
 */
async function applicantVisibleTo(env, applicantId, viewerId) {
  return Boolean(await env.DB.prepare(`select 1 from profiles p where p.id = ?1 and p.deleted_at is null and p.trashed_at is null
      and not exists (select 1 from member_activity ma where ma.profile_id = p.id and ma.hibernated_at is not null)
      and not exists (select 1 from member_blocks b where (b.blocker_id = p.id and b.blocked_id = ?2) or (b.blocker_id = ?2 and b.blocked_id = p.id))`)
    .bind(applicantId, viewerId).first());
}

/** Who may watch: the applicant, the call's poster (applicant still visible to them) or the Super Admin. */
async function mayWatch(env, actor, a) {
  if (!actor?.signedIn) return false;
  if (a.applicant_id === actor.id) return true;
  if (isAdmin(actor)) return true;
  return a.poster === actor.id && a.status !== 'withdrawn' && (await applicantVisibleTo(env, a.applicant_id, actor.id));
}

/** The switch for watching and listing: on (with Casting calls), or the Super Admin's team look. */
async function watchClosed(env, actor) {
  if (isAdmin(actor)) return null;
  return (await kitModuleOn(env, ID)) ? null : OFF();
}

/**
 * Streams the body into R2 without holding it in memory: reads the first bytes to check what it is, then writes them and
 * the rest through a FixedLengthStream of the declared length (R2 needs the length; a body longer or shorter fails).
 * Answers { type } or { problem }.
 */
export async function storeVideo(bucket, key, body, length) {
  const reader = body.getReader();
  let head = new Uint8Array(0);
  while (head.length < 12) {
    const { done, value } = await reader.read();
    if (done) break;
    const next = new Uint8Array(head.length + value.length);
    next.set(head); next.set(value, head.length); head = next;
  }
  const type = videoType(head);
  if (!type) { await reader.cancel().catch(() => {}); return { problem: 'That file isn’t a video we can take. Upload an MP4, MOV or WebM video.' }; }
  const { readable, writable } = new FixedLengthStream(length);
  const writer = writable.getWriter();
  const pump = (async () => {
    await writer.write(head);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await writer.write(value);
    }
    await writer.close();
  })();
  try {
    await Promise.all([bucket.put(key, readable, { httpMetadata: { contentType: type } }), pump]);
  } catch {
    await reader.cancel().catch(() => {});
    await bucket.delete(key).catch(() => {});
    return { problem: 'The upload didn’t finish. Try again.' };
  }
  return { type };
}

/** PUT /m/self-tape-upload/applications/:id/tape: the applicant's video for their application. */
/** Deletes every object under the application's folder but the one its row names now (and an earlier key outside it). */
async function keepOnly(env, folder, application, earlier) {
  const now = (await env.DB.prepare('select object_key from self_tapes where application_id = ?1').bind(application).first())?.object_key ?? null;
  const extra = [];
  let cursor;
  do {
    const page = await env.MEDIA.list({ prefix: folder, cursor });
    for (const o of page.objects) if (o.key !== now) extra.push(o.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  if (earlier && earlier !== now && !earlier.startsWith(folder)) extra.push(earlier);
  if (extra.length) await env.MEDIA.delete(extra).catch(() => {});
}

async function upload({ env, actor, params, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (!env.MEDIA) return refused('Uploads aren’t set up here yet. Send a link to your tape instead.', 503);
  const a = await applicationOf(env, params.id);
  if (!a || a.applicant_id !== actor.id) return refused('That application isn’t yours.', 404);
  if (a.status === 'withdrawn') return refused('That application was withdrawn.', 409);
  if (!takesTapes(a.audition)) return refused('This casting call doesn’t ask for a self-tape.', 409);
  if (!callOpen({ status: a.call_status, apply_by: a.apply_by })) return refused('This casting call is closed, so its tapes can’t change.', 409);
  const length = Number(request.headers.get('Content-Length') ?? '');
  if (!Number.isInteger(length) || length <= 0) return refused('Choose a video to upload.', 411);
  if (length > maxBytes(env)) return refused(`Videos can be up to ${mb(maxBytes(env))}. Try exporting a smaller one.`, 413);
  if (!request.body) return refused('Choose a video to upload.', 411);
  let before;
  try { before = await env.DB.prepare('select object_key from self_tapes where application_id = ?1').bind(a.id).first(); }
  catch (e) { if (noTable(e)) return refused('Self-tape uploads need their database update first (migration 0230).', 409); throw e; }
  const key = `${PREFIX}${a.call_id}/${a.id}/${crypto.randomUUID()}`;
  const stored = await storeVideo(env.MEDIA, key, request.body, length);
  if (stored.problem) return refused(stored.problem, 415);
  const at = nowIso();
  await env.DB.prepare(`insert into self_tapes (application_id, call_id, profile_id, object_key, content_type, size_bytes, uploaded_at, removed_at, removed_why)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, null, null)
      on conflict (application_id) do update set object_key = ?4, content_type = ?5, size_bytes = ?6, uploaded_at = ?7, removed_at = null, removed_why = null`)
    .bind(a.id, a.call_id, actor.id, key, stored.type, length, at).run();
  // Only the file the row now names stays: an earlier tape, or one from a second upload sent at the same time, goes.
  await keepOnly(env, `${PREFIX}${a.call_id}/${a.id}/`, a.id, before?.object_key);
  return json({ application_id: a.id, content_type: stored.type, size_bytes: length, uploaded_at: at });
}

/** DELETE /m/self-tape-upload/applications/:id/tape: the applicant takes their tape down, or the Super Admin (audited). */
async function remove({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const closed = await watchClosed(env, actor);
  if (closed) return closed;
  const a = await applicationOf(env, params.id);
  const own = a && a.applicant_id === actor.id;
  if (!a || !(own || isAdmin(actor))) return refused('That tape isn’t yours to take down.', 404);
  const tape = await tapeOf(env, a.id);
  if (!tape) return refused('There’s no uploaded tape on that application.', 404);
  if (tape.object_key && env.MEDIA) await env.MEDIA.delete(tape.object_key);
  const out = [env.DB.prepare("update self_tapes set removed_at = ?2, removed_why = ?3, object_key = null where application_id = ?1")
    .bind(a.id, nowIso(), own ? 'applicant' : 'staff')];
  if (!own) out.push(auditStatement(env, actor.id, 'content', `Took down a self-tape on the casting call ${a.title ?? ''}`.trim(), { kind: 'self_tape', target: a.id, action: 'delete' }));
  await env.DB.batch(out);
  return json(true);
}

/** POST /m/self-tape-upload/applications/:id/play: a play link for one viewer, good for PLAY_MINUTES. */
async function play({ env, actor, params }) {
  const closed = await watchClosed(env, actor);
  if (closed) return closed;
  const a = await applicationOf(env, params.id);
  if (!a || !(await mayWatch(env, actor, a))) return refused('That tape isn’t here.', 404);
  const tape = await tapeOf(env, a.id);
  if (!tape?.object_key) return refused('There’s no uploaded tape on that application.', 404);
  const token = newToken();
  const expires = new Date(Date.now() + PLAY_MINUTES * 60e3).toISOString();
  const out = [
    env.DB.prepare('delete from self_tape_plays where expires_at < ?1').bind(nowIso()),
    env.DB.prepare('insert into self_tape_plays (token_hash, application_id, viewer_id, expires_at) values (?1, ?2, ?3, ?4)').bind(await sha256(token), a.id, actor.id, expires),
  ];
  // Every staff action is in the Audit log: the Super Admin watching a tape that isn't on their own call.
  if (a.applicant_id !== actor.id && a.poster !== actor.id) {
    out.push(auditStatement(env, actor.id, 'content', `Watched a self-tape on the casting call ${a.title ?? ''}`.trim(), { kind: 'self_tape', target: a.id }));
  }
  await env.DB.batch(out);
  return json({ path: `/m/self-tape-upload/play/${token}`, expires_at: expires, content_type: tape.content_type });
}

/** GET /m/self-tape-upload/play/:token: the video for a live play link, whole or by Range. No session needed (a video tag). */
async function stream({ env, params, request }) {
  if (!TOKEN.test(String(params.token ?? '')) || !env.MEDIA) return new Response('Not found', { status: 404 });
  let row;
  try {
    row = await env.DB.prepare(`select p.application_id, p.viewer_id, t.object_key, t.content_type, t.size_bytes from self_tape_plays p
        join self_tapes t on t.application_id = p.application_id and t.removed_at is null where p.token_hash = ?1 and p.expires_at > ?2`)
      .bind(await sha256(params.token), nowIso()).first();
  } catch (e) { if (noTable(e)) row = null; else throw e; }
  if (!row?.object_key) return new Response('Not found', { status: 404 });
  const size = row.size_bytes;
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  let range = null;
  if (m && (m[1] !== '' || m[2] !== '')) {
    const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    range = { start, end };
  }
  const obj = await env.MEDIA.get(row.object_key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined);
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = {
    'Content-Type': row.content_type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
    'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  };
  if (range) return new Response(obj.body, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${size}`, 'Content-Length': String(range.end - range.start + 1) } });
  return new Response(obj.body, { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
}

const tapeOut = (t) => (t && t.removed_at === null && t.object_key ? { content_type: t.content_type, size_bytes: t.size_bytes, uploaded_at: t.uploaded_at } : null);

/** GET /m/self-tape-upload/mine: the applicant's applications to calls that take tapes, newest first, with their tapes. */
async function mine({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { results } = await env.DB.prepare(`select a.id, a.status, a.role_key, a.created_at, c.id as call_id, c.title, c.status as call_status, c.apply_by, c.audition, c.roles
      from applications a join casting_calls c on c.id = a.casting_call_id
      where a.applicant_id = ?1 and c.audition in ('self_tape', 'either') and a.status <> 'withdrawn'
        and not exists (select 1 from profiles tx where tx.id = c.created_by and tx.trashed_at is not null)
      order by a.created_at desc limit 100`).bind(actor.id).all();
  let tapes = [];
  if (results.length) {
    try {
      tapes = (await env.DB.prepare(`select * from self_tapes where profile_id = ?1 and removed_at is null`).bind(actor.id).all()).results;
    } catch (e) { if (!noTable(e)) throw e; }
  }
  const byApp = new Map(tapes.map((t) => [t.application_id, t]));
  return json(results.map((r) => {
    let roles = [];
    try { roles = JSON.parse(r.roles ?? '[]'); } catch { roles = []; }
    const role = Array.isArray(roles) ? roles.find((x) => x?.id === r.role_key) : null;
    return {
      application_id: r.id, call_id: r.call_id, title: r.title, role_name: typeof role?.name === 'string' ? role.name : null,
      status: r.status, applied_at: r.created_at, closes_on: r.apply_by ?? null,
      open: callOpen({ status: r.call_status, apply_by: r.apply_by }), tape: tapeOut(byApp.get(r.id) ?? null),
    };
  }));
}

/** GET /m/self-tape-upload/calls/:id: the poster's (or the Super Admin's) list of who uploaded a tape on the call. */
async function forCall({ env, actor, params }) {
  const closed = await watchClosed(env, actor);
  if (closed) return closed;
  const call = UUID.test(String(params.id ?? '')) ? await env.DB.prepare('select id, created_by, title from casting_calls where id = ?1').bind(params.id).first() : null;
  if (!call || !(call.created_by === actor.id || isAdmin(actor))) return json([]);
  let rows = [];
  try {
    rows = (await env.DB.prepare(`select t.application_id, t.content_type, t.size_bytes, t.uploaded_at, a.applicant_id, p.display_name
        from self_tapes t join applications a on a.id = t.application_id join profiles p on p.id = a.applicant_id
        where t.call_id = ?1 and t.removed_at is null and a.status <> 'withdrawn' and p.deleted_at is null and p.trashed_at is null
          and not exists (select 1 from member_activity ma where ma.profile_id = p.id and ma.hibernated_at is not null)
          and not exists (select 1 from member_blocks b where (b.blocker_id = p.id and b.blocked_id = ?2) or (b.blocker_id = ?2 and b.blocked_id = p.id))
        order by t.uploaded_at`).bind(call.id, actor.id).all()).results;
  } catch (e) { if (!noTable(e)) throw e; }
  return json(rows.map((r) => ({ application_id: r.application_id, applicant: { id: r.applicant_id, name: r.display_name }, content_type: r.content_type, size_bytes: r.size_bytes, uploaded_at: r.uploaded_at })));
}

/** GET /m/self-tape-upload/limits: what may be uploaded, and whether uploads work on this site. */
async function limits({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  return json({ max_bytes: maxBytes(env), kinds: ['mp4', 'mov', 'webm'], keep_days: KEEP_DAYS, ready: Boolean(env.MEDIA) });
}

/** POST /m/self-tape-upload/sweep (Super Admin): runs the daily clean-up now, as the job would. One Audit log line. */
async function sweepByHand({ env, actor }) {
  const result = await sweepTapes(env, new Date());
  await env.DB.batch([auditStatement(env, actor.id, 'content', 'Ran the self-tape clean-up by hand', { kind: 'self_tape', detail: `Removed ${result.removed}` })]);
  return json(result);
}

export const routes = [
  { method: 'GET', path: '/m/self-tape-upload/limits', module: ID, allow: member, handler: limits },
  { method: 'GET', path: '/m/self-tape-upload/mine', module: ID, allow: member, handler: mine },
  { method: 'GET', path: '/m/self-tape-upload/calls/:id', module: ID, allow: member, handler: forCall },
  { method: 'PUT', path: '/m/self-tape-upload/applications/:id/tape', module: ID, allow: member, handler: upload },
  { method: 'DELETE', path: '/m/self-tape-upload/applications/:id/tape', module: ID, allow: member, handler: remove },
  { method: 'POST', path: '/m/self-tape-upload/applications/:id/play', module: ID, allow: member, handler: play },
  { method: 'GET', path: '/m/self-tape-upload/play/:token', module: ID, allow: anyone, handler: stream },
  { method: 'POST', path: '/m/self-tape-upload/sweep', module: ID, allow: superAdmin, handler: sweepByHand },
];
