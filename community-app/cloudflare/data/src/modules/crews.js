// Independent Crews (migrations/0030_independent_crews.sql; Joey, Dec 2, 2026). A crew is a standing team of members who
// make projects and film challenges together. Members are listed by the role they take on in the crew (Joey's basic
// roles, CREW_ROLES below; the app keeps the labels). The Producer is the crew lead; a Co-lead has the same powers; a
// Guest joins for one project or challenge. Any member can ask to start a crew; it shows only once a Super Admin
// approves it, and approving it makes the crew's private group (a private Room). Each member lists the gear they offer
// the crew, and signs gear out and back in; the crew area holds locations, resources and props; a shared calendar holds
// free and busy days and planned shoot days. Projects stay in Projects and are only linked here. A crew has no chapter
// (Joey: "let the crew be the unit of people that actually do the work"); it types where it's based, and Discover lists
// crews near a member by matching that to the city on the member's profile, never device location (Joey, Dec 2: "Remove
// location tracking All together"). Crews can enter challenges (challenges.js asks crewEntryRefusal below).
//
// Switch independent_crews starts off, and a missing row also reads as off: while it's off only the Super Admin sees
// crews, and nothing else changes. D1 has no row security, so every rule is checked here.
import { member, superAdmin, ownsOrSuperAdmin, superAdminPasses } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement, othersContentAudit } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { memberCards } from '../profiles.js';
import { projectCtx, projectSql } from './projects.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const txt = (v) => (v === undefined || v === null ? '' : String(v));
const clean = (v) => btrim(txt(v));

/** Joey's basic crew roles (Dec 2, 2026), in his order. The app has the same keys in src/core/crews/types.ts. */
export const CREW_ROLES = Object.freeze([
  'producer', 'writer', 'director', 'assistant_director', 'production_assistant',
  'cinematographer', 'assistant_camera', 'gaffer_grip',
  'production_sound_mixer', 'boom_operator',
  'production_designer', 'hair_makeup', 'wardrobe',
  'editor', 'colorist', 'sound_designer', 'vfx_designer', 'music_composer',
  'actor',
]);
const STANDINGS = ['member', 'co_lead', 'guest'];
/** The community's member roles (profile_roles.role_id) that fit each crew role, for "Crews looking for you". */
export const PROFILE_ROLES_FOR = Object.freeze({
  producer: ['producer', 'executive-producer', 'line-producer'], writer: ['screenwriter', 'writer', 'story-editor', 'showrunner'], director: ['director'],
  assistant_director: ['assistant-director'], production_assistant: ['production-assistant', 'production-coordinator'],
  cinematographer: ['cinematographer', 'dop', 'camera-operator'], assistant_camera: ['first-ac', 'second-ac', 'camera-operator'],
  gaffer_grip: ['gaffer', 'best-boy', 'key-grip', 'grip'], production_sound_mixer: ['production-sound-mixer'], boom_operator: ['boom-operator'],
  production_designer: ['production-designer', 'art-director', 'set-decorator', 'props'], hair_makeup: ['makeup-artist', 'sfx-makeup'],
  wardrobe: ['wardrobe', 'costume-designer'], editor: ['editor', 'assistant-editor'], colorist: ['colorist'], sound_designer: ['sound', 're-recording-mixer'],
  vfx_designer: ['vfx-artist', 'motion-graphics'], music_composer: ['composer', 'musician'],
  actor: ['actor', 'voice-actor', 'stunt-performer', 'dancer', 'movement-artist', 'background'],
});
/** English names of the crew roles, to match the skills a member typed (the app shows its own labels). */
const ROLE_WORDS = Object.freeze({ producer: 'producer', writer: 'writer', director: 'director', assistant_director: 'assistant director', production_assistant: 'production assistant',
  cinematographer: 'cinematographer', assistant_camera: 'assistant camera', gaffer_grip: 'gaffer', production_sound_mixer: 'sound mixer', boom_operator: 'boom operator',
  production_designer: 'production designer', hair_makeup: 'makeup', wardrobe: 'wardrobe', editor: 'editor', colorist: 'colorist', sound_designer: 'sound designer',
  vfx_designer: 'vfx', music_composer: 'composer', actor: 'actor' });
export const CREW_LIMITS = Object.freeze({ homeBase: 80, name: 80, tagline: 160, about: 2000, note: 500, message: 500, item: 120, notes: 300, guestFor: 120, nowWorkingOn: 120, openRoles: 12, pending: 3, gear: 60, area: 60 });
const OFF = 'indie crews are switched off right now.';
const NOT_HERE = "That crew isn't here.";
const LINK = (slug) => `/crews/${slug}`;

/** The switch: on only when its row says so (it starts off). */
export async function crewsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'independent_crews'").first();
  return row?.enabled === 1;
}

async function loadCrew(env, key) {
  const k = txt(key);
  if (!k || k.length > 60) return null;
  return env.DB.prepare('select * from crews where id = ?1 or slug = ?1 collate nocase').bind(k).first();
}
const membershipOf = (env, crewId, uid) => (uid ? env.DB.prepare('select * from crew_members where crew_id = ?1 and profile_id = ?2').bind(crewId, uid).first() : null);
const isProducer = (m) => Boolean(m && m.crew_role === 'producer');
/** The Producer and Co-leads run the crew; the Super Admin can too. */
export const leads = (v, m) => Boolean(v.signedIn && !v.viewAs && (v.superAdmin || isProducer(m) || m?.standing === 'co_lead'));

/** Who may read a crew: the Super Admin always; signed-in members approved crews while the switch is on; the member
 *  who asked for a crew sees it while it waits or after it was declined (switch on). */
function maySee(v, on, c, m) {
  if (!c) return false;
  if (v.signedIn && v.superAdmin) return true;
  if (!v.signedIn || !on) return false;
  if (c.status === 'approved') return true;
  return Boolean(m) || c.created_by === v.id;
}

/** A crew a member can act in: it exists, they may see it, it's approved and the switch is on. */
async function openCrew(env, v, key) {
  const on = await crewsOn(env);
  if (!on && !v.superAdmin) refuse(OFF);
  const c = await loadCrew(env, key);
  const m = c ? await membershipOf(env, c.id, v.id) : null;
  if (!maySee(v, on, c, m)) refuse(NOT_HERE);
  if (c.status !== 'approved') refuse('This crew is waiting for approval.');
  return { c, m, on };
}
const needLead = (v, m) => { if (!leads(v, m)) refuse('Only the Producer or a Co-lead can do that.'); };
const needMember = (m, v) => { if (!m && !(v.superAdmin && !v.viewAs)) refuse('Only crew members can do that.'); };
const needActive = (v) => { if (!v.signedIn || v.gone || v.isAi) refuse('Join the Collective to take part in crews.'); };

