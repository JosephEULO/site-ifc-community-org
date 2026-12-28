// Rough Cuts Events (migrations/0018_rough_cut_events.sql; Joey, Nov 28, 2026). A Super Admin makes an event, members send
// one of their Rough Cuts shared with Insight ("Share a rough cut", with its feedback categories and questions), and the
// Super Admin approves or declines each entry. Approved films make the event's lineup, in the order the Super Admin sets,
// and show on the Rough Cuts page. Members can withdraw their own entry. Notes on the films stay Insight's private notes
// (films.js): this module only decides which films are in the lineup.
// Switch rough_cut_events starts off; a missing row also reads as off. While it's off, members see no events and can't
// send films; the Super Admin can still set events up.
import { anyone, member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { watcher, readableFilms, filmRows } from './films.js';
import { gateOpen } from '../modules.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
// D1 takes at most 100 bound values per query; the watch rule uses ?1 to ?7, so film ids go in batches of 80 from ?8 (code check M1).
export const FILM_BATCH = 80;
export async function readableIn(env, c, filmIds, read = readableFilms) {
  const ids = [...new Set(filmIds.filter(Boolean))];
  const out = [];
  for (let i = 0; i < ids.length; i += FILM_BATCH) {
    const chunk = ids.slice(i, i + FILM_BATCH);
    out.push(...(await read(env, c, `f.id in (${chunk.map((_, k) => `?${k + 8}`).join(', ')})`, chunk)));
  }
  return out;
}
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : String(v));
const isSuperAdmin = (v) => v.signedIn && v.role === 'super_admin';
const STATUSES = ['draft', 'open', 'closed', 'archived'];
const OFF = 'Rough Cuts events are switched off right now.';
const LINK = (id) => `/rough-cuts/events/${id}`;

/** The switch: on only when its row says so (it starts off). */
async function eventsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'rough_cut_events'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'rough_cut_events'));
}

/** A date from the app (ISO text), as ISO; null when empty; undefined when it isn't a date. */
const when = (v) => {
  const s = txt(v);
  if (s === null || s.trim() === '') return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};
const wholeOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : undefined);

/** Whether members can still send films: the event is open and its closing time hasn't passed. */
const accepting = (e, now = nowIso()) => e.status === 'open' && (!e.submissions_close_at || now < e.submissions_close_at);

/** Who may read an event: the Super Admin always; anyone else only open or closed events while the switch is on. */
const mayRead = (v, on, e) => Boolean(e) && (isSuperAdmin(v) || (on && (e.status === 'open' || e.status === 'closed')));

async function cards(env, v, ids) {
  const rows = await byIds(env, 'select id, handle, display_name, avatar, is_demo, trashed_at from profiles where id in ({ids})', [...new Set(ids.filter(Boolean))]);
  return new Map(rows.filter((p) => (!p.trashed_at || p.id === v.id) && (p.is_demo !== 1 || v.demo))
    .map((p) => [p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) }]));
}

/** The cover picture (migration 0024), or an older cover link shown as one. */
const coverOf = (e) => parse(e.cover) ?? (e.cover_url ? { url: e.cover_url, focusX: 50, focusY: 50, zoom: 1 } : null);
const eventRow = (e) => ({
  id: e.id, title: e.title, description: e.description, starts_at: e.starts_at, place: e.place, submissions_close_at: e.submissions_close_at,
  slots: e.slots, max_minutes: e.max_minutes, cover_url: e.cover_url, cover: coverOf(e), status: e.status, accepting: accepting(e), created_at: e.created_at, updated_at: e.updated_at,
});

/** A picture from the picture editor: where it is (a path in the pictures bucket, or an https link) and its crop. */
const num = (x, lo, hi, dflt) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt);
/** An uploaded cover is one of this event's own pictures (rough_cut_event/{id}/…); an https link is an older cover. */
function cleanCover(p, eventId) {
  if (p === null || p === undefined) return null;
  if (typeof p !== 'object' || Array.isArray(p)) refuse('That picture can’t be used.');
  const path = typeof p.path === 'string' ? p.path.trim() : '';
  const url = typeof p.url === 'string' ? p.url.trim() : '';
  const where = path && path.length <= 300 && !path.includes('..') && path.startsWith(`rough_cut_event/${eventId}/`) && /^[\w./-]+$/.test(path) ? { path }
    : url && url.length <= 1000 && /^https:\/\/[^\s]+$/.test(url) ? { url } : null;
  if (!where) refuse('That picture can’t be used.');
  return { ...where, focusX: num(p.focusX, 0, 100, 50), focusY: num(p.focusY, 0, 100, 50), zoom: num(p.zoom, 1, 3, 1) };
}

