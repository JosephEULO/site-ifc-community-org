// Challenges: piece 7 of moving the app to Cloudflare. Film challenges (weekly, monthly, festival) and Script to Screen,
// their entries, awards, results and the members' vote (20261117100000_challenges.sql, 20261117125000_challenge_votes.sql),
// and a challenge's kickoff and screening in Events (private.sync_challenge_events as 20261117110000_events_directory.sql
// left it). Each route stands in for the Supabase function named next to it, with the same refusal words and the same
// row shapes that supabaseChallenges.ts maps.
//
// What the triggers did, and where it is here:
//   * keep_demo_flag on challenges: members can't write challenges directly (no insert or update rule), and the functions
//     ran as the owner, where it steps aside. Nothing to port; is_demo only comes in with the data move.
//   * The Challenges switch (private.challenges_on: off unless its row says on) and private.challenges_staff gate every
//     read and write below, as they gated the row rules and functions.
//   * Audit lines: write_audit_about('site', ..., 'challenge' | 'challenge_entry', id) from each team function.
//   * Notifications: the challenge functions send none. Their event rows do, through after_event_change on events:
//     moving a published challenge's kickoff or screening (or its place) tells the people going or on the waitlist
//     (event_update), as on Supabase.
//   * The triggers on events that sync_challenge_events set off as the owner: set_lang (each event's language), the
//     translations cleared when its text changes or it goes (clear_translations), after_event_change (above), and the
//     cascade of RSVPs and picks when it goes (foreign keys here). audit_content, note_audit_change, guard_content,
//     guard_event_approval and keep_demo_flag stepped aside for the owner, so they write nothing here either.
//     module_insert_guard('events') let the team through always (module_open is module_on or can_moderate), so it is
//     not repeated.
// The events read rules (events.js contextOf and canSee) find challenge events by challenges.kickoff_event_id and
// screening_event_id, which these routes keep in step, so "challenge events follow the Challenges module" holds there.
// Not here: script PDFs. They lived in Supabase Storage (the private challenge-scripts bucket); the data service keeps only
// the path and name a member entered with, and opening or uploading a script waits for a private file store.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { detectLang } from '../rules/content.js';
import { viewerOf, byIds } from '../posts.js';
import { pushForNotificationStatements } from '../push.js';
import { crewEntryRefusal, crewNames } from './crews.js';
import { entryChapterStatement } from './chapterChallenges.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->>: the value as text, or null. */
const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** (x)::boolean, as Postgres reads text (t, true, y, yes, on, 1 and their opposites); null stays null. */
function boolArg(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v;
  const s = String(txt(v)).trim().toLowerCase();
  if (['t', 'true', 'y', 'yes', 'on', '1'].includes(s)) return true;
  if (['f', 'false', 'n', 'no', 'off', '0'].includes(s)) return false;
  refuse(`invalid input syntax for type boolean: "${txt(v)}"`);
}
/** An int argument to a Supabase function: a whole number, null, or the cast error. */
function intArg(v) {
  if (v === undefined || v === null) return null;
  if (Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  refuse(`invalid input syntax for type integer: "${txt(v)}"`);
}
const ms = (s) => (s ? Date.parse(s) : NaN);

/** Timestamps as Postgres read them for timestamptz (a time with no zone is UTC there), stored as ISO text. */
function parseTs(s) {
  if (typeof s !== 'string' || !s.trim()) return null;
  let t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) t += 'T00:00:00Z';
  else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) t = t.replace(' ', 'T') + 'Z';
  const n = Date.parse(t);
  return Number.isNaN(n) ? null : new Date(n).toISOString();
}

const KINDS = ['weekly', 'monthly', 'festival', 'script_to_screen'];
const SCRIPT = 'script_to_screen';
const FILM_URL = /^https:\/\/\S+$/;
const NOT_HERE = 'That challenge isn\'t here.';
const NO_ENTRY = 'That entry isn\'t here.';
const VOTING_SHUT = 'Voting isn\'t open for this challenge.';
const check = (table, name) => `new row for relation "${table}" violates check constraint "${table}_${name}_check"`;

// The rules behind the functions ---------------------------------------------------------------------------------------

/** Who is reading and what the challenge rules need: private.challenges_on, private.challenges_staff, private.demo_on,
 *  and whether they are an active, human member (private.is_active_member, private.is_ai_account). */