function roleOrRefuse(r, { producer = false } = {}) {
  const k = clean(r);
  if (!CREW_ROLES.includes(k) || (!producer && k === 'producer')) refuse('Pick a crew role from the list.');
  return k;
}
function standingOrRefuse(s, allowed = STANDINGS) {
  const k = clean(s) || 'member';
  if (!allowed.includes(k)) refuse('Pick member, co-lead or guest.');
  return k;
}
function guestForOrRefuse(standing, g) {
  const t = clean(g);
  if (standing !== 'guest') return '';
  if (chars(t) < 2 || chars(t) > CREW_LIMITS.guestFor) refuse('Say which project or challenge a guest joins for.');
  return t;
}
function cappedText(v, max, label) {
  const t = clean(v);
  if (chars(t) > max) refuse(`Keep the ${label} to ${max} characters.`);
  return t;
}
/** Open roles: each a crew role key, or { crewRole, remoteOk } for a role anyone anywhere can fill. */
function openRolesOrRefuse(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > CREW_LIMITS.openRoles) refuse(`Pick up to ${CREW_LIMITS.openRoles} open roles.`);
  const out = new Map();
  for (const r of list) {
    const role = roleOrRefuse(r && typeof r === 'object' ? r.crewRole : r);
    out.set(role, r && typeof r === 'object' && r.remoteOk === true ? 1 : 0);
  }
  return [...out].map(([role, remote]) => ({ role, remote }));
}
const WORK_MODES = ['in_person', 'remote', 'both'];
function workModeOrRefuse(m, fallback = 'in_person') {
  if (m === undefined || m === null || m === '') return fallback;
  if (!WORK_MODES.includes(m)) refuse('Pick In person, Remote or Both.');
  return m;
}
const openRoleInsert = (env, crewId, r) => env.DB.prepare('insert into crew_open_roles (crew_id, crew_role, remote_ok) values (?1, ?2, ?3)').bind(crewId, r.role, r.remote);
async function newSlug(env, name, table = 'crews', prefix = '') {
  let base = prefix + String(name).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (base.length < 2) base = prefix + 'crew';
  let candidate = base; let n = 1;
  while (['new', 'saved', 'mine', 'approve', 'lab', 'lounge', 'invites', 'requests'].includes(candidate)
    || (await env.DB.prepare(`select 1 from ${table} where slug = ?1 collate nocase`).bind(candidate).first())) {
    n += 1; candidate = `${base}-${n}`;
  }
  return candidate;
}
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const dayOffset = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) / 86400e3);
function dayOrRefuse(d) {
  if (!isDay(d)) refuse('Pick a date.');
  const off = dayOffset(d);
  if (off < -30 || off > 366) refuse('Pick a date within the next year.');
  return d;
}

/** The crew's private group: who belongs to its Room and who moderates it follows the crew (Producer and Co-leads moderate). */
function roomStatements(env, c, pid, m) {
  if (!c.space_id) return [];
  if (!m) {
    return [env.DB.prepare('delete from space_moderators where space_id = ?1 and profile_id = ?2').bind(c.space_id, pid),
      env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(c.space_id, pid)];
  }
  const mod = m.crew_role === 'producer' || m.standing === 'co_lead';
  return [env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(c.space_id, pid, nowIso()),
    mod ? env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(c.space_id, pid)
      : env.DB.prepare('delete from space_moderators where space_id = ?1 and profile_id = ?2').bind(c.space_id, pid)];
}
const notice = (env, to, actorId, c, detail) => notifyStatements(env, to, 'crew', actorId, { detail, link: LINK(c.slug) });
async function leadIds(env, crewId) {
  return (await env.DB.prepare("select profile_id from crew_members where crew_id = ?1 and (crew_role = 'producer' or standing = 'co_lead')").bind(crewId).all()).results.map((r) => r.profile_id);
}

// Reading -------------------------------------------------------------------------------------------------------------

const shortPerson = (p) => (p ? { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) } : null);

