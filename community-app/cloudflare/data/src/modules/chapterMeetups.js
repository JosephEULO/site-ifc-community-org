// Monthly meetup rhythm (switch chapter_meetup_rhythm, off to start; migration 0041; owner, Dec 13, 2026).
//
// One rule per chapter, kept by its Events Producer and the Super Admin: the nth weekday of the month (1st to 4th, or
// the last), a local time in the chapter's time zone, a title, and a partner venue or a location. The daily job turns
// each date in the next 30 days into an ORDINARY event in the chapter's Room (kind meetup), so RSVPs and "who's coming"
// are the existing event ones. Members who said they're going get one reminder about a day before.
//
// Idempotent: chapter_meetup_occurrences has one row per chapter and date (its primary key), written in the same batch
// as the event, so a date can never get two events, however often or concurrently the job runs. Off: no new dates and
// no reminders; events already made stay as they are. A chapter with no Room is skipped.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { gateOpen } from '../modules.js';
import { canSee, chaptersOn, loadChapter } from './chapters.js';
import { isProducer } from './chapterLocal.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message, e.status ?? 400); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const forbid = (message) => { const e = new Problems([message]); e.status = 403; throw e; };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const chars = (s) => [...String(s ?? '')].length;
const text = (s) => (typeof s === 'string' ? s.trim() : '');
const DAY = 86400e3;
export const AHEAD_DAYS = 30;
const REMIND_WITHIN_MS = 36 * 3600e3;

export async function meetupRhythmOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_meetup_rhythm'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_meetup_rhythm'));
}
const off = () => json({ error: 'module_off', errors: ['The monthly meetup is switched off right now.'] }, 404);