async function contextOf(env, actor) {
  const [v, row] = await Promise.all([viewerOf(env, actor), env.DB.prepare("select enabled from community_modules where id = 'challenges'").first()]);
  const on = (row?.enabled ?? 0) === 1;
  return { v, on, staff: v.superAdmin || (on && v.staff), active: v.signedIn && !v.gone, human: v.signedIn && !v.gone && !v.isAi };
}

/** "published challenges follow the module" and "demo rows only while demo content is on". */
const canSee = (ctx, c) => Boolean(c) && (ctx.v.superAdmin || (ctx.on && (c.published === 1 || ctx.staff))) && (c.is_demo !== 1 || ctx.v.demo);

/** private.challenge_voting_open */
const votingOpen = (ctx, c) => Boolean(c) && c.published === 1 && c.kind !== SCRIPT && Date.now() > ms(c.deadline_at) && c.results_published !== 1
  && ctx.on && (c.is_demo !== 1 || ctx.v.demo);

const loadChallenge = (env, id) => (isId(id) ? env.DB.prepare('select * from challenges where id = ?1').bind(id).first() : null);
const loadEntry = (env, id) => (isId(id) ? env.DB.prepare('select * from challenge_entries where id = ?1').bind(id).first() : null);

/** private.notify_event with private.wants_notice: never to the actor, never to a deleted account, only when wanted. */
function noticeInsert(env, recipient, actorId, eventId, detail) {
  return env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, event_id, detail, created_at)
    select ?1, 'event_update', ?2, ?3, ?4, ?5 where ?1 is not null and ?1 is not ?2
      and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null)
      and coalesce((select s.notify_events from account_settings s where s.profile_id = ?1), 1) = 1`)
    .bind(recipient, actorId ?? null, eventId, detail, nowIso());
}
/** The notice and its push (push.js), right after it in the batch. */
const noticeStatement = (env, ...args) => [noticeInsert(env, ...args), ...pushForNotificationStatements(env)];

/** Deleting events, with clear_translations_on_delete (their RSVPs, picks and the rest go by the foreign keys). */
const dropEvents = (env, ids) => ids.filter(Boolean).flatMap((id) => [
  env.DB.prepare("delete from content_translations where kind = 'event' and item_id = ?1").bind(id),
  env.DB.prepare('delete from events where id = ?1').bind(id),
]);

/**
 * Whether a challenge's kickoff or screening place is online, so its event is marked online like any other: "Online",
 * "Online (Zoom)", "Zoom", "Google Meet", "Livestream", or a link.
 */
export function looksOnline(location) {
  const s = btrim(location ?? '');
  return /^https?:\/\//i.test(s) || /\b(online|virtual|zoom|google meet|ms teams|microsoft teams|livestream|live stream|streamyard|discord)\b/i.test(s);
}

/**
 * The titles of a challenge's events: "<Challenge>: Kickoff", "<Challenge>: Screening", and "<Challenge>: Winner
 * announced" for a script challenge's last date. The name is trimmed to 70 characters.
 */
export function challengeEventTitles(title, kind) {
  const t = left(btrim(title ?? ''), 70);
  return { kickoff: `${t}: Kickoff`, screening: `${t}: ${kind === SCRIPT ? 'Winner announced' : 'Screening'}` };
}

/**
 * private.sync_challenge_events for a challenge as it will stand (`c`, a challenges row with its event ids): the
 * statements that keep its kickoff and screening in Events, ending with the update of the challenge's event ids.
 */
async function syncStatements(env, actorId, c) {
  if (c.published !== 1) {
    return [env.DB.prepare('update challenges set kickoff_event_id = null, screening_event_id = null where id = ?1').bind(c.id),
      ...dropEvents(env, [c.kickoff_event_id, c.screening_event_id])];
  }
  const script = c.kind === SCRIPT;
  const t = left(btrim(c.title), 70);
  const ids = [c.kickoff_event_id, c.screening_event_id].filter(Boolean);
  const [existing, space, rsvps] = await Promise.all([
    byIds(env, 'select * from events where id in ({ids})', ids),
    env.DB.prepare("select id from spaces where slug = 'film-challenges' and is_demo = 0 limit 1").first(), // private.challenges_space
    byIds(env, "select event_id, profile_id from event_rsvps where status in ('going', 'waitlist') and event_id in ({ids})", ids),
  ]);
  const found = new Map(existing.map((e) => [e.id, e]));
  const out = [];
  const now = nowIso();
  const keep = (old, next) => {
    // set_lang on update of summary; after_event_change on update of starts_at and location; clear_translations_on_edit.
    const lang = detectLang([next.summary, old.description].filter((x) => x != null).join('\n'));
    out.push(env.DB.prepare('update events set title = ?2, starts_at = ?3, location = ?4, online = ?8, summary = ?5, lang = ?6, updated_at = ?7 where id = ?1')
      .bind(old.id, next.title, next.starts_at, next.location, next.summary, lang, now, looksOnline(next.location) ? 1 : 0));
    const what = old.starts_at !== next.starts_at ? 'moved' : old.location !== next.location ? 'place' : null;
    if (what && !old.trashed_at) {
      for (const r of rsvps.filter((x) => x.event_id === old.id)) out.push(...noticeStatement(env, r.profile_id, actorId, old.id, what));
    }
    if (lang !== old.lang || next.summary !== old.summary) out.push(env.DB.prepare("delete from content_translations where kind = 'event' and item_id = ?1").bind(old.id));
    return old.id;
  };
  const add = (next) => {
    const id = crypto.randomUUID();
    out.push(env.DB.prepare(`insert into events (id, title, kind, starts_at, location, online, space_id, summary, created_by, is_demo, lang, created_at, updated_at)
      values (?1, ?2, 'challenge', ?3, ?4, ?11, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`)
      .bind(id, next.title, next.starts_at, next.location, space?.id ?? null, next.summary, actorId ?? c.created_by ?? null, c.is_demo === 1 ? 1 : 0,
        detectLang(`${next.summary}\n`), now, looksOnline(next.location) ? 1 : 0));
    return id;
  };
  const titles = challengeEventTitles(c.title, c.kind);
  const kickoff = {
    title: titles.kickoff, starts_at: c.kickoff_at, location: btrim(c.kickoff_location),
    summary: left(`Kickoff for the ${t}${script ? ' script challenge.' : ' film challenge.'} The brief and the rules are on the Challenges page.`, 200),
  };
  const k = found.has(c.kickoff_event_id) ? keep(found.get(c.kickoff_event_id), kickoff) : add(kickoff);
  let s = c.screening_event_id;
  if (c.screening_at == null) {
    if (s) out.push(...dropEvents(env, [s]));
    s = null;
  } else {
    const screening = {
      title: titles.screening, starts_at: c.screening_at, location: btrim(c.screening_location),
      summary: left(script ? `The winning script of ${t} is announced.` : `The entries and winners of ${t} on the big screen.`, 200),
    };
    s = s && found.has(s) ? keep(found.get(s), screening) : add(screening);
  }
  out.push(env.DB.prepare('update challenges set kickoff_event_id = ?2, screening_event_id = ?3 where id = ?1').bind(c.id, k, s));
  return out;
}

// Reading ---------------------------------------------------------------------------------------------------------------

const BOOLS = ['published', 'results_published', 'is_demo'];
const challengeRow = (c, entryCount, mine) => ({
  id: c.id, slug: c.slug, title: c.title, kind: c.kind, summary: c.summary, brief: c.brief, rules: c.rules, prize: c.prize, kickoff_at: c.kickoff_at,
  production_starts_at: c.production_starts_at, production_ends_at: c.production_ends_at, deadline_at: c.deadline_at, screening_at: c.screening_at,
  kickoff_location: c.kickoff_location, screening_location: c.screening_location, kickoff_event_id: c.kickoff_event_id, screening_event_id: c.screening_event_id,
  space_id: c.space_id ?? null,
  // Chapter vs chapter (migration 0041): the Super Admin's flag; the leaderboard shows while chapter_challenges_vs is on.
  inter_chapter: c.inter_chapter === 1,
  ...Object.fromEntries(BOOLS.map((k) => [k, c[k] === 1])), entry_count: entryCount, my_entry: mine,
});

/** public.challenges_list(): every challenge this reader may see, newest deadline first, with its entry count
 *  (private.challenge_entry_count: entries not hidden) and whether they've entered (private.has_challenge_entry). */
async function listChallenges({ env, actor }) {
  const ctx = await contextOf(env, actor);
  const all = (await env.DB.prepare('select * from challenges').all()).results.filter((c) => canSee(ctx, c));
  all.sort((a, b) => ms(b.deadline_at) - ms(a.deadline_at) || (a.id < b.id ? -1 : 1));
  const ids = all.map((c) => c.id);
  const [counts, mine] = await Promise.all([
    byIds(env, 'select challenge_id, count(*) as n from challenge_entries where hidden = 0 and challenge_id in ({ids}) group by challenge_id', ids),
    ctx.v.signedIn ? byIds(env, 'select challenge_id from challenge_entries where entrant_id = ?1 and challenge_id in ({ids})', ids, [ctx.v.id]) : [],
  ]);
  const count = new Map(counts.map((r) => [r.challenge_id, r.n]));
  const entered = new Set(mine.map((r) => r.challenge_id));
  return json(all.map((c) => challengeRow(c, count.get(c.id) ?? 0, entered.has(c.id))));
}

/**
 * public.challenge_entries_for(challenge): their own entry always; everyone's to signed-in members after the deadline;
 * the winners to everyone once results are published; all of them to the team. Awards and places show once results
 * are published (to the team always); scripts and hiding reasons only to their writer and the team; vote counts to the
 * team, and to everyone once results are published, with the Members' choice (entries tied at the top share it).
 */
async function listEntries({ env, actor, params }) {
  const ctx = await contextOf(env, actor);
  const { v, staff } = ctx;
  const c = await loadChallenge(env, params.id);
  if (!canSee(ctx, c)) return json([]);
  const [entries, votes, mine] = await Promise.all([
    env.DB.prepare(`select e.*, p.id as p_id, p.handle as p_handle, p.display_name as p_name, p.avatar as p_avatar, p.is_ai as p_ai, p.ai_tag as p_ai_tag, p.is_demo as p_demo
      from challenge_entries e left join profiles p on p.id = e.entrant_id where e.challenge_id = ?1`).bind(c.id).all(),
    env.DB.prepare(`select v.entry_id, count(*) as n from challenge_votes v join challenge_entries x on x.id = v.entry_id and x.hidden = 0
      where v.challenge_id = ?1 group by v.entry_id`).bind(c.id).all(),
    v.signedIn ? env.DB.prepare('select entry_id from challenge_votes where challenge_id = ?1 and voter_id = ?2').bind(c.id, v.id).first() : null,
  ]);
  const n = new Map(votes.results.map((r) => [r.entry_id, r.n]));
  const crews = await crewNames(env, entries.results.map((e) => e.crew_id));
  const top = votes.results.length ? Math.max(...votes.results.map((r) => r.n)) : null;
  const results = c.results_published === 1;
  const sees = results || staff;
  const past = Date.now() > ms(c.deadline_at);
  const own = (e) => v.signedIn && e.entrant_id === v.id;
  const shown = entries.results.filter((e) => own(e) || staff || (ctx.active && past && e.hidden !== 1) || (results && e.award !== '' && e.hidden !== 1));
  // Sorted by place only once results are published (or for the team), so the order can't give the winners away.
  const place = (e) => (sees && e.placement != null ? e.placement : Infinity);
  shown.sort((a, b) => place(a) - place(b) || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  return json(shown.map((e) => {
    const k = n.get(e.id) ?? 0;
    return {
      id: e.id, title: e.title, logline: e.logline, credits: e.credits, film_url: e.film_url, script_name: e.script_name,
      script_path: own(e) || staff ? e.script_path : '', award: sees ? e.award : '', placement: sees ? e.placement : null,
      hidden: e.hidden === 1, hidden_reason: own(e) || staff ? e.hidden_reason : '', created_at: e.created_at, updated_at: e.updated_at,
      // e.entrant_id = auth.uid(): null for visitors, as Supabase answered.
      mine: v.signedIn ? e.entrant_id === v.id : null,
      entrant_id: e.p_id, entrant_handle: e.p_handle, entrant_name: e.p_name, entrant_avatar: parse(e.p_avatar),
      // For the "AI" label beside the name (GUIDES-002).
      ...(e.p_ai === 1 ? { entrant_is_ai: true, entrant_ai_tag: e.p_ai_tag === 1, entrant_is_demo: e.p_demo === 1 } : {}),
      vote_count: sees ? k : null, my_vote: mine?.entry_id === e.id,
      members_choice: results && c.kind !== SCRIPT && e.hidden !== 1 && k > 0 && k === top,
      // The crew it was entered for (Independent Crews), or null.
      crew: e.crew_id ? crews.get(e.crew_id) ?? null : null,
    };
  }));
}

// The team: challenges, winners, hiding and results -----------------------------------------------------------------------

/** A timestamptz cast of a ->> value: null stays null, anything Postgres couldn't read is "Check the dates and times." */
function castTs(v) {
  const s = txt(v);
  if (s === null) return null;
  const t = parseTs(s);
  if (!t) refuse('Check the dates and times.');
  return t;
}

/** The new slug: the title in lower-case words joined by hyphens, numbered when taken. */
async function freeSlug(env, title) {
  const base = left(title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 80) || 'challenge';
  const taken = new Set((await env.DB.prepare("select slug from challenges where slug = ?1 or slug like ?1 || '-%'").bind(base).all()).results.map((r) => r.slug));
  let candidate = base;
  for (let i = 2; taken.has(candidate); i += 1) candidate = `${base}-${i}`;
  return candidate;
}

/** public.save_challenge(challenge, d): creates (no id) or edits a challenge, then keeps its kickoff and screening in Events. */
async function saveChallenge(env, actor, request, id) {
  const d = await readJson(request, 64 * 1024);
  const ctx = await contextOf(env, actor);
  if (!ctx.staff) refuse('Only the team can create or change challenges.');
  const ko = castTs(d.kickoffAt);
  const ps = castTs(d.productionStartsAt) ?? ko;
  const pe = castTs(d.productionEndsAt);
  const dl = castTs(d.deadlineAt) ?? pe;
  const sc = txt(d.screeningAt) === '' ? null : castTs(d.screeningAt);
  const t = btrim(txt(d.title) ?? '');
  const k = txt(d.kind) ?? '';
  const su = btrim(txt(d.summary) ?? '');
  const problems = [];
  if (chars(t) < 3 || chars(t) > 90) problems.push('Give the challenge a title of 3 to 90 characters.');
  if (!KINDS.includes(k)) problems.push('Choose weekly, monthly, festival or Script to Screen.');
  if (chars(su) < 10 || chars(su) > 300) problems.push('Write a short summary of 10 to 300 characters.');
  if (ko == null || pe == null || dl == null) problems.push('Set the kickoff, the end of the production period and the deadline.');
  else if (!(ms(ko) <= ms(ps) && ms(ps) < ms(pe) && ms(pe) <= ms(dl))) problems.push('The kickoff comes first, then the production period, then the deadline.');
  else if (sc != null && ms(sc) < ms(dl)) problems.push('The screening comes after the deadline.');
  if (problems.length) refuse(problems.join(' '));
  const place = (x) => { const s = btrim(txt(x) ?? ''); return s === '' ? 'Online' : s; };
  const fields = {
    title: t, kind: k, summary: su, brief: btrim(txt(d.brief) ?? ''), rules: btrim(txt(d.rules) ?? ''), prize: btrim(txt(d.prize) ?? ''),
    kickoff_at: ko, production_starts_at: ps, production_ends_at: pe, deadline_at: dl, screening_at: sc,
    kickoff_location: place(d.kickoffLocation), screening_location: place(d.screeningLocation), published: (boolArg(d.published) ?? true) ? 1 : 0,
  };
  // The table's checks (the ones save_challenge doesn't make itself).
  // Room features (Nov 29): a challenge can belong to one Room. Left out of the request: kept as it is.
  if ('spaceId' in d) {
    const room = d.spaceId == null || d.spaceId === '' ? null : String(d.spaceId);
    if (room !== null && !(await env.DB.prepare('select 1 from spaces where id = ?1 and trashed_at is null').bind(room).first())) refuse('Choose a Room that still exists.');
    fields.space_id = room;
  }
  if (chars(fields.brief) > 6000) refuse(check('challenges', 'brief'));
  if (chars(fields.kickoff_location) < 2 || chars(fields.kickoff_location) > 100) refuse(check('challenges', 'kickoff_location'));
  if (chars(fields.prize) > 500) refuse(check('challenges', 'prize'));
  if (chars(fields.rules) > 4000) refuse(check('challenges', 'rules'));
  if (chars(fields.screening_location) < 2 || chars(fields.screening_location) > 100) refuse(check('challenges', 'screening_location'));
  const now = nowIso();
  const cols = Object.keys(fields);
  let c;
  const out = [];
  if (id === null) {
    c = { id: crypto.randomUUID(), slug: await freeSlug(env, t), ...fields, results_published: 0, is_demo: 0, created_by: ctx.v.id, kickoff_event_id: null, screening_event_id: null };
    out.push(env.DB.prepare(`insert into challenges (id, slug, created_by, created_at, updated_at, ${cols.join(', ')})
      values (?1, ?2, ?3, ?4, ?4, ${cols.map((_, i) => `?${i + 5}`).join(', ')})`).bind(c.id, c.slug, c.created_by, now, ...cols.map((x) => fields[x])));
    out.push(auditStatement(env, ctx.v.id, 'site', `Created the challenge ${t}`, { kind: 'challenge', target: c.id }));
  } else {
    // An id that isn't a challenge is found only here, after the checks, as the update found no row.
    const old = await loadChallenge(env, id);
    if (!old) refuse(NOT_HERE);
    c = { ...old, ...fields };
    out.push(env.DB.prepare(`update challenges set ${cols.map((x, i) => `${x} = ?${i + 2}`).join(', ')}, updated_at = ?${cols.length + 2} where id = ?1`)
      .bind(old.id, ...cols.map((x) => fields[x]), now));
    out.push(auditStatement(env, ctx.v.id, 'site', `Edited the challenge ${t}`, { kind: 'challenge', target: old.id }));
  }
  out.push(...(await syncStatements(env, ctx.v.id, c)));
  await env.DB.batch(out);
  return json(c.id);
}

/** public.delete_challenge: the challenge with its entries, votes and its two events. */
async function deleteChallenge({ env, actor, params }) {
  return run(async () => {
    const ctx = await contextOf(env, actor);
    if (!ctx.staff) refuse('Only the team can remove challenges.');
    const c = await loadChallenge(env, params.id);
    if (!c) refuse(NOT_HERE);
    await env.DB.batch([
      ...dropEvents(env, [c.kickoff_event_id, c.screening_event_id]),
      env.DB.prepare('delete from challenge_votes where challenge_id = ?1').bind(c.id),
      env.DB.prepare('delete from challenge_entries where challenge_id = ?1').bind(c.id),
      env.DB.prepare('delete from challenges where id = ?1').bind(c.id),
      auditStatement(env, ctx.v.id, 'site', `Removed the challenge ${c.title}`, { kind: 'challenge', target: c.id }),
    ]);
    return json(true);
  });
}

/** public.set_challenge_entry_award(entry, award, placement): after the deadline; a cleared award clears the place. */
async function setAward({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    if (!ctx.staff) refuse('Only the team can pick winners.');
    const e = await loadEntry(env, params.id);
    if (!e) refuse(NO_ENTRY);
    const c = await loadChallenge(env, e.challenge_id);
    if (Date.now() <= ms(c.deadline_at)) refuse('Pick winners after the deadline.');
    const award = btrim(txt(d.award) ?? '');
    if (chars(award) > 60) refuse('Keep the award to 60 characters.');
    const placement = intArg(d.placement);
    if (placement !== null && (placement < 1 || placement > 10)) refuse('Places run from 1 to 10.');
    await env.DB.batch([
      env.DB.prepare('update challenge_entries set award = ?2, placement = ?3, updated_at = ?4 where id = ?1').bind(e.id, award, award === '' ? null : placement, nowIso()),
      auditStatement(env, ctx.v.id, 'site', `${award === '' ? 'Cleared an award in ' : 'Gave an award in '}${c.title}`,
        { kind: 'challenge_entry', target: e.id, detail: award === '' ? null : award }),
    ]);
    return json(true);
  });
}

/** public.set_challenge_entry_hidden(entry, hidden, reason): hidden from the gallery (the entrant sees why), or shown again. */
async function setHidden({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    if (!ctx.staff) refuse('Only the team can hide entries.');
    const hidden = boolArg(d.hidden) ?? false;
    const reason = left(btrim(txt(d.reason) ?? ''), 300);
    const e = await loadEntry(env, params.id);
    if (!e) refuse(NO_ENTRY);
    await env.DB.batch([
      env.DB.prepare('update challenge_entries set hidden = ?2, hidden_reason = ?3 where id = ?1').bind(e.id, hidden ? 1 : 0, hidden ? reason : ''),
      auditStatement(env, ctx.v.id, 'site', hidden ? 'Hid a challenge entry' : 'Showed a challenge entry again',
        { kind: 'challenge_entry', target: e.id, detail: reason === '' ? null : reason }),
    ]);
    return json(true);
  });
}

/** public.publish_challenge_results(challenge, published): after the deadline; taking them down reopens the vote. */
async function publishResults({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    if (!ctx.staff) refuse('Only the team can publish results.');
    const c = await loadChallenge(env, params.id);
    if (!c) refuse(NOT_HERE);
    const published = boolArg(d.published) ?? false;
    if (published && Date.now() <= ms(c.deadline_at)) refuse('Publish the results after the deadline.');
    await env.DB.batch([
      env.DB.prepare('update challenges set results_published = ?2, updated_at = ?3 where id = ?1').bind(c.id, published ? 1 : 0, nowIso()),
      auditStatement(env, ctx.v.id, 'site', `${published ? 'Published the results of ' : 'Took down the results of '}${c.title}`, { kind: 'challenge', target: c.id }),
    ]);
    return json(true);
  });
}

// Members: entries and the vote -------------------------------------------------------------------------------------------

/** public.submit_challenge_entry(challenge, d): enters, or changes their entry, between the kickoff and the deadline. */
async function submitEntry({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    if (!ctx.human) refuse('Sign in to enter.');
    const c = await loadChallenge(env, params.id);
    if (!c || c.published !== 1 || !ctx.on || (c.is_demo === 1 && !v.demo)) refuse(NOT_HERE);
    if (Date.now() < ms(c.kickoff_at)) refuse('Entries open at the kickoff.');
    if (Date.now() > ms(c.deadline_at)) refuse('The deadline has passed.');
    const t = btrim(txt(d.title) ?? '');
    if (chars(t) < 2 || chars(t) > 120) refuse('Give your entry a title of 2 to 120 characters.');
    if (chars(txt(d.logline) ?? '') > 300) refuse('Keep the logline to 300 characters.');
    if (chars(txt(d.credits) ?? '') > 500) refuse('Keep the credits to 500 characters.');
    if (!(boolArg(d.rightsConfirmed) ?? false)) refuse('Confirm that the work is yours to enter.');
    // Independent Crews (migration 0030): the Producer or a Co-lead can enter for their crew. Empty: a member's own entry.
    const crewId = txt(d.crewId) ? txt(d.crewId) : null;
    if (crewId) { const no = await crewEntryRefusal(env, v, crewId, c.id); if (no) refuse(no); }
    let url = btrim(txt(d.filmUrl) ?? '');
    let path = btrim(txt(d.scriptPath) ?? '');
    if (c.kind === SCRIPT) {
      url = '';
      const [folder, owner] = path.split('/');
      if (path === '' || folder !== c.id || owner !== v.id || !/\.pdf$/.test(path)) refuse('Upload your script as a PDF.');
    } else {
      path = '';
      if (!FILM_URL.test(url)) refuse('Add a link to your film that starts with https://');
    }
    if (chars(url) > 500) refuse(check('challenge_entries', 'film_url'));
    if (chars(path) > 300) refuse(check('challenge_entries', 'script_path'));
    const [res] = await env.DB.batch([
      env.DB.prepare(`insert into challenge_entries (id, challenge_id, entrant_id, title, logline, credits, film_url, script_path, script_name, rights_confirmed, created_at, updated_at, crew_id)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?10, ?11)
        on conflict (challenge_id, entrant_id) do update set title = excluded.title, logline = excluded.logline, credits = excluded.credits,
          film_url = excluded.film_url, script_path = excluded.script_path, script_name = excluded.script_name, updated_at = excluded.updated_at, crew_id = excluded.crew_id
        returning id`)
        .bind(crypto.randomUUID(), c.id, v.id, t, btrim(txt(d.logline) ?? ''), btrim(txt(d.credits) ?? ''), url, path, left(btrim(txt(d.scriptName) ?? ''), 160), nowIso(), crewId),
    ]);
    // Chapter vs chapter: the entry's chapter, set once at first entry (never moved), and whether the entrant shows their name.
    const chapterStatement = await entryChapterStatement(env, v, c, res.results[0].id, boolArg(d.showOnChapterBoard) ?? null);
    if (chapterStatement) await chapterStatement.run();
    return json(res.results[0].id);
  });
}

/** public.withdraw_challenge_entry(entry): their own entry, until the deadline (their votes go with it). */
async function withdrawEntry({ env, actor, params }) {
  return run(async () => {
    const { v } = await contextOf(env, actor);
    const e = await loadEntry(env, params.id);
    const c = e && v.signedIn && e.entrant_id === v.id ? await loadChallenge(env, e.challenge_id) : null;
    if (!c || Date.now() > ms(c.deadline_at)) refuse('That entry can\'t be withdrawn now.');
    await env.DB.batch([
      env.DB.prepare('delete from challenge_votes where entry_id = ?1').bind(e.id),
      env.DB.prepare('delete from challenge_entries where id = ?1').bind(e.id),
    ]);
    return json(true);
  });
}

/** public.cast_challenge_vote(entry): one vote per member per challenge, moved by voting again; not for their own entry. */
async function castVote({ env, actor, params }) {
  return run(async () => {
    const ctx = await contextOf(env, actor);
    if (!ctx.human) refuse('Sign in to vote.');
    const e = await loadEntry(env, params.id);
    if (!e || e.hidden === 1) refuse(NO_ENTRY);
    if (!votingOpen(ctx, await loadChallenge(env, e.challenge_id))) refuse(VOTING_SHUT);
    if (e.entrant_id === ctx.v.id) refuse('You can\'t vote for your own entry.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into challenge_votes (challenge_id, voter_id, entry_id, created_at, updated_at) values (?1, ?2, ?3, ?4, ?4)
        on conflict (challenge_id, voter_id) do update set entry_id = excluded.entry_id, updated_at = excluded.updated_at`).bind(e.challenge_id, ctx.v.id, e.id, now),
    ]);
    return json(true);
  });
}