/** A place as words to compare: "Elizabeth, New Jersey" and "elizabeth, nj" give the same city and state. */
const STATES = { al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut', de: 'delaware', dc: 'district of columbia',
  fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
  nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming' };
export function placeParts(s) {
  const bits = String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(',').map((x) => x.replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!bits.length) return { city: '', state: '' };
  const st = bits[1] ?? '';
  return { city: bits[0], state: STATES[st] ?? st };
}

const byRoleOrder = (keys) => keys.sort((a, b) => CREW_ROLES.indexOf(a) - CREW_ROLES.indexOf(b));

/** Directory cards for a list of crews: home base, member count, up to six faces, open roles, how much they made together. */
async function cards(env, v, crews) {
  if (!crews.length) return [];
  const ids = crews.map((c) => c.id);
  const demo = v.demo ? 1 : 0;
  const [people, roles, projects, entries, saved, mine] = await Promise.all([
    byIds(env, `select m.crew_id, m.crew_role, m.standing, p.id, p.handle, p.display_name, p.avatar from crew_members m join profiles p on p.id = m.profile_id
      where p.deleted_at is null and p.trashed_at is null and (p.is_demo = 0 or ?1 = 1) and m.crew_id in ({ids}) order by (m.crew_role = 'producer') desc, m.joined_at`, ids, [demo]),
    byIds(env, 'select crew_id, crew_role, remote_ok from crew_open_roles where crew_id in ({ids})', ids),
    byIds(env, 'select crew_id, count(*) as n from crew_projects where crew_id in ({ids}) group by crew_id', ids),
    byIds(env, `select e.crew_id, count(*) as n from challenge_entries e join challenges ch on ch.id = e.challenge_id where e.hidden = 0 and ch.published = 1
      and (julianday(ch.deadline_at) < julianday(?1) or (ch.results_published = 1 and e.award <> '')) and e.crew_id in ({ids}) group by e.crew_id`, ids, [nowIso()]),
    v.signedIn ? byIds(env, 'select crew_id from crew_saves where profile_id = ?1 and crew_id in ({ids})', ids, [v.id]) : [],
    v.signedIn ? byIds(env, 'select crew_id, crew_role, standing from crew_members where profile_id = ?1 and crew_id in ({ids})', ids, [v.id]) : [],
  ]);
  const count = (rows, id) => rows.find((r) => r.crew_id === id)?.n ?? 0;
  const savedSet = new Set(saved.map((r) => r.crew_id));
  return crews.map((c) => {
    const ps = people.filter((p) => p.crew_id === c.id);
    const my = mine.find((r) => r.crew_id === c.id);
    return {
      id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, status: c.status, now_working_on: c.now_working_on, created_at: c.created_at,
      home_base: c.home_base, work_mode: c.work_mode, member_count: ps.length,
      faces: ps.slice(0, 6).map((p) => ({ ...shortPerson(p), crew_role: p.crew_role })),
      open_roles: byRoleOrder(roles.filter((r) => r.crew_id === c.id).map((r) => r.crew_role)),
      remote_roles: byRoleOrder(roles.filter((r) => r.crew_id === c.id && r.remote_ok === 1).map((r) => r.crew_role)),
      work_count: count(projects, c.id) + count(entries, c.id), saved: savedSet.has(c.id),
      my_role: my ? { crew_role: my.crew_role, standing: my.standing } : null,
      ...(v.superAdmin ? { created_by: c.created_by, decision_note: c.decision_note } : c.created_by === v.id ? { decision_note: c.decision_note } : {}),
    };
  });
}

/** GET /crews: approved crews (switch on), plus the reader's own waiting or declined ones. ?status=pending|declined|archived
 *  for the Super Admin; ?saved=1 for the crews the reader saved; ?mine=1 for the crews they belong to; ?remote=1 for crews
 *  that work remotely (or both ways) or have a Remote OK open role; ?near=1 and ?for_me=1 for the two Discover rows. */
async function listCrews({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const on = await crewsOn(env);
  if (!v.signedIn || (!on && !v.superAdmin)) return json([]);
  const status = url.searchParams.get('status');
  let rows;
  if (status && v.superAdmin) {
    if (!['pending', 'approved', 'declined', 'archived'].includes(status)) return json([]);
    rows = (await env.DB.prepare('select * from crews where status = ?1 order by created_at').bind(status).all()).results;
  } else if (url.searchParams.get('saved') === '1') {
    rows = (await env.DB.prepare("select c.* from crew_saves s join crews c on c.id = s.crew_id where s.profile_id = ?1 and c.status = 'approved' order by s.created_at desc").bind(v.id).all()).results;
  } else if (url.searchParams.get('mine') === '1') {
    rows = (await env.DB.prepare(`select c.* from crews c where c.status in ('approved', 'pending', 'declined')
      and (c.id in (select crew_id from crew_members where profile_id = ?1) or c.created_by = ?1) order by c.name`).bind(v.id).all()).results;
  } else if (url.searchParams.get('remote') === '1') {
    rows = (await env.DB.prepare(`select * from crews where status = 'approved' and (work_mode in ('remote', 'both')
      or id in (select crew_id from crew_open_roles where remote_ok = 1)) order by name`).all()).results;
  } else if (url.searchParams.get('for_me') === '1') {
    return json(await crewsLookingFor(env, v));
  } else if (url.searchParams.get('near') === '1') {
    return json(await cards(env, v, await crewsNear(env, v)));
  } else {
    rows = (await env.DB.prepare(`select * from crews where status = 'approved' or ((status = 'pending' or status = 'declined') and created_by = ?1) order by name`).bind(v.id).all()).results;
  }
  return json(await cards(env, v, rows));
}

/** Approved crews based in the reader's city first, then their state, from the city on their profile (never device
 *  location). Nothing when their profile has no city. At most 12. */
async function crewsNear(env, v) {
  const me = await env.DB.prepare('select location from profiles where id = ?1').bind(v.id).first();
  const mine = placeParts(me?.location);
  if (!mine.city) return [];
  const rows = (await env.DB.prepare("select * from crews where status = 'approved' and home_base <> '' and work_mode <> 'remote' order by name").all()).results;
  const scored = rows.map((c) => {
    const p = placeParts(c.home_base);
    return { c, s: p.city === mine.city && (!p.state || !mine.state || p.state === mine.state) ? 2 : mine.state && p.state === mine.state ? 1 : 0 };
  });
  return scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.c);
}

/** Approved crews with an open role that fits one of the reader's member roles (or a skill they typed), leaving out
 *  crews they're in or have a request with. Crews near them (by the city on their profile) come first. At most 12. */
async function crewsLookingFor(env, v) {
  const [me, roleRows] = await Promise.all([
    env.DB.prepare('select location, skills from profiles where id = ?1').bind(v.id).first(),
    env.DB.prepare('select role_id from profile_roles where profile_id = ?1').bind(v.id).all(),
  ]);
  const mine = new Set(roleRows.results.map((r) => r.role_id));
  const skills = (parse(me?.skills) ?? []).map((x) => String(x).toLowerCase());
  const fits = new Set(CREW_ROLES.filter((k) => PROFILE_ROLES_FOR[k].some((r) => mine.has(r)) || skills.some((x) => x.includes(ROLE_WORDS[k]))));
  if (!fits.size) return [];
  const open = (await env.DB.prepare(`select o.crew_id, o.crew_role, o.remote_ok from crew_open_roles o join crews c on c.id = o.crew_id where c.status = 'approved'
    and o.crew_id not in (select crew_id from crew_members where profile_id = ?1) and o.crew_id not in (select crew_id from crew_requests where profile_id = ?1 and status = 'waiting')`).bind(v.id).all()).results;
  const matched = new Map();
  const remoteRole = new Set();
  for (const r of open) if (fits.has(r.crew_role)) { matched.set(r.crew_id, [...(matched.get(r.crew_id) ?? []), r.crew_role]); if (r.remote_ok === 1) remoteRole.add(r.crew_id); }
  if (!matched.size) return [];
  const crews = await byIds(env, 'select * from crews where id in ({ids})', [...matched.keys()]);
  const here = placeParts(me?.location);
  // Nearby crews first; a crew that works remotely, or wants a matched role filled from anywhere, reaches everyone.
  const near = (c) => { if (c.work_mode === 'remote') return 0; const p = placeParts(c.home_base); return !here.city ? 0 : p.city === here.city ? 2 : here.state && p.state === here.state ? 1 : 0; };
  crews.sort((a, b) => near(b) - near(a) || a.name.localeCompare(b.name));
  const out = await cards(env, v, crews.slice(0, 12));
  return out.map((c) => ({ ...c, matched_roles: byRoleOrder(matched.get(c.id)), remote: c.work_mode !== 'in_person' || remoteRole.has(c.id) }));
}

/** GET /crews/:key: the crew page. Members and their crew roles, open roles and what the crew made together for anyone
 *  who may see the crew; gear, the crew area, the calendar and the group for crew members; requests for the leads. */
async function getCrew({ env, actor, params, url }) {
  const v = await viewerOf(env, actor);
  const on = await crewsOn(env);
  const c = await loadCrew(env, params.key);
  const m = c && v.signedIn ? await membershipOf(env, c.id, v.id) : null;
  if (!maySee(v, on, c, m)) return json(null);
  const [card] = await cards(env, v, [c]);
  const demo = v.demo ? 1 : 0;
  const rows = (await env.DB.prepare(`select m.crew_role, m.standing, m.guest_for, m.joined_at, p.* from crew_members m join profiles p on p.id = m.profile_id
    where m.crew_id = ?1 and p.deleted_at is null and p.trashed_at is null and (p.is_demo = 0 or ?2 = 1) order by m.joined_at`).bind(c.id, demo).all()).results;
  const roles = await byIds(env, 'select profile_id, role_id, rank, display_label from profile_roles where profile_id in ({ids}) order by rank', rows.map((p) => p.id));
  const rolesById = new Map(rows.map((p) => [p.id, roles.filter((r) => r.profile_id === p.id).map(({ profile_id: _x, ...r }) => r)]));
  const memberRows = await memberCards(env, actor, rows, rolesById);
  const members = memberRows.map((card2, i) => ({ card: card2, crew_role: rows[i].crew_role, standing: rows[i].standing, guest_for: rows[i].guest_for, joined_at: rows[i].joined_at }));
  // Projects follow the Projects read rules (private Rooms, reports, the switch); entries follow the challenge rules:
  // the crew (and the Super Admin) see theirs at once, everyone else after the deadline or once it won an award.
  const [pctx, challengesOn] = await Promise.all([projectCtx(env, v), env.DB.prepare("select enabled from community_modules where id = 'challenges'").first()]);
  const crewSide = Boolean(m) || (v.superAdmin && !v.viewAs) ? 1 : 0;
  const [projects, entries] = await Promise.all([
    env.DB.prepare(`select p.id, p.title, p.kind, p.stage, p.still, p.created_at from crew_projects cp join projects p on p.id = cp.project_id
      where cp.crew_id = ?2 and ${projectSql(v, pctx, 'p')} order by cp.added_at desc`).bind(v.id, c.id).all(),
    (challengesOn?.enabled ?? 0) === 1 || v.superAdmin ? env.DB.prepare(`select e.id, e.title, e.award, e.placement, e.created_at, ch.id as challenge_id, ch.slug as challenge_slug, ch.title as challenge_title, ch.results_published
      from challenge_entries e join challenges ch on ch.id = e.challenge_id where e.crew_id = ?1 and e.hidden = 0 and ch.published = 1 and (ch.is_demo = 0 or ?2 = 1)
      and (?3 = 1 or julianday(ch.deadline_at) < julianday(?4) or (ch.results_published = 1 and e.award <> '')) order by e.created_at desc`).bind(c.id, demo, crewSide, nowIso()).all() : { results: [] },
  ]);
  const isLead = leads(v, m);
  const inside = Boolean(m) || (v.superAdmin && !v.viewAs);
  const out = {
    ...card, about: c.about, space_slug: null,
    members, projects: projects.results.map((p) => ({ id: p.id, title: p.title, kind: p.kind, stage: p.stage, still: parse(p.still), created_at: p.created_at })),
    entries: entries.results.map((e) => ({ id: e.id, title: e.title, created_at: e.created_at, challenge: { id: e.challenge_id, slug: e.challenge_slug, title: e.challenge_title },
      award: e.results_published === 1 ? e.award : '', placement: e.results_published === 1 ? e.placement : null })),
    viewer: { member: Boolean(m), lead: isLead, producer: isProducer(m), crew_role: m?.crew_role ?? null, standing: m?.standing ?? null, request: null },
  };
  if (v.signedIn && !m) {
    const r = await env.DB.prepare("select id, kind, crew_role, standing, guest_for, status from crew_requests where crew_id = ?1 and profile_id = ?2 and status = 'waiting'").bind(c.id, v.id).first();
    out.viewer.request = r ?? null;
  }
  if (inside) {
    const from = isDay(url.searchParams.get('from')) ? url.searchParams.get('from') : new Date().toISOString().slice(0, 10);
    const to = new Date(Date.parse(from + 'T00:00:00Z') + 13 * 86400e3).toISOString().slice(0, 10);
    const [gear, area, avail, shoots, space] = await Promise.all([
      env.DB.prepare('select * from crew_gear where crew_id = ?1 order by created_at').bind(c.id).all(),
      env.DB.prepare('select * from crew_area_items where crew_id = ?1 order by kind, created_at').bind(c.id).all(),
      env.DB.prepare('select profile_id, day, status from crew_availability where crew_id = ?1 and day between ?2 and ?3').bind(c.id, from, to).all(),
      env.DB.prepare('select day, note from crew_shoot_days where crew_id = ?1 and day between ?2 and ?3 order by day').bind(c.id, from, to).all(),
      c.space_id ? env.DB.prepare('select slug from spaces where id = ?1 and trashed_at is null').bind(c.space_id).first() : null,
    ]);
    const peopleIds = [...gear.results.flatMap((g) => [g.owner_id, g.out_to]), ...area.results.map((a) => a.added_by)].filter(Boolean);
    const ppl = new Map((await byIds(env, 'select id, handle, display_name, avatar from profiles where id in ({ids})', [...new Set(peopleIds)])).map((p) => [p.id, shortPerson(p)]));
    out.space_slug = space?.slug ?? null;
    out.gear = gear.results.map((g) => ({ id: g.id, item: g.item, notes: g.notes, owner: ppl.get(g.owner_id) ?? null, out_to: g.out_to ? ppl.get(g.out_to) ?? null : null, out_for: g.out_for, out_at: g.out_at,
      can_edit: isLead || g.owner_id === v.id, can_sign_in: Boolean(g.out_to) && (isLead || g.owner_id === v.id || g.out_to === v.id) }));
    out.area = area.results.map((a) => ({ id: a.id, kind: a.kind, name: a.name, notes: a.notes, added_by: ppl.get(a.added_by) ?? null, can_remove: isLead || a.added_by === v.id }));
    out.calendar = { from, to, days: avail.results, shoot_days: shoots.results };
  }
  if (isLead) {
    const reqs = (await env.DB.prepare(`select r.*, p.handle, p.display_name, p.avatar from crew_requests r join profiles p on p.id = r.profile_id
      where r.crew_id = ?1 and r.status = 'waiting' and p.deleted_at is null order by r.created_at`).bind(c.id).all()).results;
    out.requests = reqs.map((r) => ({ id: r.id, kind: r.kind, crew_role: r.crew_role, standing: r.standing, guest_for: r.guest_for, message: r.message, created_at: r.created_at,
      person: shortPerson({ id: r.profile_id, handle: r.handle, display_name: r.display_name, avatar: r.avatar }) }));
  }
  return json(out);
}

/** GET /crew-invites: the reader's waiting invites, for their Crews page. */
async function myInvites({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await crewsOn(env))) return json([]);
  const rows = (await env.DB.prepare(`select r.id, r.crew_role, r.standing, r.guest_for, r.message, r.created_at, c.slug, c.name from crew_requests r join crews c on c.id = r.crew_id
    where r.profile_id = ?1 and r.kind = 'invite' and r.status = 'waiting' and c.status = 'approved' order by r.created_at desc`).bind(v.id).all()).results;
  return json(rows.map((r) => ({ id: r.id, crew_role: r.crew_role, standing: r.standing, guest_for: r.guest_for, message: r.message, created_at: r.created_at, crew: { slug: r.slug, name: r.name } })));
}

