// Part F of chapters (migration 0041; owner, Dec 13, 2026): the local production guide and partner venues. Each has its
// own switch, off to start (a missing row reads as off), and works only while chapters is on (gateOpen).
//
// Production guide (chapter_production_guide): entries in four kinds (film office & permits, gear rental, labs,
// locations & venues), each with a name, link, area and note. Members of the chapter suggest; the chapter's Producers
// (any of its four roles) and the Super Admin approve or decline. Everyone who can see the chapter sees approved entries;
// the AREA (free text, it can be private) shows only to signed-in members of the chapter, its Producers and the Super
// Admin. A suggester sees their own pending entries.
//
// Partner venues (chapter_venues): cards (name, address, kind, notes, contact link) kept by the chapter's Events Producer
// and the Super Admin; the event form offers them to fill an event's location.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { gateOpen } from '../modules.js';
import { canSee, chaptersOn, loadChapter } from './chapters.js';
import { chapterRolesOn, holders } from './chapterRoles.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message, e.status ?? 400); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const forbid = (message) => { const e = new Problems([message]); e.status = 403; throw e; };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const chars = (s) => [...String(s ?? '')].length;
const text = (s) => (typeof s === 'string' ? s.trim() : '');
const LINK = /^https:\/\/[^\s]+$/;

export async function productionGuideOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_production_guide'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_production_guide'));
}
export async function chapterVenuesOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_venues'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_venues'));
}
const off = (what) => json({ error: 'module_off', errors: [`${what} is switched off right now.`] }, 404);

/** The chapter, refused if the reader can't see it. */
async function visibleChapter(env, v, id) {
  const c = await loadChapter(env, id);
  const coords = (await env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1').bind(c.id).all()).results.map((r) => r.profile_id);
  if (!canSee(v, c, await chaptersOn(env), coords)) refuse('That chapter isn’t here.');
  return c;
}
const isMember = async (env, chapterId, who) => Boolean(who && (await env.DB.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(chapterId, who).first()));

/**
 * The chapter's Producers: its coordinators (the Chapter Producer role) always; the Events, Outreach and Challenge
 * Producers while chapter leadership is on. `roles` narrows it (['events'] for venues and the meetup rhythm).
 */
export async function isProducer(env, chapterId, who, roles = ['chapter', 'events', 'outreach', 'challenge']) {
  if (!who) return false;
  const held = await holders(env, chapterId);
  const rolesOn = await chapterRolesOn(env);
  return roles.some((r) => (r === 'chapter' || rolesOn) && held[r].some((h) => h.profile_id === who));
}

// The production guide ---------------------------------------------------------------------------------------------------

export const GUIDE_KINDS = Object.freeze(['permits', 'gear', 'labs', 'locations']);

/** GET /chapters/:id/guide: approved entries (area only for members), plus the queue for its deciders and one's own pending. */
async function guide({ env, actor, params }) {
  if (!(await productionGuideOn(env))) return off('The production guide');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await visibleChapter(env, v, params.id);
    const decides = v.superAdmin || (v.signedIn && (await isProducer(env, c.id, v.id)));
    const seesArea = decides || (v.signedIn && !v.gone && (await isMember(env, c.id, v.id)));
    const { results } = await env.DB.prepare(`select * from chapter_guide_entries where chapter_id = ?1 and (status = 'approved' or (?2 and status = 'pending') or (status = 'pending' and suggested_by = ?3))
      order by kind, name`).bind(c.id, decides ? 1 : 0, v.id ?? '').all();
    const names = new Map(decides ? (await env.DB.prepare(`select id, display_name from profiles where id in (select suggested_by from chapter_guide_entries where chapter_id = ?1 and status = 'pending')`).bind(c.id).all()).results.map((p) => [p.id, p.display_name]) : []);
    return json({
      entries: results.map((e) => ({
        id: e.id, kind: e.kind, name: e.name, link: e.link, note: e.note, status: e.status,
        area: seesArea ? e.area : null,
        mine: Boolean(v.signedIn && e.suggested_by === v.id),
        suggested_by_name: decides && e.status === 'pending' ? names.get(e.suggested_by) ?? null : null,
      })),
      can_suggest: Boolean(v.signedIn && !v.gone && !v.isAi && (await isMember(env, c.id, v.id))),
      can_decide: decides,
      sees_area: seesArea,
    });
  });
}

function cleanEntry(d) {
  const kind = text(d.kind);
  const e = { kind, name: text(d.name), link: text(d.link), area: text(d.area), note: text(d.note) };
  const problems = [];
  if (!GUIDE_KINDS.includes(kind)) problems.push('Pick what kind of place it is.');
  if (chars(e.name) < 2 || chars(e.name) > 120) problems.push('Give it a name of 2 to 120 characters.');
  if (e.link && (chars(e.link) > 500 || !LINK.test(e.link))) problems.push('A link starts with https://');
  if (chars(e.area) > 120) problems.push('Keep the area to 120 characters.');
  if (chars(e.note) > 600) problems.push('Keep the note to 600 characters.');
  if (problems.length) throw new Problems(problems);
  return e;
}

