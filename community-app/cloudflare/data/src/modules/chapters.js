// Chapters (migrations/0029_chapters.sql; Joey, Nov 18 and 20, 2026). Local chapters of the one Collective, each a site at
// <slug>.theindiefilmcollective.org served by the same app and this same database. D1 has no row security, so this module
// checks every rule file 72 kept in Postgres (who sees a chapter, who takes part, who invites) and writes the audit lines.
// Switch 'chapters' starts off, and a missing row also reads as off: while it's off only the Super Admin sees chapters,
// and the area rule changes nothing for anyone.
//
// The rules are small pure helpers below. The site keeps the same ones in src/core/chapters/types.ts (placeInArea,
// takesPartIn, canSeeChapter, canInviteToChapter); they're copied here rather than imported because that file pulls in the
// site's translations and city list, which the Worker can't load. Keep the two in step.
import { anyone, member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { forgetChapterOrigins } from '../origins.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { gateOpen, moduleOn } from '../modules.js';
import { checkLeadershipCalls, endProducerTermStatement } from './chapterRoles.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message, e.status ?? 400); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
/** A refusal for who is asking (403), not for what was sent. */
const forbid = (message) => { const e = new Problems([message]); e.status = 403; throw e; };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };

export const CHAPTER_LIMITS = Object.freeze({ name: 80, area: 80, description: 1000, slug: 32 });
/** The languages chapters.language may hold (its check in migration 0029), and the ones chapters.newer_language holds (0082). */
const FIRST_LANGUAGES = Object.freeze(['en', 'es', 'fr', 'pt']);
export const CHAPTER_LANGUAGES = Object.freeze([...FIRST_LANGUAGES, 'zh', 'ja', 'ko', 'hi', 'it', 'de', 'tl', 'ar', 'fa', 'ru', 'vi', 'th']);
/** Subdomains the Collective keeps for itself (the table's check refuses them too). */
export const RESERVED_SUBDOMAINS = Object.freeze([
  'www', 'api', 'api-dev', 'api-staging', 'app', 'admin', 'community', 'staging', 'dev', 'mail', 'email', 'smtp', 'festival',
  'festivals', 'lab', 'help', 'support', 'status', 'cdn', 'media', 'static', 'assets', 'auth', 'login', 'blog', 'shop', 'docs',
  'ns1', 'ns2', 'actorsstudio',
]);
/** The pages a chapter's site can switch on or off, by the site's menu id (src/core/modules/registry.ts). */
export const CHAPTER_MODULE_IDS = Object.freeze([
  'feed', 'discover', 'spaces', 'lounge', 'lab', 'members', 'projects', 'casting', 'jobs', 'screening', 'events', 'talent',
  'resources', 'fiscal', 'perks', 'connections', 'messages',
]);

const OFF = 'Chapters are switched off right now.';
const NOT_HERE = 'That chapter isn’t here.';
const EDITORS_ONLY = 'Only the Super Admin and this chapter’s coordinators can change it.';
const ADMIN_FIELDS = 'Only the Super Admin can change a chapter’s name, subdomain, area, Space, order or settings.';
const LANGUAGE_NOT_YET = 'A chapter’s site can’t open in that language yet: its database update hasn’t run. Pick English, Spanish, French or Portuguese for now.';
const AREA_ONLY = 'This chapter is for filmmakers in its area. Its coordinators can invite you.';

/** A chapter row's language: the newer one when it has one (before migration 0082 the row has no such column). */
const languageOf = (row) => row.newer_language ?? row.language;

/** What saving a chapter's language takes: the value for chapters.language, and the statement for newer_language if any. */
async function languageWrite(env, id, language, before = null) {
  const newer = FIRST_LANGUAGES.includes(language) ? null : language;
  // One of the first four on a chapter that has no newer one: newer_language isn't touched, so it needn't be there.
  if (!newer && !before?.newer_language) return { first: language, more: [] };
  if (newer && !(await env.DB.prepare("select 1 from pragma_table_info('chapters') where name = 'newer_language'").first())) refuse(LANGUAGE_NOT_YET);
  return { first: newer ? 'en' : language, more: [env.DB.prepare('update chapters set newer_language = ?2 where id = ?1').bind(id, newer)] };
}

// The rules, as plain functions (copied from src/core/chapters/types.ts) ----------------------------------------------

/** Accents and case don't matter when places are compared ("Ile-de-France" is "Île-de-France"); foldText in the site. */
const SPECIAL = { ß: 'ss', ł: 'l', Ł: 'l', ø: 'o', Ø: 'o', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', đ: 'd', Đ: 'd', ı: 'i', þ: 'th', ð: 'd' };
export const foldText = (s) => [...String(s ?? '')].map((c) => SPECIAL[c] ?? c).join('').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether a member's place ({ country_code, region, city }) is one of the chapter's areas. */
export function placeInArea(place, areas) {
  if (!place) return false;
  const same = (a, b) => foldText(String(a).trim()) === foldText(String(b ?? '').trim());
  return areas.some((a) => a.country_code === place.country_code && (!a.region || same(a.region, place.region)) && (!a.city || same(a.city, place.city)));
}

/**
 * Who takes part in a chapter (joins it, and writes in its Space): the Super Admin and its coordinators; then an invite
 * (allowed 1) or a hold (allowed 0); otherwise the member's place. file 72's can_take_part.
 */
export function takesPartIn({ superAdmin: isAdmin, coordinator, access, place, areas }) {
  if (isAdmin || coordinator) return true;
  if (access === 1 || access === 0) return access === 1;
  return placeInArea(place, areas);
}

/** One DNS label, 1 to 32 letters, numbers and dashes, not one the Collective keeps. */
export const isChapterSubdomain = (slug) =>
  typeof slug === 'string' && /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug) && !RESERVED_SUBDOMAINS.includes(slug);