// Starting a crew and the Super Admin's approval ---------------------------------------------------------------------

async function createCrew({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    needActive(v);
    if (!(await crewsOn(env)) && !v.superAdmin) refuse(OFF);
    const name = clean(d.name);
    if (chars(name) < 2 || chars(name) > CREW_LIMITS.name) refuse(`Give the crew a name of 2 to ${CREW_LIMITS.name} characters.`);
    const tagline = cappedText(d.tagline, CREW_LIMITS.tagline, 'tagline');
    const about = cappedText(d.about, CREW_LIMITS.about, 'about');
    const homeBase = cappedText(d.homeBase, CREW_LIMITS.homeBase, 'home base');
    const workMode = workModeOrRefuse(d.workMode);
    const open = openRolesOrRefuse(d.openRoles);
    if (await env.DB.prepare("select 1 from crews where lower(name) = lower(?1) and status in ('pending', 'approved')").bind(name).first()) refuse('A crew with that name already exists.');
    const waiting = await env.DB.prepare("select count(*) as n from crews where created_by = ?1 and status = 'pending'").bind(v.id).first();
    if (waiting.n >= CREW_LIMITS.pending) refuse(`You have ${CREW_LIMITS.pending} crews waiting for approval already.`);
    const invites = Array.isArray(d.invites) ? d.invites : [];
    if (invites.length > 20) refuse('Invite up to 20 people at first.');
    const inv = [];
    for (const i of invites) {
      if (!isId(i?.profileId) || i.profileId === v.id) refuse('Pick the people to invite from the list.');
      const p = await env.DB.prepare('select id, is_ai, is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(i.profileId).first();
      if (!p || (p.is_ai === 1 && p.is_demo !== 1)) refuse('Pick the people to invite from the list.');
      const standing = standingOrRefuse(i.standing);
      inv.push({ pid: p.id, role: roleOrRefuse(i.crewRole), standing, guestFor: guestForOrRefuse(standing, i.guestFor) });
    }
    if (new Set(inv.map((i) => i.pid)).size !== inv.length) refuse('Invite each person once.');
    const id = crypto.randomUUID();
    const slug = await newSlug(env, name);
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('insert into crews (id, slug, name, tagline, about, home_base, work_mode, status, created_by, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?9, \'pending\', ?7, ?8, ?8)')
        .bind(id, slug, name, tagline, about, homeBase, v.id, now, workMode),
      env.DB.prepare("insert into crew_members (crew_id, profile_id, crew_role, standing, joined_at) values (?1, ?2, 'producer', 'member', ?3)").bind(id, v.id, now),
      ...open.map((r) => openRoleInsert(env, id, r)),
      ...inv.map((i) => env.DB.prepare("insert into crew_requests (id, crew_id, profile_id, kind, crew_role, standing, guest_for, created_by, created_at) values (?1, ?2, ?3, 'invite', ?4, ?5, ?6, ?7, ?8)")
        .bind(crypto.randomUUID(), id, i.pid, i.role, i.standing, i.guestFor, v.id, now)),
      auditStatement(env, v.id, 'crew', `Asked to start the crew ${name}`, { kind: 'crew', target: id, after: { name } }),
    ]);
    return json({ id, slug, status: 'pending' });
  });
}

/** The Super Admin approves or declines a waiting crew, or archives (hides) an approved one. Approving makes the crew's
 *  private group and sends the invites made when the crew was asked for. */