// Dates and time zones ----------------------------------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
/** "YYYY-MM-DD" of an instant in a time zone. */
export function localDate(at, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** How far a time zone is ahead of UTC at an instant, in ms. */
function zoneOffset(ms, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
/** The UTC instant of a local date and "HH:MM" in a time zone (DST-safe: checked twice). */
export function zonedInstant(date, time, timeZone) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let utc = guess - zoneOffset(guess, timeZone);
  utc = guess - zoneOffset(utc, timeZone);
  return new Date(utc);
}
/** The date of the nth weekday (week 1–4, or -1 for the last) in a month, "YYYY-MM-DD". */
export function nthWeekday(year, month, week, weekday) {
  if (week === -1) {
    const last = new Date(Date.UTC(year, month, 0));
    const back = (last.getUTCDay() - weekday + 7) % 7;
    return `${year}-${pad(month)}-${pad(last.getUTCDate() - back)}`;
  }
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return `${year}-${pad(month)}-${pad(1 + ((weekday - first + 7) % 7) + (week - 1) * 7)}`;
}
/** The rule's dates from `from` (a local date) through `days` later, in order. */
export function datesBetween(rule, from, days = AHEAD_DAYS) {
  const [y, m] = from.split('-').map(Number);
  const end = new Date(Date.parse(`${from}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  const out = [];
  for (let i = 0; i < 3; i++) {
    const mm = ((m - 1 + i) % 12) + 1;
    const yy = y + Math.floor((m - 1 + i) / 12);
    const d = nthWeekday(yy, mm, rule.week, rule.weekday);
    if (d >= from && d <= end) out.push(d);
  }
  return out;
}

// The rule ---------------------------------------------------------------------------------------------------------------

const mayKeep = async (env, v, chapterId) => v.superAdmin || (v.signedIn && !v.gone && (await isProducer(env, chapterId, v.id, ['events'])));

/** GET /chapters/:id/meetup: the rule (or null), the next dates that exist as events with their "going" counts, can_edit. */
async function getMeetup({ env, actor, params }) {
  if (!(await meetupRhythmOn(env))) return off();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    const coords = (await env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1').bind(c.id).all()).results.map((r) => r.profile_id);
    if (!canSee(v, c, await chaptersOn(env), coords)) refuse('That chapter isn’t here.');
    const rule = await env.DB.prepare('select * from chapter_meetup_rules where chapter_id = ?1').bind(c.id).first();
    const { results } = await env.DB.prepare(`select o.occurs_on, e.id, e.starts_at, e.location,
        (select count(*) from event_rsvps r where r.event_id = e.id and r.status = 'going') as going
      from chapter_meetup_occurrences o join events e on e.id = o.event_id
      where o.chapter_id = ?1 and e.trashed_at is null and e.status <> 'cancelled' and e.starts_at > ?2 order by e.starts_at limit 3`).bind(c.id, nowIso()).all();
    return json({
      rule: rule && { week: rule.week, weekday: rule.weekday, time: rule.time, title: rule.title, venue_id: rule.venue_id, location: rule.location, active: rule.active === 1 },
      upcoming: results.map((r) => ({ occurs_on: r.occurs_on, event_id: r.id, starts_at: r.starts_at, location: r.location, going: r.going })),
      can_edit: await mayKeep(env, v, c.id),
      has_room: Boolean(c.space_id),
    });
  });
}

/** POST /chapters/:id/meetup { week, weekday, time, title, venueId | location, active }: sets the rule. */
async function setMeetup({ env, actor, params, request }) {
  if (!(await meetupRhythmOn(env))) return off();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!(await mayKeep(env, v, c.id))) forbid('Only the chapter’s Events Producer and the Super Admin can do that.');
    const d = await readJson(request);
    const problems = [];
    const week = Number(d.week), weekday = Number(d.weekday);
    if (![1, 2, 3, 4, -1].includes(week)) problems.push('Pick which week of the month.');
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) problems.push('Pick a day of the week.');
    const time = text(d.time);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) problems.push('Pick a start time.');
    const title = text(d.title);
    if (chars(title) < 2 || chars(title) > 120) problems.push('Give the meetup a title of 2 to 120 characters.');
    let venueId = d.venueId ? text(d.venueId) : null;
    let location = text(d.location);
    if (venueId) {
      const venue = isId(venueId) ? await env.DB.prepare('select name, address from chapter_venues where id = ?1 and chapter_id = ?2').bind(venueId, c.id).first() : null;
      if (!venue) problems.push('Pick one of the chapter’s venues.');
      else location = [venue.name, venue.address].filter(Boolean).join(', ');
    }
    if (chars(location) < 2 || chars(location) > 200) problems.push('Say where it happens (a venue, or an address of up to 200 characters).');
    if (problems.length) throw new Problems(problems);
    const active = d.active === undefined ? 1 : d.active ? 1 : 0;
    await env.DB.batch([
      env.DB.prepare(`insert into chapter_meetup_rules (chapter_id, week, weekday, time, title, venue_id, location, active, updated_by, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        on conflict (chapter_id) do update set week = excluded.week, weekday = excluded.weekday, time = excluded.time, title = excluded.title,
          venue_id = excluded.venue_id, location = excluded.location, active = excluded.active, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
        .bind(c.id, week, weekday, time, title, venueId, location, active, v.id, nowIso()),
      auditStatement(env, v.id, 'site', `Set the ${c.name} chapter’s monthly meetup`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

/** POST /chapters/:id/meetup/remove: no more dates. Events already made stay. */
async function removeMeetup({ env, actor, params }) {
  if (!(await meetupRhythmOn(env))) return off();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!(await mayKeep(env, v, c.id))) forbid('Only the chapter’s Events Producer and the Super Admin can do that.');
    await env.DB.batch([
      env.DB.prepare('delete from chapter_meetup_rules where chapter_id = ?1').bind(c.id),
      auditStatement(env, v.id, 'site', `Removed the ${c.name} chapter’s monthly meetup`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

// The daily job ----------------------------------------------------------------------------------------------------------

/** Makes the next dates' events for every active rule. Returns how many events it made. */
export async function makeMeetups(env, at = new Date()) {
  if (!(await meetupRhythmOn(env))) return 0;
  const { results: rules } = await env.DB.prepare(`select r.*, c.name as chapter_name, c.space_id, c.time_zone from chapter_meetup_rules r
    join chapters c on c.id = r.chapter_id where r.active = 1 and c.archived_at is null and c.space_id is not null`).all();
  let made = 0;
  for (const r of rules) {
    for (const day of datesBetween(r, localDate(at, r.time_zone))) {
      const starts = zonedInstant(day, r.time, r.time_zone);
      if (starts <= at) continue;
      const known = await env.DB.prepare('select 1 from chapter_meetup_occurrences where chapter_id = ?1 and occurs_on = ?2').bind(r.chapter_id, day).first();
      if (known) continue;
      const id = crypto.randomUUID();
      const now = at.toISOString();
      try {
        // One batch: the event and its date's row. A second run (or a concurrent one) fails on the date's primary key and
        // the whole batch, event included, is rolled back.
        await env.DB.batch([
          env.DB.prepare(`insert into events (id, title, kind, starts_at, location, online, space_id, summary, description, status, approval, created_by, created_at, updated_at)
            values (?1, ?2, 'meetup', ?3, ?4, 0, ?5, ?6, '', 'scheduled', 'approved', ?7, ?8, ?8)`)
            .bind(id, r.title, starts.toISOString(), r.location, r.space_id, `The ${r.chapter_name} chapter’s monthly meetup.`, r.updated_by, now),
          env.DB.prepare('insert into chapter_meetup_occurrences (chapter_id, occurs_on, event_id, created_at) values (?1, ?2, ?3, ?4)').bind(r.chapter_id, day, id, now),
        ]);
        made++;
      } catch (e) {
        if (!/UNIQUE|PRIMARY KEY|constraint/i.test(String(e?.message))) throw e;
      }
    }
  }
  return made;
}

/** One reminder, about a day before, to members going to a meetup made by the rhythm. Returns how many were sent. */
export async function remindMeetups(env, at = new Date()) {
  if (!(await meetupRhythmOn(env))) return 0;
  const { results } = await env.DB.prepare(`select o.chapter_id, o.occurs_on, e.id, e.title from chapter_meetup_occurrences o join events e on e.id = o.event_id
    where o.reminded_at is null and e.trashed_at is null and e.status = 'scheduled' and e.starts_at > ?1 and e.starts_at <= ?2`)
    .bind(at.toISOString(), new Date(at.getTime() + REMIND_WITHIN_MS).toISOString()).all();
  let sent = 0;
  for (const o of results) {
    const now = at.toISOString();
    // Claimed first: only the run that marks it sends, so a second (or concurrent) run can't remind twice.
    const claim = await env.DB.prepare('update chapter_meetup_occurrences set reminded_at = ?3 where chapter_id = ?1 and occurs_on = ?2 and reminded_at is null')
      .bind(o.chapter_id, o.occurs_on, now).run();
    if (claim.meta.changes !== 1) continue;
    const { results: going } = await env.DB.prepare("select profile_id from event_rsvps where event_id = ?1 and status = 'going'").bind(o.id).all();
    if (going.length) {
      await env.DB.batch(going.map((g) => env.DB.prepare("insert into notifications (profile_id, kind, detail, link, created_at) values (?1, 'chapter_meetup', ?2, ?3, ?4)")
        .bind(g.profile_id, o.title, `/events/${o.id}`, now)));
    }
    sent += going.length;
  }
  return sent;
}

/** The daily job (senders.js 'chapter-meetups'). */
export async function runChapterMeetups(env, at = new Date()) {
  if (!(await meetupRhythmOn(env))) return { status: 200, body: { skipped: 'The monthly meetup is switched off.' } };
  return { status: 200, body: { made: await makeMeetups(env, at), reminded: await remindMeetups(env, at) } };
}

export const chapterMeetupRoutes = [
  { method: 'GET', path: '/chapters/:id/meetup', module: 'chapters', allow: anyone, handler: getMeetup },
  { method: 'POST', path: '/chapters/:id/meetup', module: 'chapters', allow: member, handler: setMeetup },
  { method: 'POST', path: '/chapters/:id/meetup/remove', module: 'chapters', allow: member, handler: removeMeetup },
];