/** A time zone the runtime knows ("America/New_York", "UTC"). */
export function isTimeZone(zone) {
  if (typeof zone !== 'string' || zone.length < 3 || zone.length > 64 || !(/\//.test(zone) || zone === 'UTC')) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}

/** The switch: on only when its row says so (it starts off). */
export async function chaptersOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapters'").first();
  return row?.enabled === 1;
}

export const isCoordinator = async (env, chapterId, who) => Boolean(who
  && (await env.DB.prepare('select 1 from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(chapterId, who).first()));

/** Whether `who` (a profile id) takes part in the chapter, read from the database. */
export async function canTakePart(env, chapterId, who) {
  if (!who) return false;
  const [me, coord, acc, place, areas] = await Promise.all([
    env.DB.prepare('select platform_role, deleted_at from profiles where id = ?1').bind(who).first(),
    isCoordinator(env, chapterId, who),
    env.DB.prepare('select allowed from chapter_access where chapter_id = ?1 and profile_id = ?2').bind(chapterId, who).first(),
    env.DB.prepare('select country_code, region, city from member_places where profile_id = ?1').bind(who).first(),
    env.DB.prepare('select country_code, region, city from chapter_areas where chapter_id = ?1').bind(chapterId).all(),
  ]);
  if (!me || me.deleted_at) return false;
  return takesPartIn({ superAdmin: me.platform_role === 'super_admin', coordinator: coord, access: acc?.allowed ?? null, place, areas: areas.results });
}

/**
 * The area rule for writing inside a chapter's linked Space (posts, comments, reactions, poll votes, answer upvotes,
 * events, RSVPs): null when the write may go ahead, else the words to refuse it with. While the chapters switch is off,
 * for a Space no chapter uses, and for visitors (their writes are refused elsewhere) it changes nothing.
 * file 72's guard_chapter_area, which was a trigger; here the routes that write call it (content.js, community.js, events.js).
 */
export async function chapterWriteRefusal(env, v, spaceId) {
  if (!spaceId || !v?.signedIn) return null;
  const c = await env.DB.prepare('select id, name, archived_at from chapters where space_id = ?1').bind(spaceId).first();
  if (!c) return null;
  if (c.archived_at) return 'This chapter is archived.';
  if (!(await chaptersOn(env)) || (await canTakePart(env, c.id, v.id))) return null;
  return `The ${c.name} chapter is for filmmakers in its area. You can look around, and the Super Admin can let you in.`;
}

/** The chapter rows a member's account deletion forgets (members.js and operations.js). The Space side goes with
 *  space_members and space_moderators there. */
export function forgetChapterStatements(env, profileId) {
  return [
    env.DB.prepare('delete from chapter_members where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from chapter_coordinators where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from chapter_access where profile_id = ?1').bind(profileId),
  ];
}

// Reading -------------------------------------------------------------------------------------------------------------

/** People who show: not deleted or in the bin (demo people only while demo content is on, as elsewhere). */
async function shownIds(env, v, ids) {
  const rows = await byIds(env, 'select id, is_demo, trashed_at, deleted_at from profiles where id in ({ids})', ids);
  return new Set(rows.filter((p) => !p.deleted_at && (!p.trashed_at || p.id === v.id) && (p.is_demo !== 1 || v.demo)).map((p) => p.id));
}

/** Who may see one chapter: the Super Admin always; others while it's on, open ones, and closed ones they coordinate. */
export const canSee = (v, c, on, coordinatorIds) => v.superAdmin || (!c.archived_at && on && (c.is_open === 1 || (v.signedIn && coordinatorIds.includes(v.id))));

/** Everything around the chapter rows, for those the reader may see. */
async function shape(env, v, rows, { withMembers = false } = {}) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [coords, members, modules, areas, access, place] = await Promise.all([
    byIds(env, 'select chapter_id, profile_id from chapter_coordinators where chapter_id in ({ids}) order by added_at', ids),
    byIds(env, 'select chapter_id, profile_id from chapter_members where chapter_id in ({ids}) order by joined_at', ids),
    byIds(env, 'select chapter_id, module_id, enabled from chapter_modules where chapter_id in ({ids})', ids),
    byIds(env, 'select id, chapter_id, country_code, region, city from chapter_areas where chapter_id in ({ids}) order by country_code, region, city', ids),
    v.signedIn ? byIds(env, 'select chapter_id, allowed from chapter_access where chapter_id in ({ids}) and profile_id = ?1', ids, [v.id]) : [],
    v.signedIn ? env.DB.prepare('select country_code, region, city from member_places where profile_id = ?1').bind(v.id).first() : null,
  ]);
  const shown = await shownIds(env, v, [...coords, ...members].map((x) => x.profile_id));
  const accessBy = new Map(access.map((a) => [a.chapter_id, a.allowed]));
  return rows.map((r) => {
    const coordinatorIds = coords.filter((x) => x.chapter_id === r.id && shown.has(x.profile_id)).map((x) => x.profile_id);
    const rawCoordinators = coords.filter((x) => x.chapter_id === r.id).map((x) => x.profile_id);
    const memberIds = members.filter((x) => x.chapter_id === r.id && shown.has(x.profile_id)).map((x) => x.profile_id);
    const myAreas = areas.filter((a) => a.chapter_id === r.id);
    const takesPart = Boolean(!r.archived_at && v.signedIn && !v.gone) && takesPartIn({
      superAdmin: v.superAdmin, coordinator: rawCoordinators.includes(v.id), access: accessBy.get(r.id) ?? null, place, areas: myAreas,
    });
    return {
      id: r.id, slug: r.slug, name: r.name, area: r.area, description: r.description, cover: parse(r.cover), picture: parse(r.picture), space_id: r.space_id, position: r.position,
      time_zone: r.time_zone, language: languageOf(r), archived_at: r.archived_at, is_open: !r.archived_at && r.is_open === 1, guest_preview: !r.archived_at && r.guest_preview === 1,
      modules: Object.fromEntries(modules.filter((m) => m.chapter_id === r.id && CHAPTER_MODULE_IDS.includes(m.module_id)).map((m) => [m.module_id, m.enabled === 1])),
      areas: myAreas.map((a) => ({ id: a.id, country_code: a.country_code, region: a.region, city: a.city })),
      coordinator_ids: coordinatorIds, member_count: memberIds.length,
      joined: Boolean(v.signedIn && members.some((x) => x.chapter_id === r.id && x.profile_id === v.id)), takes_part: takesPart,
      // Members see who joined (visitors don't), as file 72's "members see who's in a chapter".
      ...(withMembers ? { member_ids: v.signedIn && !v.gone ? memberIds : [] } : {}),
    };
  });
}

async function visibleRows(env, v, on, where = '1 = 1', binds = []) {
  const { results } = await env.DB.prepare(`select * from chapters where ${where} order by position, name`).bind(...binds).all();
  if (v.superAdmin) return results;
  if (!on) return [];
  const coords = v.signedIn
    ? new Set((await env.DB.prepare('select chapter_id from chapter_coordinators where profile_id = ?1').bind(v.id).all()).results.map((x) => x.chapter_id))
    : new Set();
  return results.filter((c) => canSee(v, c, on, coords.has(c.id) ? [v.id] : []));
}

/** The chapters the reader may see, in order. */
async function listChapters(env, actor) {
  const v = await viewerOf(env, actor);
  const on = await chaptersOn(env);
  return json(await shape(env, v, await visibleRows(env, v, on)));
}

/** One chapter by its subdomain, with who joined (members only); null when it isn't there for the reader. */
async function getChapter(env, actor, params) {
  const v = await viewerOf(env, actor);
  const on = await chaptersOn(env);
  const slug = String(params.slug ?? '').toLowerCase();
  if (!isChapterSubdomain(slug)) return json(null);
  const [c] = await shape(env, v, await visibleRows(env, v, on, 'slug = ?1', [slug]), { withMembers: true });
  return json(c ?? null);
}

/** The chapters a member joined, for their profile: members only, and only chapters the reader may see. */
async function chaptersOf(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !isId(params.id)) return json([]);
  const shown = await shownIds(env, v, [params.id]);
  if (!shown.has(params.id)) return json([]);
  const visible = new Set((await visibleRows(env, v, await chaptersOn(env))).map((c) => c.id));
  const { results } = await env.DB.prepare('select chapter_id from chapter_members where profile_id = ?1 order by joined_at').bind(params.id).all();
  return json(results.map((r) => r.chapter_id).filter((id) => visible.has(id)));
}

// Joining ------------------------------------------------------------------------------------------------------------

export async function loadChapter(env, id) {
  const c = isId(id) ? await env.DB.prepare('select * from chapters where id = ?1').bind(id).first() : null;
  if (!c) refuse(NOT_HERE);
  return { ...c, language: languageOf(c) };
}

/** A member joins an open chapter they take part in, for themselves, while the switch is on. */
async function joinChapter(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (v.gone) refuse('This account was deleted.');
  if (v.isAi) refuse('AI accounts can’t join a chapter.');
  const c = await loadChapter(env, params.id);
  const on = await chaptersOn(env);
  if (!on && !v.superAdmin) refuse(OFF);
  if (c.archived_at) refuse(NOT_HERE);
  if (c.is_open !== 1) refuse(v.superAdmin ? 'Open the chapter before members join it.' : NOT_HERE);
  if (!(await canTakePart(env, c.id, v.id))) refuse(AREA_ONLY);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert or ignore into chapter_members (chapter_id, profile_id, joined_at) select id, ?2, ?3 from chapters where id = ?1 and archived_at is null and is_open = 1').bind(c.id, v.id, now),
    // Joining the chapter joins its Room (chapter_rooms).
    ...(c.space_id && (await chapterRoomsOn(env))
      ? [env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) select ?1, ?2, ?3 where exists (select 1 from chapter_members where chapter_id = ?4 and profile_id = ?2)').bind(c.space_id, v.id, now, c.id)]
      : []),
  ]);
  // Chapter leadership calls: a join can take the chapter over a threshold (one notice per threshold, ever).
  await checkLeadershipCalls(env, c.id);
  return json(true);
}

/** Leaving is always allowed (and the Super Admin can take a member out). */
async function leaveChapter(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const { profileId } = await readJson(request);
  const who = v.superAdmin && isId(profileId) ? profileId : v.id;
  const c = await loadChapter(env, params.id);
  const out = [env.DB.prepare('delete from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(c.id, who)];
  // Leaving the chapter leaves its Room, unless they coordinate it (they keep moderating it until they step down).
  if (c.space_id && (await chapterRoomsOn(env)) && !(await isCoordinator(env, c.id, who))) {
    out.push(env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(c.space_id, who));
  }
  // The Super Admin taking someone else out is logged (Code check L1); leaving yourself isn't.
  if (who !== v.id) out.push(auditStatement(env, v.id, 'site', `Took a member out of the ${c.name} chapter`, { kind: 'profile', target: who, detail: { chapter: c.id } }));
  await env.DB.batch(out);
  return json(true);
}

// The Super Admin's and coordinators' edits ---------------------------------------------------------------------------

/** The draft from the site, cleaned; the problems in the site's order (chapterProblems). */
function cleanDraft(d) {
  const draft = {
    slug: typeof d.slug === 'string' ? d.slug.trim().toLowerCase() : '',
    name: btrim(d.name), area: btrim(d.area), description: btrim(d.description),
    space_id: d.spaceId === null || d.spaceId === undefined || d.spaceId === '' ? null : String(d.spaceId),
    time_zone: typeof d.timeZone === 'string' ? d.timeZone : '', language: typeof d.language === 'string' ? d.language : '',
    is_open: d.isOpen === true ? 1 : 0, guest_preview: d.guestPreview === true ? 1 : 0,
  };
  const out = [];
  if (chars(draft.name) < 2 || chars(draft.name) > CHAPTER_LIMITS.name) out.push(`A chapter name is 2 to ${CHAPTER_LIMITS.name} characters.`);
  if (!isChapterSubdomain(draft.slug)) out.push('The subdomain is 1 to 32 lowercase letters, numbers or dashes (not at the start or end), and not one the Collective keeps, like www or api.');
  if (chars(draft.area) > CHAPTER_LIMITS.area) out.push(`Keep the area to ${CHAPTER_LIMITS.area} characters.`);
  if (chars(draft.description) > CHAPTER_LIMITS.description) out.push(`Keep the description to ${CHAPTER_LIMITS.description} characters.`);
  if (!isTimeZone(draft.time_zone)) out.push('Pick a time zone from the list.');
  if (!CHAPTER_LANGUAGES.includes(draft.language)) out.push('Pick one of the site’s languages.');
  if (out.length) throw new Problems(out);
  return draft;
}

async function checkUnique(env, draft, id) {
  if (await env.DB.prepare('select 1 from chapters where slug = ?1 and id is not ?2').bind(draft.slug, id).first()) refuse('Another chapter already uses that address.');
  if (draft.space_id) {
    // The Lounge and the Lab belong to the whole community, so a chapter can't take them (Code check L2).
    if (!isId(draft.space_id) || !(await env.DB.prepare("select 1 from spaces where id = ?1 and trashed_at is null and kind not in ('lounge', 'lab')").bind(draft.space_id).first())) refuse('Pick a Space from the list.');
    if (await env.DB.prepare('select 1 from chapters where space_id = ?1 and id is not ?2').bind(draft.space_id, id).first()) refuse('That Space already belongs to another chapter.');
  }
}

/** The Space side of the coordinator role: moderate the chapter's Space (and be a member of it), adding only what isn't
 *  there already; the flags say what the role added (file 72's give_coordinator_space). */
export async function giveSpaceStatements(env, chapterId, spaceId, who) {
  if (!spaceId) return [];
  const [mod, mem] = await Promise.all([
    env.DB.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(spaceId, who).first(),
    env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(spaceId, who).first(),
  ]);
  return [
    ...(mod ? [] : [env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(spaceId, who)]),
    ...(mem ? [] : [env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(spaceId, who, nowIso())]),
    env.DB.prepare('update chapter_coordinators set made_space_moderator = ?3, made_space_member = ?4 where chapter_id = ?1 and profile_id = ?2')
      .bind(chapterId, who, mod ? 0 : 1, mem ? 0 : 1),
  ];
}
/** Takes away only what the role added (take_coordinator_space). */
export const takeSpaceStatements = (env, spaceId, k) => (spaceId ? [
  ...(k.made_space_moderator === 1 ? [env.DB.prepare('delete from space_moderators where space_id = ?1 and profile_id = ?2').bind(spaceId, k.profile_id)] : []),
  ...(k.made_space_member === 1 ? [env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(spaceId, k.profile_id)] : []),
] : []);

// Chapter Rooms (switch chapter_rooms; owner, Dec 13, 2026: "every chapter gets its own Room") -------------------------

/** A feature under chapters; a missing row reads as on (the owner approved Rooms for every chapter). */
export const chapterRoomsOn = (env) => moduleOn(env, 'chapter_rooms');

/** A Room address from the chapter's: its subdomain, or with -2, -3… when taken (the Space slugs the app keeps for itself too). */
async function roomSlug(env, chapterSlug) {
  const base = String(chapterSlug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'chapter';
  let slug = base;
  for (let n = 2; ['lab', 'lounge', 'new', 'invites', 'requests'].includes(slug)
    || (await env.DB.prepare('select 1 from spaces where slug = ?1 collate nocase').bind(slug).first()); n++) slug = `${base}-${n}`;
  return slug;
}

/**
 * The Room features every chapter's Room starts with (owner, Dec 31, 2026: "All seven"), on top of Activity, Events,
 * Member list and Discussions, which are on with no row. Each one can be switched off per Room afterwards.
 */
export const CHAPTER_ROOM_FEATURES = Object.freeze(['welcome', 'casting_jobs', 'room_chat']);

/**
 * The statements that make a chapter's own Room and link it: named as the chapter, private (so only its members, its
 * coordinators and the Super Admin see it, and a closed chapter isn't shown to anyone else through the Rooms list), with
 * Activity, Events, Member list and Discussions on (they read as on with no row), CHAPTER_ROOM_FEATURES switched on, and
 * every other Room feature off (they read as off with no row).
 * Its coordinators moderate it and its members are in it. Logged. Nothing here touches posts or other Rooms.
 */
async function roomStatements(env, c, actorId) {
  const spaceId = crypto.randomUUID();
  const now = nowIso();
  const [slug, coords, members] = await Promise.all([
    roomSlug(env, c.slug),
    env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1').bind(c.id).all(),
    env.DB.prepare('select profile_id from chapter_members where chapter_id = ?1').bind(c.id).all(),
  ]);
  const tagline = `The ${c.name} chapter’s Room`.slice(0, 120);
  return { spaceId, statements: [
    env.DB.prepare(`insert into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_by, created_at)
      values (?1, ?2, ?3, ?4, ?5, 'private', 'group', '[]', ?6, ?7)`).bind(spaceId, slug, c.name, tagline, c.description ?? '', actorId, now),
    ...CHAPTER_ROOM_FEATURES.map((id) => env.DB.prepare('insert into space_modules (space_id, module_id, enabled) values (?1, ?2, 1)').bind(spaceId, id)),
    // Only while the chapter still has no Room, so a second run (or two at once) never links a second one.
    env.DB.prepare('update chapters set space_id = ?2 where id = ?1 and space_id is null').bind(c.id, spaceId),
    ...coords.results.flatMap((k) => [
      env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(spaceId, k.profile_id),
      env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(spaceId, k.profile_id, now),
      env.DB.prepare('update chapter_coordinators set made_space_moderator = 1, made_space_member = 1 where chapter_id = ?1 and profile_id = ?2').bind(c.id, k.profile_id),
    ]),
    ...members.results.map((m) => env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(spaceId, m.profile_id, now)),
    auditStatement(env, actorId, 'space', `Created the Room for the ${c.name} chapter`, { kind: 'space', target: spaceId, after: { name: c.name, chapter: c.id } }),
  ], counts: { moderators: coords.results.length, members: new Set([...coords.results, ...members.results].map((x) => x.profile_id)).size } };
}

/** Live chapters with no Room yet (archived ones are left as they are), for the dry run and the backfill. */
const chaptersWithoutRoom = async (env) =>
  (await env.DB.prepare('select * from chapters where space_id is null and archived_at is null order by position, name').all()).results;

/** The dry run: which Rooms the backfill would make, with how many moderators and members each would get. Writes nothing. */
async function roomsDryRun(env) {
  const out = [];
  for (const c of await chaptersWithoutRoom(env)) {
    const [mods, mems] = await Promise.all([
      env.DB.prepare('select count(*) as n from chapter_coordinators where chapter_id = ?1').bind(c.id).first(),
      env.DB.prepare(`select count(*) as n from (select profile_id from chapter_members where chapter_id = ?1
        union select profile_id from chapter_coordinators where chapter_id = ?1)`).bind(c.id).first(),
    ]);
    out.push({ chapter_id: c.id, slug: c.slug, name: c.name, room_name: c.name, moderators: mods.n, members: mems.n });
  }
  return json({ on: await chapterRoomsOn(env), would_create: out.length, chapters: out });
}

/** The backfill: a Room for each live chapter without one. Safe to run again: chapters that have a Room are skipped. */
async function roomsBackfill(env, actor) {
  const v = await viewerOf(env, actor);
  if (!(await chapterRoomsOn(env))) refuse('Switch Chapter Rooms on in Admin, Modules first.');
  const made = [];
  for (const c of await chaptersWithoutRoom(env)) {
    const { spaceId, statements } = await roomStatements(env, c, v.id);
    await env.DB.batch(statements);
    // Linked only if the chapter still had no Room; otherwise the new row is taken away again (nothing else used it).
    const linked = (await env.DB.prepare('select space_id from chapters where id = ?1').bind(c.id).first())?.space_id === spaceId;
    if (linked) made.push({ chapter_id: c.id, space_id: spaceId });
    else await env.DB.prepare('delete from spaces where id = ?1').bind(spaceId).run();
  }
  return json({ created: made.length, rooms: made });
}

/** The Super Admin adds a chapter. It starts with no pages on (only the ten seeded ones got the community's pages). */
async function createChapter(env, actor, request) {
  const v = await viewerOf(env, actor);
  const draft = cleanDraft(await readJson(request));
  await checkUnique(env, draft, null);
  const id = crypto.randomUUID();
  const now = nowIso();
  const position = ((await env.DB.prepare('select max(position) as p from chapters').first())?.p ?? 0) + 1;
  const language = await languageWrite(env, id, draft.language);
  await env.DB.batch([
    env.DB.prepare(`insert into chapters (id, slug, name, area, description, space_id, position, time_zone, language, is_open, guest_preview, created_at, updated_at, updated_by)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)`)
      .bind(id, draft.slug, draft.name, draft.area, draft.description, draft.space_id, position, draft.time_zone, language.first, draft.is_open, draft.guest_preview, now, v.id),
    ...language.more,
    auditStatement(env, v.id, 'site', `Added the ${draft.name} chapter`, { kind: 'chapter', target: id }),
  ]);
  // Its own Room, unless the Super Admin picked an existing one (chapter_rooms on).
  if (!draft.space_id && (await chapterRoomsOn(env))) {
    await env.DB.batch((await roomStatements(env, { id, slug: draft.slug, name: draft.name, description: draft.description }, v.id)).statements);
  }
  return json(id);
}

const ADMIN_KEYS = ['slug', 'name', 'area', 'space_id', 'time_zone', 'language', 'is_open', 'guest_preview'];

/**
 * Edits a chapter: the Super Admin everything; the chapter's coordinators (while the switch is on) its description only
 * (and the cover, below). A new Space moves the coordinators' moderation with it. Logged with what changed.
 */
async function editChapter(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const on = await chaptersOn(env);
  if (!v.superAdmin && !(on && !c.archived_at && (await isCoordinator(env, c.id, v.id)))) forbid(EDITORS_ONLY);
  const draft = cleanDraft(await readJson(request));
  if (!v.superAdmin && ADMIN_KEYS.some((k) => draft[k] !== c[k])) refuse(ADMIN_FIELDS);
  await checkUnique(env, draft, c.id);
  const changes = [];
  if (draft.space_id !== c.space_id) changes.push('Space');
  if (draft.name !== c.name) changes.push(`name "${c.name}" to "${draft.name}"`);
  if (draft.slug !== c.slug) changes.push('address');
  if (draft.area !== c.area) changes.push('area');
  if (draft.time_zone !== c.time_zone) changes.push(`time zone to ${draft.time_zone}`);
  if (draft.language !== c.language) changes.push(`language to ${draft.language}`);
  if (draft.is_open !== c.is_open) changes.push(draft.is_open ? 'opened it' : 'closed it');
  if (draft.guest_preview !== c.guest_preview) changes.push(draft.guest_preview ? 'guest preview on' : 'guest preview off');
  if (draft.description !== c.description) changes.push('description');
  if (!changes.length) return json(true);
  const language = await languageWrite(env, c.id, draft.language, c);
  const out = [
    env.DB.prepare(`update chapters set slug = ?2, name = ?3, area = ?4, description = ?5, space_id = ?6, time_zone = ?7, language = ?8, is_open = ?9,
      guest_preview = ?10, updated_at = ?11, updated_by = ?12 where id = ?1`)
      .bind(c.id, draft.slug, draft.name, draft.area, draft.description, draft.space_id, draft.time_zone, language.first, draft.is_open, draft.guest_preview, nowIso(), v.id),
    ...language.more,
  ];
  if (draft.space_id !== c.space_id) {
    const { results: coords } = await env.DB.prepare('select * from chapter_coordinators where chapter_id = ?1').bind(c.id).all();
    for (const k of coords) {
      out.push(...takeSpaceStatements(env, c.space_id, k));
      out.push(env.DB.prepare('update chapter_coordinators set made_space_moderator = 0, made_space_member = 0 where chapter_id = ?1 and profile_id = ?2').bind(c.id, k.profile_id));
      // What the new Space already had is read before any of this runs, which is right: the old Space's rows aren't the new one's.
      out.push(...(await giveSpaceStatements(env, c.id, draft.space_id, k.profile_id)));
    }
  }
  out.push(auditStatement(env, v.id, 'site', `Edited the ${draft.name} chapter`, { kind: 'chapter', target: c.id, detail: { changed: `Changed ${changes.join(', ')}` } }));
  await env.DB.batch(out);
  forgetChapterOrigins(); // a new address works (and the old one stops) at once
  return json(true);
}

/** A picture from the picture editor: one of this chapter's own uploads (chapter/{id}/…) or an https link, and its crop. */
const num = (x, lo, hi, dflt) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt);
function cleanCover(p, chapterId) {
  if (p === null || p === undefined) return null;
  if (typeof p !== 'object' || Array.isArray(p)) refuse('That picture can’t be used.');
  const path = typeof p.path === 'string' ? p.path.trim() : '';
  const url = typeof p.url === 'string' ? p.url.trim() : '';
  const where = path && path.length <= 300 && !path.includes('..') && path.startsWith(`chapter/${chapterId}/`) && /^[\w./-]+$/.test(path) ? { path }
    : url && url.length <= 1000 && /^https:\/\/[^\s]+$/.test(url) ? { url } : null;
  if (!where) refuse('That picture can’t be used.');
  return { ...where, focusX: num(p.focusX, 0, 100, 50), focusY: num(p.focusY, 0, 100, 50), zoom: num(p.zoom, 1, 3, 1) };
}

/**
 * The Super Admin (always, member or not: owner rule), and the chapter's coordinators while the switch is on, set or
 * remove its cover (the banner) or its picture (the avatar), uploaded with media.js, kind chapter.
 */
const setChapterPicture = (column, words) => async (env, actor, params, request) => {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  if (!v.superAdmin && !(!c.archived_at && (await chaptersOn(env)) && (await isCoordinator(env, c.id, v.id)))) forbid(EDITORS_ONLY);
  const picture = cleanCover((await readJson(request))[column], c.id);
  await env.DB.batch([
    env.DB.prepare(`update chapters set ${column} = ?2, updated_at = ?3, updated_by = ?4 where id = ?1`).bind(c.id, picture ? JSON.stringify(picture) : null, nowIso(), v.id),
    auditStatement(env, v.id, 'site', `Edited the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { changed: words } }),
  ]);
  return json(true);
};
const setCover = setChapterPicture('cover', 'Changed cover picture');
const setPicture = setChapterPicture('picture', 'Changed chapter picture');

/** The Super Admin moves a chapter up or down the list (numbering them in order first, so equal positions still swap). */
async function moveChapter(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const { direction } = await readJson(request);
  if (direction !== 'up' && direction !== 'down') refuse('Pick up or down.');
  const { results } = await env.DB.prepare('select id, position from chapters order by position, name').all();
  const order = results.map((x) => x.id);
  const i = order.indexOf(c.id);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= order.length) return json(true);
  [order[i], order[j]] = [order[j], order[i]];
  const out = order.flatMap((id, n) => (results.find((x) => x.id === id).position === n + 1 ? [] : [env.DB.prepare('update chapters set position = ?2 where id = ?1').bind(id, n + 1)]));
  out.push(auditStatement(env, v.id, 'site', `Edited the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { changed: 'Changed order' } }));
  await env.DB.batch(out);
  return json(true);
}

/** Archive or restore chapter visibility without altering its records or linked Space. */
async function setChapterArchived(env, actor, params, archived) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  if (Boolean(c.archived_at) === archived) return json(true);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('update chapters set archived_at = ?2, updated_at = ?3, updated_by = ?4 where id = ?1')
      .bind(c.id, archived ? now : null, now, v.id),
    auditStatement(env, v.id, 'site', `${archived ? 'Archived' : 'Restored'} the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
  ]);
  forgetChapterOrigins();
  return json(true);
}

// "No chapter yet" hints (switch chapter_gap_hints) ------------------------------------------------------------------

/** A lab-style switch under chapters: starts off, so a missing row reads as off; off too while chapters is off. */
export async function chapterGapHintsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_gap_hints'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_gap_hints'));
}
export const GAP_HINTS_TOP = 10;

/**
 * Where members are with no chapter yet (owner, Dec 13): per city (or region, when a member gave no city), how many
 * members' places no live chapter's area covers. Counts only, never names; the top 10. For the Super Admin and chapter
 * coordinators only, never public. Members who hide their location, and deleted, binned, demo and AI accounts, aren't
 * counted. Closed chapters count as covering their area (they exist; they just aren't open yet).
 */
async function chapterGaps(env, actor) {
  if (!(await chapterGapHintsOn(env))) return json({ error: 'module_off' }, 404);
  const v = await viewerOf(env, actor);
  const coordinates = v.signedIn && !v.superAdmin && (await chaptersOn(env)) && Boolean(await env.DB.prepare(
    'select 1 from chapter_coordinators k join chapters c on c.id = k.chapter_id where k.profile_id = ?1 and c.archived_at is null').bind(v.id).first());
  if (!v.superAdmin && !coordinates) return json({ error: 'forbidden' }, 403);
  const [places, areas] = await Promise.all([
    env.DB.prepare(`select mp.country_code, mp.region, mp.city from member_places mp
      join profiles p on p.id = mp.profile_id left join account_settings s on s.profile_id = p.id
      where p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and coalesce(p.is_demo, 0) = 0 and coalesce(s.show_location, 1) = 1`).all(),
    env.DB.prepare('select a.country_code, a.region, a.city from chapter_areas a join chapters c on c.id = a.chapter_id where c.archived_at is null').all(),
  ]);
  const groups = new Map();
  for (const place of places.results) {
    if (placeInArea(place, areas.results)) continue;
    const key = [place.country_code, foldText(place.region.trim()), foldText(place.city.trim())].join('|');
    const g = groups.get(key) ?? { country_code: place.country_code, region: place.region.trim(), city: place.city.trim(), members: 0 };
    g.members++;
    groups.set(key, g);
  }
  const top = [...groups.values()].sort((a, b) => b.members - a.members
    || `${a.country_code}${a.region}${a.city}`.localeCompare(`${b.country_code}${b.region}${b.city}`)).slice(0, GAP_HINTS_TOP);
  return json(top);
}

// Auto-join (switch chapter_auto_join, off to start; migration 0036) ----------------------------------------------------

/** Off to start: a missing row reads as off; off too while chapters is off. */
export async function chapterAutoJoinOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_auto_join'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_auto_join'));
}

/** How closely one area fits a place: 3 its city, 2 its whole region, 1 its whole country, 0 not at all (placeInArea). */
export function areaFit(place, a) {
  if (!placeInArea(place, [a])) return 0;
  return String(a.city ?? '').trim() ? 3 : String(a.region ?? '').trim() ? 2 : 1;
}

/**
 * The most local live chapter for a place (city, then region, then country; ties go to Admin's order), with how closely
 * it fits, or null. `chapters` are rows with their `areas`, in Admin's order; archived ones never count.
 */
export function bestChapterFor(place, chapters) {
  let best = null;
  for (const c of chapters) {
    if (c.archived_at) continue;
    const fit = Math.max(0, ...c.areas.map((a) => areaFit(place, a)));
    if (fit > (best?.fit ?? 0)) best = { chapter: c, fit };
  }
  return best;
}

/** Live chapters with their areas, in Admin's order. */
async function liveChaptersWithAreas(env) {
  const [{ results: chapters }, { results: areas }] = await Promise.all([
    env.DB.prepare('select id, slug, name, is_open, space_id, archived_at from chapters where archived_at is null order by position, name').all(),
    env.DB.prepare('select chapter_id, country_code, region, city from chapter_areas').all(),
  ]);
  return chapters.map((c) => ({ ...c, areas: areas.filter((a) => a.chapter_id === c.id) }));
}

/** The member's place, or null when they have none, hide it, or can't be placed (deleted, binned, demo, AI). */
export async function placeToUse(env, profileId) {
  return env.DB.prepare(`select mp.country_code, mp.region, mp.city, p.display_name from member_places mp
    join profiles p on p.id = mp.profile_id left join account_settings s on s.profile_id = p.id
    where mp.profile_id = ?1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and coalesce(p.is_demo, 0) = 0
      and coalesce(s.show_location, 1) = 1`).bind(profileId).first();
}

/**
 * Places one member (sign-up finished, or they set their place): joins the best open chapter, or keeps a closed one as a
 * suggestion. Never twice for the same chapter (leaving is respected), never an archived chapter, never someone hiding
 * their location. Joining also joins the chapter's Room (chapter_rooms). Logged; the member gets one notice when joined.
 * Returns what happened, for tests.
 */
export async function autoPlace(env, profileId) {
  if (!profileId || !(await chapterAutoJoinOn(env))) return null;
  const place = await placeToUse(env, profileId);
  if (!place) return null;
  const best = bestChapterFor(place, await liveChaptersWithAreas(env));
  if (!best) return null;
  const c = best.chapter;
  if (await env.DB.prepare('select 1 from chapter_placements where profile_id = ?1 and chapter_id = ?2').bind(profileId, c.id).first()) return null;
  if (await env.DB.prepare('select 1 from chapter_members where profile_id = ?1 and chapter_id = ?2').bind(profileId, c.id).first()) return null;
  const now = nowIso();
  if (c.is_open !== 1) {
    await env.DB.batch([
      env.DB.prepare("insert or ignore into chapter_placements (profile_id, chapter_id, kind, placed_at) values (?1, ?2, 'suggested', ?3)").bind(profileId, c.id, now),
      auditStatement(env, profileId, 'site', `Suggested the ${c.name} chapter to ${place.display_name} (auto-join)`, { kind: 'profile', target: profileId, detail: { chapter: c.id } }),
    ]);
    return { kind: 'suggested', chapter_id: c.id };
  }
  const rooms = c.space_id && (await chapterRoomsOn(env));
  await env.DB.batch([
    env.DB.prepare("insert or ignore into chapter_placements (profile_id, chapter_id, kind, placed_at) values (?1, ?2, 'joined', ?3)").bind(profileId, c.id, now),
    env.DB.prepare('insert or ignore into chapter_members (chapter_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(c.id, profileId, now),
    ...(rooms ? [env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(c.space_id, profileId, now)] : []),
    env.DB.prepare("insert into notifications (profile_id, kind, detail, link, created_at) values (?1, 'chapter_joined', ?2, '/chapters', ?3)").bind(profileId, c.name, now),
    auditStatement(env, profileId, 'site', `Placed ${place.display_name} in the ${c.name} chapter (auto-join)`, { kind: 'profile', target: profileId, detail: { chapter: c.id } }),
  ]);
  return { kind: 'joined', chapter_id: c.id };
}

const chapterCard = (c) => ({ id: c.id, slug: c.slug, name: c.name });

/**
 * For the member's notice on the Chapters page: the chapter they were last placed in (while they're still in it and
 * haven't closed the notice), the other open chapters covering their place to switch to in one click, and a suggestion
 * (a chapter that was closed when they were placed) once it's open and they haven't joined or closed it.
 */
async function myPlacement(env, actor) {
  const v = await viewerOf(env, actor);
  const empty = { joined: null, switch_to: [], suggested: null };
  if (!v.signedIn || v.gone || !(await chapterAutoJoinOn(env))) return json(empty);
  const { results } = await env.DB.prepare(`select pl.chapter_id, pl.kind from chapter_placements pl join chapters c on c.id = pl.chapter_id
    where pl.profile_id = ?1 and pl.dismissed_at is null and c.archived_at is null order by pl.placed_at desc`).bind(v.id).all();
  const chapters = await liveChaptersWithAreas(env);
  const byId = new Map(chapters.map((c) => [c.id, c]));
  const mine = new Set((await env.DB.prepare('select chapter_id from chapter_members where profile_id = ?1').bind(v.id).all()).results.map((r) => r.chapter_id));
  const joinedRow = results.find((r) => r.kind === 'joined' && mine.has(r.chapter_id));
  const suggestedRow = results.find((r) => r.kind === 'suggested' && !mine.has(r.chapter_id) && byId.get(r.chapter_id)?.is_open === 1);
  const place = joinedRow ? await placeToUse(env, v.id) : null;
  const switchTo = place
    ? chapters.filter((c) => c.id !== joinedRow.chapter_id && c.is_open === 1 && !mine.has(c.id) && c.areas.some((a) => areaFit(place, a) > 0)).map(chapterCard)
    : [];
  return json({
    joined: joinedRow ? chapterCard(byId.get(joinedRow.chapter_id)) : null,
    switch_to: switchTo,
    suggested: suggestedRow ? chapterCard(byId.get(suggestedRow.chapter_id)) : null,
  });
}

/** Closes the notice or the suggestion for one chapter. */
async function dismissPlacement(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!isId(params.id)) refuse(NOT_HERE);
  await env.DB.prepare('update chapter_placements set dismissed_at = ?3 where profile_id = ?1 and chapter_id = ?2 and dismissed_at is null').bind(v.id, params.id, nowIso()).run();
  return json(true);
}

/** One click: leave this chapter and join another the member takes part in (both logged as plain join and leave). */
async function switchChapter(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const { to } = await readJson(request);
  const from = await loadChapter(env, params.id);
  if (!isId(to) || to === from.id) refuse('Pick a chapter from the list.');
  const target = await loadChapter(env, to);
  if (target.archived_at || target.is_open !== 1 || !(await chaptersOn(env))) refuse(NOT_HERE);
  if (!(await canTakePart(env, target.id, v.id))) refuse(AREA_ONLY);
  await leaveChapter(env, actor, { id: from.id }, new Request('https://x/', { method: 'POST', body: '{}' }));
  return joinChapter(env, actor, { id: target.id });
}

/**
 * The dry run for existing members (read-only; there's no backfill in this change): for each chapter, how many members
 * would join it and how many would get it as a suggestion, counts only. Members already in their best chapter, already
 * placed there, hiding their place or with none aren't counted.
 */
async function autoJoinDryRun(env) {
  const chapters = await liveChaptersWithAreas(env);
  const { results: people } = await env.DB.prepare(`select mp.profile_id, mp.country_code, mp.region, mp.city, coalesce(s.show_location, 1) as shows
    from member_places mp join profiles p on p.id = mp.profile_id left join account_settings s on s.profile_id = p.id
    where p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and coalesce(p.is_demo, 0) = 0`).all();
  const [members, placed] = await Promise.all([
    env.DB.prepare('select chapter_id, profile_id from chapter_members').all(),
    env.DB.prepare('select chapter_id, profile_id from chapter_placements').all(),
  ]);
  const has = new Set([...members.results, ...placed.results].map((r) => `${r.chapter_id}|${r.profile_id}`));
  const counts = new Map();
  let hidden = 0; let noMatch = 0; let already = 0;
  for (const p of people) {
    if (p.shows !== 1) { hidden++; continue; }
    const best = bestChapterFor(p, chapters);
    if (!best) { noMatch++; continue; }
    if (has.has(`${best.chapter.id}|${p.profile_id}`)) { already++; continue; }
    const row = counts.get(best.chapter.id) ?? { chapter_id: best.chapter.id, slug: best.chapter.slug, name: best.chapter.name, open: best.chapter.is_open === 1, would_join: 0, would_suggest: 0 };
    if (row.open) row.would_join++; else row.would_suggest++;
    counts.set(best.chapter.id, row);
  }
  return json({ on: await chapterAutoJoinOn(env), chapters: [...counts.values()], hidden_location: hidden, no_chapter: noMatch, already_placed: already });
}

async function pickMember(env, profileId) {
  const p = isId(profileId) ? await env.DB.prepare('select id, display_name, is_ai, deleted_at, trashed_at from profiles where id = ?1').bind(profileId).first() : null;
  if (!p || p.deleted_at || p.trashed_at) refuse('Pick a member of the Collective.');
  return p;
}

/** The Super Admin makes a member a coordinator: they moderate the chapter's Space while they coordinate it. */
async function addCoordinator(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const p = await pickMember(env, (await readJson(request)).profileId);
  if (p.is_ai === 1) refuse('AI accounts can’t coordinate a chapter.');
  if (await isCoordinator(env, c.id, p.id)) return json(true);
  await env.DB.batch([
    env.DB.prepare('insert into chapter_coordinators (chapter_id, profile_id, added_at, added_by) values (?1, ?2, ?3, ?4)').bind(c.id, p.id, nowIso(), v.id),
    ...(await giveSpaceStatements(env, c.id, c.space_id, p.id)),
    auditStatement(env, v.id, 'site', `Made ${p.display_name} a coordinator of the ${c.name} chapter`, { kind: 'profile', target: p.id }),
  ]);
  return json(true);
}

async function removeCoordinator(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const k = isId(params.profile) ? await env.DB.prepare('select * from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(c.id, params.profile).first() : null;
  if (!k) return json(true);
  const name = (await env.DB.prepare('select display_name from profiles where id = ?1').bind(k.profile_id).first())?.display_name ?? 'A member';
  await env.DB.batch([
    ...takeSpaceStatements(env, c.space_id, k),
    env.DB.prepare('delete from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(c.id, k.profile_id),
    // Chapter leadership: the coordinator role is the Chapter Producer role, so its term ends too.
    endProducerTermStatement(env, c.id, k.profile_id, nowIso()),
    auditStatement(env, v.id, 'site', `${name} no longer coordinates the ${c.name} chapter`, { kind: 'profile', target: k.profile_id }),
  ]);
  return json(true);
}

/** The Super Admin turns one page on or off for a chapter's site ("Turned events off for the Paris chapter"). */
async function setChapterModule(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const { moduleId, enabled } = await readJson(request);
  if (!CHAPTER_MODULE_IDS.includes(moduleId) || typeof enabled !== 'boolean') refuse('That didn’t work. Try again.');
  const row = await env.DB.prepare('select enabled from chapter_modules where chapter_id = ?1 and module_id = ?2').bind(c.id, moduleId).first();
  if ((row?.enabled === 1) === enabled && row) return json(true);
  await env.DB.batch([
    env.DB.prepare(`insert into chapter_modules (chapter_id, module_id, enabled, updated_at, updated_by) values (?1, ?2, ?3, ?4, ?5)
      on conflict (chapter_id, module_id) do update set enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(c.id, moduleId, enabled ? 1 : 0, nowIso(), v.id),
    auditStatement(env, v.id, 'site', `Turned ${moduleId} ${enabled ? 'on' : 'off'} for the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
  ]);
  return json(true);
}

const areaLabel = (a) => [a.city, a.region, a.country_code].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ');

/** The Super Admin adds a place the chapter covers: a country, a state or region in it, or a city in that. */
async function addArea(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const d = await readJson(request);
  const a = { country_code: String(d.countryCode ?? '').trim().toUpperCase(), region: btrim(d.region).trim(), city: btrim(d.city).trim() };
  const out = [];
  if (!/^[A-Z]{2}$/.test(a.country_code)) out.push('Pick a country.');
  if (chars(a.region) > 80 || chars(a.city) > 80) out.push('Keep the state and city to 80 characters each.');
  if (a.city && !a.region) out.push('Add the state or region the city is in.');
  if (out.length) throw new Problems(out);
  if (await env.DB.prepare('select 1 from chapter_areas where chapter_id = ?1 and country_code = ?2 and lower(region) = lower(?3) and lower(city) = lower(?4)')
    .bind(c.id, a.country_code, a.region, a.city).first()) refuse('That place is already on the list.');
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into chapter_areas (id, chapter_id, country_code, region, city, added_at, added_by) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, c.id, a.country_code, a.region, a.city, nowIso(), v.id),
    auditStatement(env, v.id, 'site', `Added ${areaLabel(a)} to the ${c.name} chapter's area`, { kind: 'chapter', target: c.id }),
  ]);
  return json({ id, ...a });
}

async function removeArea(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const a = isId(params.area) ? await env.DB.prepare('select * from chapter_areas where id = ?1 and chapter_id = ?2').bind(params.area, c.id).first() : null;
  if (!a) return json(true);
  await env.DB.batch([
    env.DB.prepare('delete from chapter_areas where id = ?1').bind(a.id),
    auditStatement(env, v.id, 'site', `Took ${areaLabel(a)} out of the ${c.name} chapter's area`, { kind: 'chapter', target: c.id }),
  ]);
  return json(true);
}

/** Who may invite to (and take invites back from) a chapter: the Super Admin, and its coordinators while the switch is on. */
const mayInvite = async (env, v, c) => v.superAdmin || (!c.archived_at && v.signedIn && !v.gone && (await chaptersOn(env)) && (await isCoordinator(env, c.id, v.id)));

/** Invites and holds on one chapter, newest first, for the Super Admin and its coordinators. */
async function listAccess(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = isId(params.id) ? await env.DB.prepare('select id from chapters where id = ?1').bind(params.id).first() : null;
  if (!c || !(await mayInvite(env, v, c))) return json([]);
  const { results } = await env.DB.prepare('select profile_id, allowed, set_at, set_by from chapter_access where chapter_id = ?1 order by set_at desc').bind(c.id).all();
  const shown = await shownIds(env, v, results.map((r) => r.profile_id));
  // Holds (members kept out) are the Super Admin's alone; coordinators see their invites (Governor L2).
  return json(results.filter((r) => shown.has(r.profile_id) && (v.superAdmin || r.allowed === 1)).map((r) => ({ profile_id: r.profile_id, allowed: r.allowed === 1, set_at: r.set_at, set_by: r.set_by })));
}

/**
 * Invites a member from elsewhere (allowed true: the Super Admin or a coordinator), keeps one out (allowed false: the
 * Super Admin), or takes either back (null; a coordinator only an invite). Each is stamped with who and when, and logged.
 */
async function setAccess(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const c = await loadChapter(env, params.id);
  const { profileId, allowed } = await readJson(request);
  if (allowed !== true && allowed !== false && allowed !== null) refuse('That didn’t work. Try again.');
  if (!(await mayInvite(env, v, c))) refuse('Only the Super Admin and the chapter’s coordinators invite members.');
  const p = await pickMember(env, profileId);
  const current = await env.DB.prepare('select allowed from chapter_access where chapter_id = ?1 and profile_id = ?2').bind(c.id, p.id).first();
  if (!v.superAdmin && (allowed === false || current?.allowed === 0)) refuse('Only the Super Admin keeps members out or lets them back.');
  if (allowed === null) {
    if (!current) return json(true);
    await env.DB.batch([
      env.DB.prepare('delete from chapter_access where chapter_id = ?1 and profile_id = ?2').bind(c.id, p.id),
      auditStatement(env, v.id, 'site', current.allowed === 1 ? `Took back ${p.display_name}'s invite to the ${c.name} chapter` : `Stopped keeping ${p.display_name} out of the ${c.name} chapter`,
        { kind: 'profile', target: p.id, action: current.allowed === 1 ? 'chapter_invite_revoke' : 'chapter_hold_lift', detail: { chapter: c.id } }),
    ]);
    return json(true);
  }
  if (current && (current.allowed === 1) === allowed) return json(true);
  await env.DB.batch([
    env.DB.prepare(`insert into chapter_access (chapter_id, profile_id, allowed, set_at, set_by) values (?1, ?2, ?3, ?4, ?5)
      on conflict (chapter_id, profile_id) do update set allowed = excluded.allowed, set_at = excluded.set_at, set_by = excluded.set_by`)
      .bind(c.id, p.id, allowed ? 1 : 0, nowIso(), v.id),
    auditStatement(env, v.id, 'site', allowed ? `Invited ${p.display_name} to the ${c.name} chapter` : `Kept ${p.display_name} out of the ${c.name} chapter`,
      { kind: 'profile', target: p.id, action: allowed ? 'chapter_invite' : 'chapter_hold', detail: { chapter: c.id } }),
  ]);
  return json(true);
}

// One-chapter routes come after /chapters/slug/:slug, so a chapter called "access" still reads by its slug.
const R = (method, path, allow, fn) => ({ method, path, module: 'chapters', allow, handler: (c) => run(() => fn(c.env, c.actor, c.params, c.request, c.url)) });
export const chapterRoutes = [
  R('GET', '/chapters', anyone, (env, actor) => listChapters(env, actor)),
  R('GET', '/chapters/gaps', member, (env, actor) => chapterGaps(env, actor)),
  R('GET', '/chapters/rooms/backfill', superAdmin, (env) => roomsDryRun(env)),
  R('POST', '/chapters/rooms/backfill', superAdmin, (env, actor) => roomsBackfill(env, actor)),
  R('GET', '/chapters/placement', member, (env, actor) => myPlacement(env, actor)),
  R('GET', '/chapters/auto-join/dry-run', superAdmin, (env) => autoJoinDryRun(env)),
  R('POST', '/chapters/:id/placement/dismiss', member, dismissPlacement),
  R('POST', '/chapters/:id/switch', member, switchChapter),
  R('GET', '/chapters/slug/:slug', anyone, (env, actor, params) => getChapter(env, actor, params)),
  R('POST', '/chapters', superAdmin, (env, actor, _p, request) => createChapter(env, actor, request)),
  R('POST', '/chapters/:id/edit', member, editChapter),
  R('POST', '/chapters/:id/cover', member, setCover),
  R('POST', '/chapters/:id/picture', member, setPicture),
  R('POST', '/chapters/:id/move', superAdmin, moveChapter),
  R('POST', '/chapters/:id/archive', superAdmin, (env, actor, params) => setChapterArchived(env, actor, params, true)),
  R('POST', '/chapters/:id/restore', superAdmin, (env, actor, params) => setChapterArchived(env, actor, params, false)),
  // Older admin clients use this route. Retain the URL with non-destructive behavior.
  R('POST', '/chapters/:id/remove', superAdmin, (env, actor, params) => setChapterArchived(env, actor, params, true)),
  R('POST', '/chapters/:id/join', member, (env, actor, params) => joinChapter(env, actor, params)),
  R('POST', '/chapters/:id/leave', member, leaveChapter),
  R('POST', '/chapters/:id/coordinators', superAdmin, addCoordinator),
  R('POST', '/chapters/:id/coordinators/:profile/remove', superAdmin, removeCoordinator),
  R('POST', '/chapters/:id/modules', superAdmin, setChapterModule),
  R('POST', '/chapters/:id/areas', superAdmin, addArea),
  R('POST', '/chapters/:id/areas/:area/remove', superAdmin, removeArea),
  R('GET', '/chapters/:id/access', member, (env, actor, params) => listAccess(env, actor, params)),
  R('POST', '/chapters/:id/access', member, setAccess),
  R('GET', '/members/:id/chapters', anyone, (env, actor, params) => chaptersOf(env, actor, params)),
];