/** public.clear_challenge_vote(challenge): takes their vote back while voting is open. */
async function clearVote({ env, actor, params }) {
  return run(async () => {
    const ctx = await contextOf(env, actor);
    if (!ctx.v.signedIn) refuse('Sign in to vote.');
    if (!votingOpen(ctx, await loadChallenge(env, params.id))) refuse(VOTING_SHUT);
    await env.DB.batch([env.DB.prepare('delete from challenge_votes where challenge_id = ?1 and voter_id = ?2').bind(params.id, ctx.v.id)]);
    return json(true);
  });
}

// Routes -----------------------------------------------------------------------------------------------------------------
// The write functions were granted to signed-in members only (a visitor got Postgres's permission error, not words of
// the function's own), so their routes are for members; the reads were open to visitors.

export const challengeRoutes = [
  { method: 'GET', path: '/challenges', module: 'challenges', allow: anyone, handler: listChallenges },
  { method: 'POST', path: '/challenges', module: 'challenges', allow: member, handler: ({ env, actor, request }) => run(() => saveChallenge(env, actor, request, null)) },
  { method: 'GET', path: '/challenges/:id/entries', module: 'challenges', allow: anyone, handler: listEntries },
  { method: 'POST', path: '/challenges/:id/save', module: 'challenges', allow: member,
    handler: ({ env, actor, request, params }) => run(() => saveChallenge(env, actor, request, params.id)) },
  { method: 'POST', path: '/challenges/:id/delete', module: 'challenges', allow: member, handler: deleteChallenge },
  { method: 'POST', path: '/challenges/:id/results', module: 'challenges', allow: member, handler: publishResults },
  { method: 'POST', path: '/challenges/:id/entry', module: 'challenges', allow: member, handler: submitEntry },
  { method: 'POST', path: '/challenges/:id/vote/clear', module: 'challenges', allow: member, handler: clearVote },
  { method: 'POST', path: '/challenges/entries/:id/withdraw', module: 'challenges', allow: member, handler: withdrawEntry },
  { method: 'POST', path: '/challenges/entries/:id/award', module: 'challenges', allow: member, handler: setAward },
  { method: 'POST', path: '/challenges/entries/:id/hidden', module: 'challenges', allow: member, handler: setHidden },
  { method: 'POST', path: '/challenges/entries/:id/vote', module: 'challenges', allow: member, handler: castVote },
];