/** The Super Admin sets or removes an event's cover picture. Uploading it is checked by media.js (kind rough_cut_event). */
async function setCover(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const e = isId(params.id) ? await env.DB.prepare('select id, title, cover from rough_cut_events where id = ?1').bind(params.id).first() : null;
  if (!e) refuse("That event isn't here.");
  const cover = cleanCover((await readJson(request)).cover, e.id);
  const before = parse(e.cover);
  await env.DB.batch([
    // A removed cover clears the older link too, so it doesn't come back.
    env.DB.prepare(`update rough_cut_events set cover = ?2, ${cover ? '' : 'cover_url = null, '}updated_at = ?3 where id = ?1`).bind(e.id, cover ? JSON.stringify(cover) : null, nowIso()),
    auditStatement(env, v.id, 'rough_cut_events', `${cover ? 'Changed' : 'Removed'} the cover picture of the Rough Cuts event "${e.title}"`, { kind: 'film', target: e.id }),
  ]);
  await dropOldCover(env, e.id, before?.path, cover?.path);
  return json(true);
}

/** A replaced or removed cover's files leave the pictures bucket: every size the media Worker made and the original
 *  (pictures/… and originals/pictures/…, the same file name). Needs the MEDIA bucket binding (staging); without it, or if
 *  R2 says no, the old files stay, as before, and the new cover is saved all the same. */