async function decideCrew({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const c = await loadCrew(env, params.key);
    if (!c) refuse(NOT_HERE);
    const decision = clean(d.decision);
    const note = cappedText(d.note, CREW_LIMITS.note, 'note');
    const now = nowIso();
    if (decision === 'archived') {
      if (c.status !== 'approved') refuse('Only an approved crew can be archived.');
      await env.DB.batch([env.DB.prepare("update crews set status = 'archived', decided_by = ?2, decided_at = ?3, updated_at = ?3 where id = ?1").bind(c.id, v.id, now),
        auditStatement(env, v.id, 'crew', `Archived the crew ${c.name}`, { kind: 'crew', target: c.id })]);
      return json({ status: 'archived' });
    }
    if (decision === 'restored') {
      if (c.status !== 'archived') refuse('Only an archived crew can be brought back.');
      await env.DB.batch([env.DB.prepare("update crews set status = 'approved', updated_at = ?2 where id = ?1").bind(c.id, now),
        auditStatement(env, v.id, 'crew', `Brought back the crew ${c.name}`, { kind: 'crew', target: c.id })]);
      return json({ status: 'approved' });
    }
    if (!['approved', 'declined'].includes(decision)) refuse('Approve or decline the crew.');
    if (c.status !== 'pending') refuse('This crew has been decided already.');
    if (decision === 'declined') {
      await env.DB.batch([
        env.DB.prepare("update crews set status = 'declined', decision_note = ?2, decided_by = ?3, decided_at = ?4, updated_at = ?4 where id = ?1").bind(c.id, note, v.id, now),
        env.DB.prepare("update crew_requests set status = 'withdrawn', decided_at = ?2 where crew_id = ?1 and status = 'waiting'").bind(c.id, now),
        ...notice(env, c.created_by, v.id, c, 'declined'),
        auditStatement(env, v.id, 'crew', `Declined the crew ${c.name}`, { kind: 'crew', target: c.id, after: { note } }),
      ]);
      return json({ status: 'declined' });
    }
    const spaceId = crypto.randomUUID();
    const spaceSlug = await newSlug(env, c.name, 'spaces', 'crew-');
    const members = (await env.DB.prepare('select * from crew_members where crew_id = ?1').bind(c.id).all()).results;
    const invitees = (await env.DB.prepare("select profile_id from crew_requests where crew_id = ?1 and kind = 'invite' and status = 'waiting'").bind(c.id).all()).results;
    const withRoom = { ...c, space_id: spaceId, status: 'approved' };
    await env.DB.batch([
      env.DB.prepare("insert into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_by, created_at, crew_id) values (?1, ?2, ?3, ?4, ?5, 'private', 'group', '[]', ?6, ?7, ?8)")
        .bind(spaceId, spaceSlug, `${c.name}`.slice(0, 80), 'Crew group', `The private group for the crew ${c.name}.`.slice(0, 500), c.created_by, now, c.id),
      env.DB.prepare("update crews set status = 'approved', decision_note = ?2, decided_by = ?3, decided_at = ?4, updated_at = ?4, space_id = ?5 where id = ?1").bind(c.id, note, v.id, now, spaceId),
      ...members.flatMap((m) => roomStatements(env, withRoom, m.profile_id, m)),
      ...notice(env, c.created_by, v.id, c, 'approved'),
      ...invitees.flatMap((r) => notice(env, r.profile_id, c.created_by, c, 'invite')),
      auditStatement(env, v.id, 'crew', `Approved the crew ${c.name}`, { kind: 'crew', target: c.id, after: { note } }),
    ]);
    return json({ status: 'approved', space_slug: spaceSlug });
  });
}

/** The Producer or a Co-lead changes the crew's name, words, home base, what it's working on and its open roles. */
async function editCrew({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    needLead(v, m);
    const name = d.name === undefined ? c.name : clean(d.name);
    if (chars(name) < 2 || chars(name) > CREW_LIMITS.name) refuse(`Give the crew a name of 2 to ${CREW_LIMITS.name} characters.`);
    if (name.toLowerCase() !== c.name.toLowerCase() && await env.DB.prepare("select 1 from crews where lower(name) = lower(?1) and status in ('pending', 'approved') and id <> ?2").bind(name, c.id).first()) refuse('A crew with that name already exists.');
    const tagline = d.tagline === undefined ? c.tagline : cappedText(d.tagline, CREW_LIMITS.tagline, 'tagline');
    const about = d.about === undefined ? c.about : cappedText(d.about, CREW_LIMITS.about, 'about');
    const now2 = d.nowWorkingOn === undefined ? c.now_working_on : cappedText(d.nowWorkingOn, CREW_LIMITS.nowWorkingOn, 'line about what the crew is working on');
    const homeBase = d.homeBase === undefined ? c.home_base : cappedText(d.homeBase, CREW_LIMITS.homeBase, 'home base');
    const workMode = workModeOrRefuse(d.workMode, c.work_mode);
    const open = d.openRoles === undefined ? null : openRolesOrRefuse(d.openRoles);
    await env.DB.batch([
      env.DB.prepare('update crews set name = ?2, tagline = ?3, about = ?4, now_working_on = ?5, home_base = ?6, work_mode = ?8, updated_at = ?7 where id = ?1').bind(c.id, name, tagline, about, now2, homeBase, nowIso(), workMode),
      ...(c.space_id && name !== c.name ? [env.DB.prepare('update spaces set name = ?2 where id = ?1 and crew_id = ?3').bind(c.space_id, name.slice(0, 80), c.id)] : []),
      ...(open ? [env.DB.prepare('delete from crew_open_roles where crew_id = ?1').bind(c.id), ...open.map((r) => openRoleInsert(env, c.id, r))] : []),
      auditStatement(env, v.id, 'crew', `Edited the crew ${name}`, { kind: 'crew', target: c.id, before: { name: c.name }, after: { name } }),
    ]);
    return json(true);
  });
}

// Joining: requests, invites, roles and leaving ----------------------------------------------------------------------

async function askToJoin({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    needActive(v);
    const { c, m } = await openCrew(env, v, params.key);
    if (m) refuse("You're in this crew already.");
    if (await env.DB.prepare("select 1 from crew_requests where crew_id = ?1 and profile_id = ?2 and status = 'waiting'").bind(c.id, v.id).first()) refuse('You have a request or invite waiting for this crew already.');
    const role = roleOrRefuse(d.crewRole);
    const standing = standingOrRefuse(d.standing, ['member', 'guest']);
    const guestFor = guestForOrRefuse(standing, d.guestFor);
    const message = cappedText(d.message, CREW_LIMITS.message, 'message');
    const id = crypto.randomUUID();
    const leaders = await leadIds(env, c.id);
    await env.DB.batch([
      env.DB.prepare("insert into crew_requests (id, crew_id, profile_id, kind, crew_role, standing, guest_for, message, created_by, created_at) values (?1, ?2, ?3, 'join', ?4, ?5, ?6, ?7, ?3, ?8)")
        .bind(id, c.id, v.id, role, standing, guestFor, message, nowIso()),
      ...leaders.flatMap((to) => notice(env, to, v.id, c, 'request')),
    ]);
    return json(id);
  });
}

async function invite({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    needLead(v, m);
    const p = isId(d.profileId) ? await env.DB.prepare('select id, is_ai, is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(d.profileId).first() : null;
    if (!p || (p.is_ai === 1 && p.is_demo !== 1)) refuse('Pick a member to invite.');
    if (await membershipOf(env, c.id, p.id)) refuse("They're in this crew already.");
    if (await env.DB.prepare("select 1 from crew_requests where crew_id = ?1 and profile_id = ?2 and status = 'waiting'").bind(c.id, p.id).first()) refuse('They have a request or invite waiting for this crew already.');
    const role = roleOrRefuse(d.crewRole);
    const standing = standingOrRefuse(d.standing);
    // Co-leads are the Producer's to name (Code check M1), as with changing or removing one.
    if (standing === 'co_lead' && !isProducer(m) && !(v.superAdmin && !v.viewAs)) refuse('Only the Producer can make someone a Co-lead.');
    const guestFor = guestForOrRefuse(standing, d.guestFor);
    const message = cappedText(d.message, CREW_LIMITS.message, 'message');
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("insert into crew_requests (id, crew_id, profile_id, kind, crew_role, standing, guest_for, message, created_by, created_at) values (?1, ?2, ?3, 'invite', ?4, ?5, ?6, ?7, ?8, ?9)")
        .bind(id, c.id, p.id, role, standing, guestFor, message, v.id, nowIso()),
      ...notice(env, p.id, v.id, c, 'invite'),
    ]);
    return json(id);
  });
}