/** POST /chapters/:id/guide { kind, name, link, area, note }: a member of the chapter suggests an entry (pending). */
async function suggest({ env, actor, params, request }) {
  if (!(await productionGuideOn(env))) return off('The production guide');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await visibleChapter(env, v, params.id);
    if (c.archived_at) refuse('This chapter is archived.');
    if (v.gone || v.isAi || !(await isMember(env, c.id, v.id))) forbid('Join the chapter to suggest an entry.');
    const e = cleanEntry(await readJson(request));
    const pending = (await env.DB.prepare("select count(*) as n from chapter_guide_entries where chapter_id = ?1 and suggested_by = ?2 and status = 'pending'").bind(c.id, v.id).first()).n;
    if (pending >= 10) refuse('You have 10 suggestions waiting. The chapter’s Producers will get to them.');
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`insert into chapter_guide_entries (id, chapter_id, kind, name, link, area, note, status, suggested_by, created_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9)`).bind(id, c.id, e.kind, e.name, e.link, e.area, e.note, v.id, nowIso()),
      auditStatement(env, v.id, 'site', `Suggested ${e.name} for the ${c.name} chapter’s production guide`, { kind: 'chapter', target: c.id }),
    ]);
    return json(id);
  });
}

/** POST /chapters/:id/guide/:entry/decide { approve }: the chapter's Producers or the Super Admin. */
async function decide({ env, actor, params, request }) {
  if (!(await productionGuideOn(env))) return off('The production guide');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!v.superAdmin && !(await isProducer(env, c.id, v.id))) forbid('Only the chapter’s Producers and the Super Admin can do that.');
    const { approve } = await readJson(request);
    if (typeof approve !== 'boolean') refuse('Approve or decline.');
    const e = isId(params.entry) ? await env.DB.prepare('select * from chapter_guide_entries where id = ?1 and chapter_id = ?2').bind(params.entry, c.id).first() : null;
    if (!e) refuse('That entry isn’t here.');
    if (e.status !== 'pending') refuse('That entry was already answered.');
    await env.DB.batch([
      env.DB.prepare('update chapter_guide_entries set status = ?2, decided_by = ?3, decided_at = ?4 where id = ?1').bind(e.id, approve ? 'approved' : 'declined', v.id, nowIso()),
      auditStatement(env, v.id, 'site', `${approve ? 'Approved' : 'Declined'} ${e.name} for the ${c.name} chapter’s production guide`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

/** POST /chapters/:id/guide/:entry/remove: takes an approved entry down (the chapter's Producers or the Super Admin). */
async function removeEntry({ env, actor, params }) {
  if (!(await productionGuideOn(env))) return off('The production guide');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!v.superAdmin && !(await isProducer(env, c.id, v.id))) forbid('Only the chapter’s Producers and the Super Admin can do that.');
    const e = isId(params.entry) ? await env.DB.prepare('select * from chapter_guide_entries where id = ?1 and chapter_id = ?2').bind(params.entry, c.id).first() : null;
    if (!e) refuse('That entry isn’t here.');
    await env.DB.batch([
      env.DB.prepare('delete from chapter_guide_entries where id = ?1').bind(e.id),
      auditStatement(env, v.id, 'site', `Removed ${e.name} from the ${c.name} chapter’s production guide`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

// Partner venues ---------------------------------------------------------------------------------------------------------

/** Who keeps a chapter's venues: its Events Producer and the Super Admin. */
export const mayKeepVenues = async (env, v, chapterId) => v.superAdmin || (v.signedIn && !v.gone && (await isProducer(env, chapterId, v.id, ['events'])));
const venueRow = (x) => ({ id: x.id, name: x.name, address: x.address, kind: x.kind, notes: x.notes, contact_link: x.contact_link });

/** GET /chapters/:id/venues: the cards, to anyone who can see the chapter; can_edit for its keepers. */
async function venues({ env, actor, params }) {
  if (!(await chapterVenuesOn(env))) return off('Partner venues');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await visibleChapter(env, v, params.id);
    const { results } = await env.DB.prepare('select * from chapter_venues where chapter_id = ?1 order by name').bind(c.id).all();
    return json({ venues: results.map(venueRow), can_edit: await mayKeepVenues(env, v, c.id) });
  });
}

function cleanVenue(d) {
  const x = { name: text(d.name), address: text(d.address), kind: text(d.kind), notes: text(d.notes), contact_link: text(d.contactLink ?? d.contact_link) };
  const problems = [];
  if (chars(x.name) < 2 || chars(x.name) > 120) problems.push('Give the venue a name of 2 to 120 characters.');
  if (chars(x.address) > 200) problems.push('Keep the address to 200 characters.');
  if (chars(x.kind) > 60) problems.push('Keep the kind to 60 characters.');
  if (chars(x.notes) > 600) problems.push('Keep the notes to 600 characters.');
  if (x.contact_link && (chars(x.contact_link) > 500 || !(LINK.test(x.contact_link) || /^mailto:[^\s@]+@[^\s@]+$/.test(x.contact_link)))) {
    problems.push('A contact link starts with https:// or mailto:');
  }
  if (problems.length) throw new Problems(problems);
  return x;
}

/** POST /chapters/:id/venues { name, address, kind, notes, contactLink, id? }: adds a card, or edits one with id. */
async function saveVenue({ env, actor, params, request }) {
  if (!(await chapterVenuesOn(env))) return off('Partner venues');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!(await mayKeepVenues(env, v, c.id))) forbid('Only the chapter’s Events Producer and the Super Admin can do that.');
    const d = await readJson(request);
    const x = cleanVenue(d);
    const now = nowIso();
    if (d.id !== undefined && d.id !== null) {
      const old = isId(d.id) ? await env.DB.prepare('select id from chapter_venues where id = ?1 and chapter_id = ?2').bind(d.id, c.id).first() : null;
      if (!old) refuse('That venue isn’t here.');
      await env.DB.batch([
        env.DB.prepare('update chapter_venues set name = ?2, address = ?3, kind = ?4, notes = ?5, contact_link = ?6, updated_at = ?7 where id = ?1')
          .bind(old.id, x.name, x.address, x.kind, x.notes, x.contact_link, now),
        auditStatement(env, v.id, 'site', `Edited the venue ${x.name} of the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
      ]);
      return json(old.id);
    }
    if ((await env.DB.prepare('select count(*) as n from chapter_venues where chapter_id = ?1').bind(c.id).first()).n >= 100) refuse('A chapter can keep up to 100 venues.');
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`insert into chapter_venues (id, chapter_id, name, address, kind, notes, contact_link, created_by, created_at, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)`).bind(id, c.id, x.name, x.address, x.kind, x.notes, x.contact_link, v.id, now),
      auditStatement(env, v.id, 'site', `Added the venue ${x.name} to the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
    ]);
    return json(id);
  });
}

/** POST /chapters/:id/venues/:venue/remove. Events that used its address keep their location text. */
async function removeVenue({ env, actor, params }) {
  if (!(await chapterVenuesOn(env))) return off('Partner venues');
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    if (!(await mayKeepVenues(env, v, c.id))) forbid('Only the chapter’s Events Producer and the Super Admin can do that.');
    const x = isId(params.venue) ? await env.DB.prepare('select * from chapter_venues where id = ?1 and chapter_id = ?2').bind(params.venue, c.id).first() : null;
    if (!x) refuse('That venue isn’t here.');
    await env.DB.batch([
      env.DB.prepare('delete from chapter_venues where id = ?1').bind(x.id),
      auditStatement(env, v.id, 'site', `Removed the venue ${x.name} from the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

/**
 * GET /spaces/:id/chapter-venues: for the event form in a Room. The venues of the chapter whose Room it is, when the
 * reader keeps them (picking one fills the event's location); otherwise an empty list.
 */
async function venuesForSpace({ env, actor, params }) {
  if (!(await chapterVenuesOn(env))) return json([]);
  const v = await viewerOf(env, actor);
  const c = isId(params.id) ? await env.DB.prepare('select id from chapters where space_id = ?1 and archived_at is null').bind(params.id).first() : null;
  if (!c || !(await mayKeepVenues(env, v, c.id))) return json([]);
  const { results } = await env.DB.prepare('select * from chapter_venues where chapter_id = ?1 order by name').bind(c.id).all();
  return json(results.map(venueRow));
}

export const chapterLocalRoutes = [
  { method: 'GET', path: '/chapters/:id/guide', module: 'chapters', allow: anyone, handler: guide },
  { method: 'POST', path: '/chapters/:id/guide', module: 'chapters', allow: member, handler: suggest },
  { method: 'POST', path: '/chapters/:id/guide/:entry/decide', module: 'chapters', allow: member, handler: decide },
  { method: 'POST', path: '/chapters/:id/guide/:entry/remove', module: 'chapters', allow: member, handler: removeEntry },
  { method: 'GET', path: '/chapters/:id/venues', module: 'chapters', allow: anyone, handler: venues },
  { method: 'POST', path: '/chapters/:id/venues', module: 'chapters', allow: member, handler: saveVenue },
  { method: 'POST', path: '/chapters/:id/venues/:venue/remove', module: 'chapters', allow: member, handler: removeVenue },
  { method: 'GET', path: '/spaces/:id/chapter-venues', module: 'chapters', allow: member, handler: venuesForSpace },
];