export async function dropOldCover(env, eventId, oldPath, newPath) {
  if (!env.MEDIA || typeof oldPath !== 'string' || oldPath === newPath || !oldPath.startsWith(`rough_cut_event/${eventId}/`)) return 0;
  const name = oldPath.split('/').pop().replace(/\.[a-z0-9]+$/i, '');
  if (!/^[\w-]{8,}$/.test(name) || (typeof newPath === 'string' && newPath.includes(`/${name}.`))) return 0;
  try {
    const keys = [];
    for (const prefix of [`pictures/rough_cut_event/${eventId}/`, `originals/pictures/rough_cut_event/${eventId}/`]) {
      let cursor;
      do {
        const page = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
        for (const o of page.objects) if (o.key.split('/').pop().startsWith(`${name}.`)) keys.push(o.key);
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    }
    if (keys.length) await env.MEDIA.delete(keys);
    return keys.length;
  } catch (err) {
    console.log('Rough Cuts cover clean-up skipped:', err instanceof Error ? err.message : 'unknown error');
    return 0;
  }
}

/** The reader's own entry in each event (not withdrawn), newest first. */
async function myEntries(env, v, eventIds) {
  if (!v.signedIn || !eventIds.length) return new Map();
  const rows = await byIds(env, `select n.id, n.event_id, n.film_id, n.status, n.host_note, f.title from rough_cut_event_entries n join films f on f.id = n.film_id
    where n.event_id in ({ids}) and n.member_id = ?1 and n.status <> 'withdrawn' order by n.created_at desc`, eventIds, [v.id]);
  const out = new Map();
  for (const r of rows) if (!out.has(r.event_id)) out.set(r.event_id, { id: r.id, film_id: r.film_id, film_title: r.title, status: r.status, host_note: r.host_note });
  return out;
}

// Reading -------------------------------------------------------------------------------------------------------------

/** Events for the Rough Cuts page: soonest first. The Super Admin also sees drafts, and archived ones with ?archived=1. */
async function listEvents(env, actor, url) {
  const v = await viewerOf(env, actor);
  const on = await eventsOn(env);
  const admin = isSuperAdmin(v);
  if (!on && !admin) return json([]);
  const statuses = admin ? (url.searchParams.get('archived') === '1' ? ['archived'] : ['draft', 'open', 'closed']) : ['open', 'closed'];
  const { results } = await env.DB.prepare(`select * from rough_cut_events where status in (${statuses.map((_, i) => `?${i + 1}`).join(', ')})
    order by case status when 'open' then 0 when 'draft' then 1 else 2 end, starts_at limit 50`).bind(...statuses).all();
  const ids = results.map((e) => e.id);
  const [lineups, waiting, mine] = await Promise.all([
    byIds(env, `select n.event_id, n.member_id, n.film_id from rough_cut_event_entries n where n.event_id in ({ids}) and n.status = 'approved' order by n.position`, ids),
    admin ? byIds(env, "select event_id, count(*) as n from rough_cut_event_entries where event_id in ({ids}) and status = 'waiting' group by event_id", ids) : [],
    myEntries(env, v, ids),
  ]);
  // Faces on the card only for films the reader may watch (the films' own rule, as on the event page). Code check L2.
  const lineupFilmIds = [...new Set(lineups.map((x) => x.film_id))];
  const watchable = lineupFilmIds.length
    ? new Set((await readableIn(env, await watcher(env, v), lineupFilmIds)).map((f) => f.id))
    : new Set();
  const people = await cards(env, v, lineups.filter((x) => watchable.has(x.film_id)).map((x) => x.member_id));
  const waitingBy = new Map(waiting.map((x) => [x.event_id, Number(x.n)]));
  return json(results.map((e) => {
    const line = lineups.filter((x) => x.event_id === e.id);
    return {
      ...eventRow(e), approved_count: line.length,
      lineup_people: line.filter((x) => watchable.has(x.film_id)).map((x) => people.get(x.member_id)).filter(Boolean).slice(0, 6),
      my_entry: mine.get(e.id) ?? null, ...(admin ? { waiting_count: waitingBy.get(e.id) ?? 0 } : {}),
    };
  }));
}

/** One event: its lineup (films the reader may watch, in order), the reader's own entry and, for the Super Admin, every entry. */
async function getEvent(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!isId(params.id)) return json(null);
  const e = await env.DB.prepare('select * from rough_cut_events where id = ?1').bind(params.id).first();
  if (!mayRead(v, await eventsOn(env), e)) return json(null);
  const admin = isSuperAdmin(v);
  const c = await watcher(env, v);
  const { results: entries } = await env.DB.prepare(`select * from rough_cut_event_entries where event_id = ?1 ${admin ? '' : "and status = 'approved'"}
    order by case status when 'approved' then 0 when 'waiting' then 1 when 'declined' then 2 else 3 end, position, created_at`).bind(e.id).all();
  const filmIds = [...new Set(entries.map((n) => n.film_id))];
  // The films' own rule decides who can watch each one (films.js); a film the reader can't watch is left out of the lineup.
  const films = await readableIn(env, c, filmIds);
  // Each film's feedback questions live on its own page (Insight), so the event sends none of them.
  const [rows, people, mine] = await Promise.all([filmRows(env, c, films), cards(env, v, entries.map((n) => n.member_id)), myEntries(env, v, [e.id])]);
  const raw = new Map(films.map((f) => [f.id, f]));
  const filmBy = new Map(rows.map((f) => [f.id, { ...f, ...pickInsight(raw.get(f.id)) }]));
  const entryOut = (n) => ({
    id: n.id, status: n.status, position: n.position, host_note: n.host_note, created_at: n.created_at, decided_at: n.decided_at,
    member: people.get(n.member_id) ?? null, film: filmBy.get(n.film_id) ?? null,
  });
  const lineup = entries.filter((n) => n.status === 'approved' && filmBy.has(n.film_id)).map(entryOut);
  return json({ ...eventRow(e), approved_count: entries.filter((n) => n.status === 'approved').length, lineup, my_entry: mine.get(e.id) ?? null, ...(admin ? { entries: entries.map(entryOut) } : {}) });
}
const pickInsight = (f) => ({ genre: f.genre, film_format: f.film_format, stage: f.stage, director: f.director, feedback_opens_at: f.feedback_opens_at, feedback_closes_at: f.feedback_closes_at });

/** The reader's own Rough Cuts shared with feedback that they could send: listed, newest first. */
async function myEligibleFilms(env, actor) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const { results } = await env.DB.prepare(`select id, title, runtime_minutes, created_at from films where owner_id = ?1 and kind = 'rough_cut' and insight = 1
    and status = 'listed' order by created_at desc limit 50`).bind(v.id).all();
  return json(results);
}

// The Super Admin's events ----------------------------------------------------------------------------------------------