/** Answer a request: a join request is the leads' to answer; an invite is the invited member's. Withdraw: the person who
 *  asked (a join request) or a lead (an invite). */
async function answerRequest({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const r = isId(params.id) ? await env.DB.prepare('select * from crew_requests where id = ?1').bind(params.id).first() : null;
    if (!r || r.status !== 'waiting') refuse('That request has been answered already.');
    const { c, m } = await openCrew(env, v, r.crew_id);
    const decision = clean(d.decision);
    const now = nowIso();
    if (decision === 'withdrawn') {
      const mine = r.kind === 'join' ? r.profile_id === v.id : leads(v, m);
      if (!mine) refuse("You can't withdraw that.");
      await env.DB.prepare("update crew_requests set status = 'withdrawn', decided_by = ?2, decided_at = ?3 where id = ?1 and status = 'waiting'").bind(r.id, v.id, now).run();
      return json(true);
    }
    if (!['accepted', 'declined'].includes(decision)) refuse('Accept or decline.');
    const mayAnswer = r.kind === 'join' ? leads(v, m) : r.profile_id === v.id;
    if (!mayAnswer) refuse(r.kind === 'join' ? 'Only the Producer or a Co-lead can answer join requests.' : 'Only the person invited can answer an invite.');
    if (decision === 'declined') {
      await env.DB.batch([
        env.DB.prepare("update crew_requests set status = 'declined', decided_by = ?2, decided_at = ?3 where id = ?1 and status = 'waiting'").bind(r.id, v.id, now),
        ...(r.kind === 'join' ? notice(env, r.profile_id, v.id, c, 'request_declined') : []),
      ]);
      return json(true);
    }
    if (r.kind === 'invite') needActive(v);
    if (await membershipOf(env, c.id, r.profile_id)) refuse("They're in this crew already.");
    const row = { crew_role: r.crew_role, standing: r.standing };
    const leaders = r.kind === 'invite' ? await leadIds(env, c.id) : [];
    await env.DB.batch([
      env.DB.prepare("update crew_requests set status = 'accepted', decided_by = ?2, decided_at = ?3 where id = ?1 and status = 'waiting'").bind(r.id, v.id, now),
      env.DB.prepare('insert into crew_members (crew_id, profile_id, crew_role, standing, guest_for, joined_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(c.id, r.profile_id, r.crew_role, r.standing, r.guest_for, now),
      env.DB.prepare('delete from crew_open_roles where crew_id = ?1 and crew_role = ?2').bind(c.id, r.crew_role),
      ...roomStatements(env, c, r.profile_id, row),
      ...(r.kind === 'join' ? notice(env, r.profile_id, v.id, c, 'request_accepted') : leaders.flatMap((to) => notice(env, to, v.id, c, 'invite_accepted'))),
      auditStatement(env, v.id, 'crew', `${r.kind === 'join' ? 'Accepted a join request for' : 'Joined'} the crew ${c.name}`, { kind: 'crew', target: c.id }),
    ]);
    return json(true);
  });
}

/** The Producer or a Co-lead changes a member's crew role or standing. The Producer's row only changes by handing over. */
async function setMemberRole({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    needLead(v, m);
    const t = isId(params.pid) ? await membershipOf(env, c.id, params.pid) : null;
    if (!t) refuse("They're not in this crew.");
    if (isProducer(t)) refuse('The Producer changes by handing the crew over.');
    const role = d.crewRole === undefined ? t.crew_role : roleOrRefuse(d.crewRole);
    const standing = d.standing === undefined ? t.standing : standingOrRefuse(d.standing);
    // Co-leads are the Producer's to name and take back, as with removing one (removeMember).
    if ((t.standing === 'co_lead' || standing === 'co_lead') && standing !== t.standing && !isProducer(m) && !(v.superAdmin && !v.viewAs)) refuse('Only the Producer can make or unmake a Co-lead.');
    const guestFor = guestForOrRefuse(standing, d.guestFor === undefined ? t.guest_for : d.guestFor);
    const row = { crew_role: role, standing };
    await env.DB.batch([
      env.DB.prepare('update crew_members set crew_role = ?3, standing = ?4, guest_for = ?5 where crew_id = ?1 and profile_id = ?2').bind(c.id, t.profile_id, role, standing, guestFor),
      ...roomStatements(env, c, t.profile_id, row),
      auditStatement(env, v.id, 'crew', `Changed a member's crew role in ${c.name}`, { kind: 'crew', target: c.id, before: { role: t.crew_role, standing: t.standing }, after: { role, standing } }),
    ]);
    return json(true);
  });
}

/** The Producer (or the Super Admin) hands the crew to another member. The old Producer stays as a Co-lead in the role
 *  they pick. */
async function handOver({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    if (!isProducer(m) && !(v.superAdmin && !v.viewAs)) refuse('Only the Producer can hand the crew over.');
    const to = isId(d.profileId) ? await membershipOf(env, c.id, d.profileId) : null;
    if (!to || isProducer(to)) refuse('Pick a crew member to hand the crew to.');
    if (!(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null and is_ai = 0').bind(to.profile_id).first())) refuse('Pick a crew member to hand the crew to.');
    const old = (await env.DB.prepare("select * from crew_members where crew_id = ?1 and crew_role = 'producer'").bind(c.id).first());
    const oldRole = roleOrRefuse(d.oldProducerRole ?? 'director');
    await env.DB.batch([
      ...(old ? [env.DB.prepare("update crew_members set crew_role = ?3, standing = 'co_lead', guest_for = '' where crew_id = ?1 and profile_id = ?2").bind(c.id, old.profile_id, oldRole)] : []),
      env.DB.prepare("update crew_members set crew_role = 'producer', standing = 'member', guest_for = '' where crew_id = ?1 and profile_id = ?2").bind(c.id, to.profile_id),
      ...(old ? roomStatements(env, c, old.profile_id, { crew_role: oldRole, standing: 'co_lead' }) : []),
      ...roomStatements(env, c, to.profile_id, { crew_role: 'producer', standing: 'member' }),
      ...notice(env, to.profile_id, v.id, c, 'producer'),
      auditStatement(env, v.id, 'crew', `Handed the crew ${c.name} to a new Producer`, { kind: 'crew', target: c.id, after: { producer: to.profile_id } }),
    ]);
    return json(true);
  });
}

/** Leave a crew, or (the Producer or a Co-lead) take a member out. The Producer hands the crew over before leaving. */
async function removeMember({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    const t = isId(params.pid) ? await membershipOf(env, c.id, params.pid) : null;
    if (!t) refuse("They're not in this crew.");
    const self = t.profile_id === v.id;
    if (!self) needLead(v, m);
    if (isProducer(t)) refuse(self ? 'Hand the crew to another member before you leave.' : "The Producer can't be taken out of the crew.");
    if (!self && t.standing === 'co_lead' && !isProducer(m) && !(v.superAdmin && !v.viewAs)) refuse('Only the Producer can take a Co-lead out.');
    await env.DB.batch([
      env.DB.prepare('delete from crew_members where crew_id = ?1 and profile_id = ?2').bind(c.id, t.profile_id),
      env.DB.prepare('update crew_gear set out_to = null, out_for = \'\', out_at = null where crew_id = ?1 and out_to = ?2').bind(c.id, t.profile_id),
      env.DB.prepare('delete from crew_gear where crew_id = ?1 and owner_id = ?2').bind(c.id, t.profile_id),
      env.DB.prepare('delete from crew_availability where crew_id = ?1 and profile_id = ?2').bind(c.id, t.profile_id),
      ...roomStatements(env, c, t.profile_id, null),
      auditStatement(env, v.id, 'crew', self ? `Left the crew ${c.name}` : `Took a member out of the crew ${c.name}`, { kind: 'crew', target: c.id, after: { member: t.profile_id } }),
    ]);
    return json(true);
  });
}

// Gear and sign-out --------------------------------------------------------------------------------------------------

async function addGear({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    if (!m) refuse('Only crew members can offer gear to the crew.');
    const item = clean(d.item);
    if (chars(item) < 1 || chars(item) > CREW_LIMITS.item) refuse(`Name the gear in up to ${CREW_LIMITS.item} characters.`);
    const notes = cappedText(d.notes, CREW_LIMITS.notes, 'notes');
    const n = await env.DB.prepare('select count(*) as n from crew_gear where crew_id = ?1 and owner_id = ?2').bind(c.id, v.id).first();
    if (n.n >= CREW_LIMITS.gear) refuse(`List up to ${CREW_LIMITS.gear} pieces of gear for one crew.`);
    const id = crypto.randomUUID();
    await env.DB.prepare('insert into crew_gear (id, crew_id, owner_id, item, notes, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, c.id, v.id, item, notes, nowIso()).run();
    return json(id);
  });
}

async function changeGear({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const g = isId(params.id) ? await env.DB.prepare('select * from crew_gear where id = ?1').bind(params.id).first() : null;
    if (!g) refuse("That gear isn't listed any more.");
    const { m } = await openCrew(env, v, g.crew_id);
    needMember(m, v);
    const action = clean(d.action);
    if (action === 'remove') {
      if (!(leads(v, m) || g.owner_id === v.id)) refuse('Only whoever offered the gear, the Producer or a Co-lead can take it off the list.');
      await env.DB.prepare('delete from crew_gear where id = ?1').bind(g.id).run();
    } else if (action === 'sign_out') {
      if (!m) refuse('Only crew members can sign gear out.');
      if (g.out_to) refuse('Someone has that signed out already.');
      const forWhat = cappedText(d.outFor, CREW_LIMITS.guestFor, 'project or challenge');
      if (chars(forWhat) < 2) refuse('Say which project or challenge the gear is for.');
      await env.DB.prepare('update crew_gear set out_to = ?2, out_for = ?3, out_at = ?4 where id = ?1 and out_to is null').bind(g.id, v.id, forWhat, nowIso()).run();
    } else if (action === 'sign_in') {
      if (!g.out_to) refuse("That gear isn't signed out.");
      if (!(leads(v, m) || g.owner_id === v.id || g.out_to === v.id)) refuse('Only whoever has it, its owner, the Producer or a Co-lead can sign it back in.');
      await env.DB.prepare("update crew_gear set out_to = null, out_for = '', out_at = null where id = ?1").bind(g.id).run();
    } else if (action === 'edit') {
      if (!ownsOrSuperAdmin(v, g.owner_id)) refuse('Only whoever offered the gear can change it.');
      const item = clean(d.item);
      if (chars(item) < 1 || chars(item) > CREW_LIMITS.item) refuse(`Name the gear in up to ${CREW_LIMITS.item} characters.`);
      const notes = cappedText(d.notes, CREW_LIMITS.notes, 'notes');
      await env.DB.batch([
        env.DB.prepare('update crew_gear set item = ?2, notes = ?3 where id = ?1').bind(g.id, item, notes),
        // SA-001: the Super Admin changing gear someone else offered is logged.
        othersContentAudit(env, v.id, g.owner_id, 'crew', 'Edited gear a crew member offered', { kind: 'crew', target: g.crew_id ?? null,
          before: { item: g.item, notes: g.notes ?? '' }, after: { item, notes } }),
      ].filter(Boolean));
    } else refuse('Pick what to do with the gear.');
    return json(true);
  });
}

// The crew area --------------------------------------------------------------------------------------------------------

async function addAreaItem({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    if (!m && !superAdminPasses(v)) refuse('Only crew members can add to the crew area.');
    const kind = clean(d.kind);
    if (!['location', 'resource', 'prop'].includes(kind)) refuse('Pick location, resource or prop.');
    const name = clean(d.name);
    if (chars(name) < 1 || chars(name) > CREW_LIMITS.item) refuse(`Name it in up to ${CREW_LIMITS.item} characters.`);
    const notes = cappedText(d.notes, CREW_LIMITS.notes, 'notes');
    const n = await env.DB.prepare('select count(*) as n from crew_area_items where crew_id = ?1 and kind = ?2').bind(c.id, kind).first();
    if (n.n >= CREW_LIMITS.area) refuse(`Keep up to ${CREW_LIMITS.area} of each kind in the crew area.`);
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('insert into crew_area_items (id, crew_id, kind, name, notes, added_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, c.id, kind, name, notes, v.id, nowIso()),
      // SA-001: the Super Admin adding to a crew they aren't in is logged.
      m ? null : auditStatement(env, v.id, 'crew', `Added to the crew area of ${c.name}`, { kind: 'crew', target: c.id, after: { kind, name } }),
    ].filter(Boolean));
    return json(id);
  });
}

async function removeAreaItem({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const a = isId(params.id) ? await env.DB.prepare('select * from crew_area_items where id = ?1').bind(params.id).first() : null;
    if (!a) refuse("That isn't in the crew area any more.");
    const { m } = await openCrew(env, v, a.crew_id);
    if (!(leads(v, m) || (m && a.added_by === v.id))) refuse('Only whoever added it, the Producer or a Co-lead can take it out.');
    await env.DB.batch([
      env.DB.prepare('delete from crew_area_items where id = ?1').bind(a.id),
      // SA-001: the Super Admin (as a lead) taking out something another member added is logged.
      superAdminPasses(v) ? othersContentAudit(env, v.id, a.added_by, 'crew', 'Took an item out of a crew area', { kind: 'crew', target: a.crew_id, before: { kind: a.kind, name: a.name } }) : null,
    ].filter(Boolean));
    return json(true);
  });
}

// The shared calendar --------------------------------------------------------------------------------------------------

async function setAvailability({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    if (!m) refuse('Only crew members mark their days.');
    const day = dayOrRefuse(d.day);
    const status = d.status === null || d.status === '' ? null : clean(d.status);
    if (status !== null && !['free', 'busy'].includes(status)) refuse('Mark the day free or busy.');
    await (status === null
      ? env.DB.prepare('delete from crew_availability where crew_id = ?1 and profile_id = ?2 and day = ?3').bind(c.id, v.id, day)
      : env.DB.prepare('insert into crew_availability (crew_id, profile_id, day, status) values (?1, ?2, ?3, ?4) on conflict (crew_id, profile_id, day) do update set status = excluded.status').bind(c.id, v.id, day, status)).run();
    return json(true);
  });
}

async function setShootDay({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    needLead(v, m);
    const day = dayOrRefuse(d.day);
    if (d.on === false) {
      await env.DB.prepare('delete from crew_shoot_days where crew_id = ?1 and day = ?2').bind(c.id, day).run();
      return json(true);
    }
    const note = cappedText(d.note, CREW_LIMITS.guestFor, 'note');
    await env.DB.prepare('insert into crew_shoot_days (crew_id, day, note, created_by) values (?1, ?2, ?3, ?4) on conflict (crew_id, day) do update set note = excluded.note').bind(c.id, day, note, v.id).run();
    return json(true);
  });
}