/** The event's fields, checked; problems listed together, like the other forms. */
function cleanEvent(d, before = null) {
  const problems = [];
  const title = btrim(txt(d.title) ?? before?.title ?? '');
  const description = btrim(txt(d.description) ?? before?.description ?? '');
  const place = btrim(txt(d.place) ?? before?.place ?? '');
  const startsAt = 'startsAt' in d ? when(d.startsAt) : before?.starts_at;
  const closeAt = 'submissionsCloseAt' in d ? when(d.submissionsCloseAt) : before?.submissions_close_at ?? null;
  const slots = 'slots' in d ? wholeOrNull(d.slots) : before?.slots ?? 6;
  const maxMinutes = 'maxMinutes' in d ? wholeOrNull(d.maxMinutes) : before?.max_minutes ?? null;
  const cover = 'coverUrl' in d ? (btrim(txt(d.coverUrl) ?? '') || null) : before?.cover_url ?? null;
  const status = txt(d.status) ?? before?.status ?? 'draft';
  if (chars(title) < 3 || chars(title) > 120) problems.push('Give the event a name (3 to 120 characters).');
  if (chars(description) > 2000) problems.push('Keep the description under 2,000 characters.');
  if (chars(place) > 200) problems.push('Keep "where" under 200 characters.');
  if (!startsAt) problems.push('Pick the date and time the event starts.');
  if (closeAt === undefined) problems.push('Check the date submissions close.');
  if (startsAt && closeAt && closeAt > startsAt) problems.push('Submissions have to close before the event starts.');
  if (slots === undefined || slots === null || slots < 1 || slots > 50) problems.push('The lineup holds 1 to 50 films.');
  if (maxMinutes === undefined || (maxMinutes !== null && (maxMinutes < 1 || maxMinutes > 300))) problems.push('The longest film allowed is 1 to 300 minutes, or no limit.');
  if (cover !== null && (!/^https:\/\//.test(cover) || cover.length > 500)) problems.push('Use an https link for the cover image.');
  if (!STATUSES.includes(status)) problems.push('Choose draft, open, closed or archived.');
  if (problems.length) throw new Problems(problems);
  return { title, description, place, startsAt, closeAt, slots, maxMinutes, cover, status };
}

async function createEvent(env, actor, request) {
  const v = await viewerOf(env, actor);
  const x = cleanEvent(await readJson(request));
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into rough_cut_events (id, title, description, starts_at, place, submissions_close_at, slots, max_minutes, cover_url, status, created_by, created_at, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`)
      .bind(id, x.title, x.description, x.startsAt, x.place, x.closeAt, x.slots, x.maxMinutes, x.cover, x.status, v.id, now),
    auditStatement(env, v.id, 'rough_cut_events', `Made the Rough Cuts event "${x.title}"`, { kind: 'film', target: id, action: 'create', after: { status: x.status } }),
  ]);
  return json(id);
}

async function editEvent(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const e = isId(params.id) ? await env.DB.prepare('select * from rough_cut_events where id = ?1').bind(params.id).first() : null;
  if (!e) refuse("That event isn't here.");
  const x = cleanEvent(await readJson(request), e);
  const approved = Number((await env.DB.prepare("select count(*) as n from rough_cut_event_entries where event_id = ?1 and status = 'approved'").bind(e.id).first()).n);
  if (x.slots < approved) refuse(`The lineup already has ${approved} films. Remove some before lowering the number.`);
  await env.DB.batch([
    env.DB.prepare(`update rough_cut_events set title = ?2, description = ?3, starts_at = ?4, place = ?5, submissions_close_at = ?6, slots = ?7, max_minutes = ?8,
      cover_url = ?9, status = ?10, updated_at = ?11 where id = ?1`)
      .bind(e.id, x.title, x.description, x.startsAt, x.place, x.closeAt, x.slots, x.maxMinutes, x.cover, x.status, nowIso()),
    auditStatement(env, v.id, 'rough_cut_events', `Changed the Rough Cuts event "${x.title}"`, { kind: 'film', target: e.id, before: { status: e.status }, after: { status: x.status } }),
  ]);
  return json(true);
}

// Entries -----------------------------------------------------------------------------------------------------------------

/** A member sends one of their Rough Cuts shared with feedback; the entry's id. It waits for the Super Admin. */
async function sendFilm(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  if (!(await eventsOn(env)) && !isSuperAdmin(v)) refuse(OFF);
  const d = await readJson(request);
  const e = isId(params.id) ? await env.DB.prepare('select * from rough_cut_events where id = ?1').bind(params.id).first() : null;
  if (!e || (!isSuperAdmin(v) && !['open', 'closed'].includes(e.status))) refuse("That event isn't here.");
  if (!accepting(e)) refuse('Submissions for this event are closed.');
  const filmId = btrim(txt(d.filmId) ?? '');
  const f = isId(filmId) ? await env.DB.prepare("select id, title, runtime_minutes from films where id = ?1 and owner_id = ?2 and kind = 'rough_cut' and insight = 1 and status = 'listed'")
    .bind(filmId, v.id).first() : null;
  if (!f) refuse('Send one of your own Rough Cuts shared with feedback.');
  // An event with a length limit needs the film's runtime to check it (code check L1).
  if (e.max_minutes && !f.runtime_minutes) refuse(`Add your film's runtime first. This event takes films up to ${e.max_minutes} minutes.`);
  if (e.max_minutes && f.runtime_minutes > e.max_minutes) refuse(`This event takes films up to ${e.max_minutes} minutes.`);
  if (await env.DB.prepare("select 1 from rough_cut_event_entries where event_id = ?1 and member_id = ?2 and status in ('waiting', 'approved')").bind(e.id, v.id).first()) {
    refuse("You've already sent a film to this event. Withdraw it first to send a different one.");
  }
  const now = nowIso();
  const earlier = await env.DB.prepare('select id from rough_cut_event_entries where event_id = ?1 and film_id = ?2').bind(e.id, f.id).first();
  if (earlier) {
    // The same film again after it was declined or withdrawn: the old entry goes back to waiting.
    await env.DB.prepare("update rough_cut_event_entries set status = 'waiting', host_note = '', position = null, created_at = ?2, decided_at = null, decided_by = null where id = ?1")
      .bind(earlier.id, now).run();
    return json(earlier.id);
  }
  const id = crypto.randomUUID();
  await env.DB.prepare('insert into rough_cut_event_entries (id, event_id, film_id, member_id, status, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, e.id, f.id, v.id, 'waiting', now).run();
  return json(id);
}

/** Lineup places 1, 2, 3... with no gaps, after a film leaves it. */
const renumber = (env, eventId) => env.DB.prepare(`update rough_cut_event_entries set position = (select count(*) from rough_cut_event_entries x
  where x.event_id = rough_cut_event_entries.event_id and x.status = 'approved' and (x.position < rough_cut_event_entries.position
    or (x.position = rough_cut_event_entries.position and x.created_at <= rough_cut_event_entries.created_at)))
  where event_id = ?1 and status = 'approved'`).bind(eventId);

/** The member takes their own film out (waiting or in the lineup). */
async function withdrawEntry(env, actor, params) {
  const v = await viewerOf(env, actor);
  const n = isId(params.id) ? await env.DB.prepare('select * from rough_cut_event_entries where id = ?1 and member_id = ?2').bind(params.id, v.id).first() : null;
  if (!n) refuse("That entry isn't here.");
  if (n.status !== 'waiting' && n.status !== 'approved') refuse('This film is no longer in this event.');
  await env.DB.batch([
    env.DB.prepare("update rough_cut_event_entries set status = 'withdrawn', position = null where id = ?1").bind(n.id),
    renumber(env, n.event_id),
  ]);
  return json(true);
}

/** The Super Admin approves, declines or puts an entry back to waiting, with an optional note the member sees. */
async function decideEntry(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const n = isId(params.id) ? await env.DB.prepare('select * from rough_cut_event_entries where id = ?1').bind(params.id).first() : null;
  if (!n) refuse("That entry isn't here.");
  if (n.status === 'withdrawn') refuse('The filmmaker withdrew this film.');
  const decision = txt(d.decision);
  if (!['approved', 'declined', 'waiting'].includes(decision)) refuse('Choose approve, decline or back to waiting.');
  const note = btrim(txt(d.note) ?? '');
  if (chars(note) > 500) refuse('Keep the note under 500 characters.');
  if (decision === n.status) return json(true);
  const e = await env.DB.prepare('select * from rough_cut_events where id = ?1').bind(n.event_id).first();
  const now = nowIso();
  const out = [];
  if (decision === 'approved') {
    const f = await env.DB.prepare('select status from films where id = ?1').bind(n.film_id).first();
    if (f?.status !== 'listed') refuse('This film is no longer listed, so it can\'t join the lineup.');
    const approved = Number((await env.DB.prepare("select count(*) as n from rough_cut_event_entries where event_id = ?1 and status = 'approved'").bind(e.id).first()).n);
    if (approved >= e.slots) refuse(`The lineup is full (${e.slots} films). Raise the number of films or take one out first.`);
    out.push(env.DB.prepare(`update rough_cut_event_entries set status = 'approved', host_note = ?2, decided_at = ?3, decided_by = ?4,
      position = (select coalesce(max(position), 0) + 1 from rough_cut_event_entries where event_id = ?5 and status = 'approved') where id = ?1`)
      .bind(n.id, note, now, v.id, e.id));
  } else {
    out.push(env.DB.prepare('update rough_cut_event_entries set status = ?2, host_note = ?3, decided_at = ?4, decided_by = ?5, position = null where id = ?1')
      .bind(n.id, decision, decision === 'waiting' ? n.host_note : note, decision === 'waiting' ? null : now, decision === 'waiting' ? null : v.id));
    out.push(renumber(env, e.id));
  }
  const film = await env.DB.prepare('select title from films where id = ?1').bind(n.film_id).first();
  if (decision !== 'waiting') {
    const said = decision === 'approved' ? `"${film?.title ?? 'Your film'}" is in the lineup for ${e.title}.` : `"${film?.title ?? 'Your film'}" wasn't picked for ${e.title}.`;
    out.push(...notifyStatements(env, n.member_id, 'rough_cut_event', v.id, { detail: note ? `${said} ${note}` : said, link: LINK(e.id) }));
  }
  out.push(auditStatement(env, v.id, 'rough_cut_events', `${decision === 'approved' ? 'Approved' : decision === 'declined' ? 'Declined' : 'Moved back to waiting'} "${film?.title ?? 'a film'}" for "${e.title}"`,
    { kind: 'film', target: n.film_id, before: { status: n.status }, after: { status: decision } }));
  await env.DB.batch(out);
  return json(true);
}

/** The Super Admin sets the screening order: every approved entry, once each. */
async function orderLineup(env, actor, params, request) {
  const d = await readJson(request);
  const order = Array.isArray(d.order) ? d.order.map((x) => txt(x)) : null;
  if (!isId(params.id) || !(await env.DB.prepare('select 1 from rough_cut_events where id = ?1').bind(params.id).first())) refuse("That event isn't here.");
  const { results } = await env.DB.prepare("select id from rough_cut_event_entries where event_id = ?1 and status = 'approved'").bind(params.id).all();
  const have = new Set(results.map((r) => r.id));
  if (!order || order.length !== have.size || new Set(order).size !== order.length || order.some((id) => !have.has(id))) refuse('The lineup changed. Reload and try again.');
  await env.DB.batch(order.map((id, i) => env.DB.prepare('update rough_cut_event_entries set position = ?2 where id = ?1').bind(id, i + 1)));
  return json(true);
}

// Routes --------------------------------------------------------------------------------------------------------------------

export const roughCutEventRoutes = [
  { method: 'GET', path: '/rough-cut-events', module: 'rough_cut_events', allow: anyone, handler: ({ env, actor, url }) => listEvents(env, actor, url) },
  { method: 'POST', path: '/rough-cut-events', module: 'rough_cut_events', allow: superAdmin, handler: ({ env, actor, request }) => run(() => createEvent(env, actor, request)) },
  { method: 'GET', path: '/rough-cut-events/my-films', module: 'rough_cut_events', allow: member, handler: ({ env, actor }) => myEligibleFilms(env, actor) },
  { method: 'GET', path: '/rough-cut-events/:id', module: 'rough_cut_events', allow: anyone, handler: ({ env, actor, params }) => getEvent(env, actor, params) },
  { method: 'POST', path: '/rough-cut-events/:id/edit', module: 'rough_cut_events', allow: superAdmin, handler: ({ env, actor, params, request }) => run(() => editEvent(env, actor, params, request)) },
  { method: 'POST', path: '/rough-cut-events/:id/cover', module: 'rough_cut_events', allow: superAdmin, handler: ({ env, actor, params, request }) => run(() => setCover(env, actor, params, request)) },
  { method: 'POST', path: '/rough-cut-events/:id/entries', module: 'rough_cut_events', allow: member, handler: ({ env, actor, params, request }) => run(() => sendFilm(env, actor, params, request)) },
  { method: 'POST', path: '/rough-cut-events/:id/lineup', module: 'rough_cut_events', allow: superAdmin, handler: ({ env, actor, params, request }) => run(() => orderLineup(env, actor, params, request)) },
  { method: 'POST', path: '/rough-cut-event-entries/:id/withdraw', module: 'rough_cut_events', allow: member, handler: ({ env, actor, params }) => run(() => withdrawEntry(env, actor, params)) },
  { method: 'POST', path: '/rough-cut-event-entries/:id/decide', module: 'rough_cut_events', allow: superAdmin, handler: ({ env, actor, params, request }) => run(() => decideEntry(env, actor, params, request)) },
];