// Projects and saving --------------------------------------------------------------------------------------------------

/** Link a project to the crew's page (or take the link off). Projects stay in Projects. The lead must own the project or
 *  be on it. */
async function linkProject({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c, m } = await openCrew(env, v, params.key);
    needLead(v, m);
    if (!isId(d.projectId)) refuse('Pick a project.');
    if (d.on === false) {
      await env.DB.prepare('delete from crew_projects where crew_id = ?1 and project_id = ?2').bind(c.id, d.projectId).run();
      return json(true);
    }
    const p = await env.DB.prepare('select id, owner_id, space_id from projects where id = ?1 and trashed_at is null').bind(d.projectId).first();
    if (!p) refuse("That project isn't here.");
    if (p.space_id && await env.DB.prepare("select 1 from spaces where id = ?1 and visibility = 'private'").bind(p.space_id).first()) refuse('Projects in a private Room stay in that Room.');
    const onIt = p.owner_id === v.id || (v.superAdmin && !v.viewAs) || Boolean(await env.DB.prepare('select 1 from project_members where project_id = ?1 and profile_id = ?2').bind(p.id, v.id).first());
    if (!onIt) refuse('Link a project you own or work on.');
    await env.DB.prepare('insert or ignore into crew_projects (crew_id, project_id, added_by, added_at) values (?1, ?2, ?3, ?4)').bind(c.id, p.id, v.id, nowIso()).run();
    return json(true);
  });
}

/** GET /crews/:key/my-projects: projects the reader owns or works on, to link to the crew. */
async function myProjects({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const rows = (await env.DB.prepare(`select id, title from projects where trashed_at is null and (owner_id = ?1 or id in (select project_id from project_members where profile_id = ?1))
    order by updated_at desc limit 50`).bind(v.id).all()).results;
  return json(rows);
}

async function saveCrew({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const { c } = await openCrew(env, v, params.key);
    await (d.on === false
      ? env.DB.prepare('delete from crew_saves where profile_id = ?1 and crew_id = ?2').bind(v.id, c.id)
      : env.DB.prepare('insert or ignore into crew_saves (profile_id, crew_id, created_at) values (?1, ?2, ?3)').bind(v.id, c.id, nowIso())).run();
    return json(d.on !== false);
  });
}

// Challenges -----------------------------------------------------------------------------------------------------------

/** For challenges.js: whether this member may enter a challenge for this crew (null when they may, else the reason).
 *  The Producer or a Co-lead enters; the switch must be on and the crew approved; one entry per crew per challenge. */
export async function crewEntryRefusal(env, v, crewId, challengeId) {
  if (!(await crewsOn(env))) return OFF;
  const c = isId(crewId) ? await env.DB.prepare('select * from crews where id = ?1').bind(crewId).first() : null;
  if (!c || c.status !== 'approved') return NOT_HERE;
  const m = await membershipOf(env, c.id, v.id);
  if (!m || !(isProducer(m) || m.standing === 'co_lead')) return 'Only the Producer or a Co-lead can enter for the crew.';
  const other = await env.DB.prepare('select entrant_id from challenge_entries where challenge_id = ?1 and crew_id = ?2').bind(challengeId, c.id).first();
  if (other && other.entrant_id !== v.id) return 'Your crew has entered this challenge already.';
  return null;
}

/** For challenges.js: the crews named on entries, by id. */
/** The crew rows a member's account deletion forgets (members.js and operations.js). A Producer who leaves hands the
 *  crew to its longest-serving Co-lead; with no Co-lead the crew waits for the Super Admin to hand it over. Their Room
 *  rows go with space_members and space_moderators there. */
export function forgetCrewStatements(env, profileId) {
  return [
    env.DB.prepare("update crew_members set crew_role = '__leaving' where profile_id = ?1 and crew_role = 'producer'").bind(profileId),
    env.DB.prepare(`update crew_members set crew_role = 'producer', standing = 'member', guest_for = '' where rowid in (
      select cm.rowid from crew_members cm where cm.standing = 'co_lead' and cm.profile_id <> ?1
        and cm.crew_id in (select crew_id from crew_members where profile_id = ?1 and crew_role = '__leaving')
        and cm.joined_at = (select min(x.joined_at) from crew_members x where x.crew_id = cm.crew_id and x.standing = 'co_lead' and x.profile_id <> ?1))`).bind(profileId),
    env.DB.prepare('delete from crew_members where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from crew_requests where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from crew_saves where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from crew_availability where profile_id = ?1').bind(profileId),
    env.DB.prepare('delete from crew_gear where owner_id = ?1').bind(profileId),
    env.DB.prepare("update crew_gear set out_to = null, out_for = '', out_at = null where out_to = ?1").bind(profileId),
    env.DB.prepare("update crews set status = 'archived', updated_at = ?2 where created_by = ?1 and status = 'pending'").bind(profileId, nowIso()),
  ];
}

export async function crewNames(env, ids) {
  if (!(await crewsOn(env))) return new Map();
  const rows = await byIds(env, "select id, slug, name from crews where status = 'approved' and id in ({ids})", [...new Set(ids.filter(Boolean))]);
  return new Map(rows.map((r) => [r.id, { id: r.id, slug: r.slug, name: r.name }]));
}

export const crewRoutes = [
  { method: 'GET', path: '/crews', module: 'crews', allow: member, handler: listCrews },
  { method: 'POST', path: '/crews', module: 'crews', allow: member, handler: createCrew },
  { method: 'GET', path: '/crew-invites', module: 'crews', allow: member, handler: myInvites },
  { method: 'GET', path: '/crew-projects/mine', module: 'crews', allow: member, handler: myProjects },
  { method: 'POST', path: '/crew-requests/:id/answer', module: 'crews', allow: member, handler: answerRequest },
  { method: 'POST', path: '/crew-gear/:id', module: 'crews', allow: member, handler: changeGear },
  { method: 'POST', path: '/crew-area/:id/remove', module: 'crews', allow: member, handler: removeAreaItem },
  { method: 'GET', path: '/crews/:key', module: 'crews', allow: member, handler: getCrew },
  { method: 'POST', path: '/crews/:key/decide', module: 'crews', allow: superAdmin, handler: decideCrew },
  { method: 'POST', path: '/crews/:key/edit', module: 'crews', allow: member, handler: editCrew },
  { method: 'POST', path: '/crews/:key/join', module: 'crews', allow: member, handler: askToJoin },
  { method: 'POST', path: '/crews/:key/invite', module: 'crews', allow: member, handler: invite },
  { method: 'POST', path: '/crews/:key/producer', module: 'crews', allow: member, handler: handOver },
  { method: 'POST', path: '/crews/:key/members/:pid', module: 'crews', allow: member, handler: setMemberRole },
  { method: 'POST', path: '/crews/:key/members/:pid/remove', module: 'crews', allow: member, handler: removeMember },
  { method: 'POST', path: '/crews/:key/gear', module: 'crews', allow: member, handler: addGear },
  { method: 'POST', path: '/crews/:key/area', module: 'crews', allow: member, handler: addAreaItem },
  { method: 'POST', path: '/crews/:key/availability', module: 'crews', allow: member, handler: setAvailability },
  { method: 'POST', path: '/crews/:key/shoot-days', module: 'crews', allow: member, handler: setShootDay },
  { method: 'POST', path: '/crews/:key/projects', module: 'crews', allow: member, handler: linkProject },
  { method: 'POST', path: '/crews/:key/save', module: 'crews', allow: member, handler: saveCrew },
];
