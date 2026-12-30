// Location library (location_library; ECO-001). Mounted by `pnpm gen:modules`. Every route names this module and its
// access rule; the switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and requireLevel
// checks it again with the member level in force. Uses the data service only through its public door.
//
// Members share places they could film at (a house, a bar, a warehouse, a street...), with the area only (a city or a
// neighbourhood, never a street address), what is there, how access works and what permits are needed. Others search the
// library and save places. The owner changes or archives their own places; a moderator or the Super Admin can hide one
// with a reason (one Audit log line each). Places of members in a block with the viewer, either way, are never shown.
import { auditStatement, json, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'location_library';
export const KINDS = ['house', 'apartment', 'office', 'restaurant_bar', 'shop', 'warehouse', 'outdoor', 'street', 'studio', 'school', 'church', 'vehicle', 'other'];
export const FEATURES = ['parking', 'power', 'restroom', 'step_free', 'quiet', 'natural_light', 'wifi', 'green_room', 'night_ok', 'large_crew_ok'];
export const MAX_LIVE_PER_MEMBER = 50;
const PAGE = 24;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const VIEW_AS = () => refused('Exit View as first.', 403);
const isTeam = (a) => !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin');
const isPlaceId = (s) => typeof s === 'string' && /^loc-[a-z0-9]{12}$/.test(s);
/** One line of text: whitespace folded, trimmed, cut at max. */
export const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** A few lines of text: line breaks kept (at most one empty line), cut at max. */
export const cleanLines = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
/** Something that reads like a street address: a house number next to a street word. The area must be a city or neighbourhood. */
export const looksLikeAddress = (s) => /\b\d{1,5}[a-z]?\s+[\p{L}'. -]{2,40}\b(street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|way|court|ct|place|pl)\b/iu.test(s)
  || /\b\d{1,5}[a-z]?,?\s+(rue|calle|rua|avenida|av|avenue|via|boulevard|bd)\b/iu.test(s);

/** The SQL that keeps people the viewer may see: not deleted, not a demo or AI guide, not hibernated, no block either way. ?1 is the viewer. */
const VISIBLE_OWNER = `p.deleted_at is null and p.trashed_at is null and p.is_demo = 0 and p.is_ai = 0
  and not exists (select 1 from member_blocks b where (b.blocker_id = ?1 and b.blocked_id = x.owner_id) or (b.blocker_id = x.owner_id and b.blocked_id = ?1))
  and not exists (select 1 from member_activity hib where hib.profile_id = x.owner_id and hib.hibernated_at is not null)`;

/** The fields a member sends, checked. partial: only the fields present. Returns { out } or { error }. */
export function placeFields(b, { partial }) {
  const out = {};
  const has = (k) => !partial || b[k] !== undefined;
  if (has('name')) {
    out.name = clean(b.name, 100);
    if (out.name.length < 3) return { error: 'Give the place a name of at least 3 letters.' };
  }
  if (has('kind')) {
    if (!KINDS.includes(b.kind)) return { error: 'Pick what kind of place it is.' };
    out.kind = b.kind;
  }
  if (has('area')) {
    out.area = clean(b.area, 80);
    if (out.area.length < 2) return { error: 'Say the city or neighbourhood it is in.' };
    if (looksLikeAddress(out.area)) return { error: 'Give the city or neighbourhood only, not a street address. Share the address in a message once you agree.' };
  }
  if (has('description')) out.description = cleanLines(b.description, 1500);
  if (has('features')) {
    const list = Array.isArray(b.features) ? b.features : [];
    if (list.some((f) => !FEATURES.includes(f))) return { error: 'One of the things you ticked isn’t on the list.' };
    out.features = JSON.stringify([...new Set(list)].sort((a, c) => FEATURES.indexOf(a) - FEATURES.indexOf(c)));
  }
  if (has('access_notes')) out.access_notes = cleanLines(b.access_notes, 500);
  if (has('permit_notes')) out.permit_notes = cleanLines(b.permit_notes, 500);
  return { out };
}

/** A place as the viewer may see it. The hidden reason only for its owner and the team. */
function shape(row, actor) {
  const own = row.owner_id === actor.id;
  return {
    id: row.id, name: row.name, kind: row.kind, area: row.area, description: row.description,
    features: JSON.parse(row.features || '[]'), access_notes: row.access_notes, permit_notes: row.permit_notes,
    status: row.status, hidden_reason: own || isTeam(actor) ? row.hidden_reason ?? null : null,
    created_at: row.created_at, updated_at: row.updated_at,
    owner: { handle: row.handle, display_name: row.display_name }, mine: own,
    saved: Boolean(row.saved), saves: row.saves ?? 0,
  };
}

const SELECT = `select x.*, p.handle, p.display_name,
  exists (select 1 from location_library_saves s where s.place_id = x.id and s.profile_id = ?1) as saved,
  (select count(*) from location_library_saves s where s.place_id = x.id) as saves
  from location_library_places x join profiles p on p.id = x.owner_id`;

/** A place the viewer may open, or null: live ones from people they may see, and their own of any status (the team too). */
async function placeFor(env, actor, id) {
  if (!isPlaceId(id)) return null;
  const row = await env.DB.prepare(`${SELECT} where x.id = ?2 and ${VISIBLE_OWNER}`).bind(actor.id, id).first();
  if (!row) return null;
  if (row.status === 'live' || row.owner_id === actor.id || isTeam(actor)) return row;
  return null;
}

/**
 * GET /m/location-library/places?q=&kind=&area=&feature=&view=all|saved|mine&cursor= (signed in): newest first, a page of
 * 24 and the cursor for the next. "mine" lists the viewer's own places of every status; the rest list live places only.
 */
async function list({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const u = new URL(request.url).searchParams;
  const view = ['saved', 'mine'].includes(u.get('view')) ? u.get('view') : 'all';
  const where = [VISIBLE_OWNER];
  const args = [actor.id];
  const arg = (v) => { args.push(v); return `?${args.length}`; };
  if (view === 'mine') where.push(`x.owner_id = ?1`);
  else where.push(`x.status = 'live'`);
  if (view === 'saved') where.push('exists (select 1 from location_library_saves s where s.place_id = x.id and s.profile_id = ?1)');
  const q = clean(u.get('q'), 80);
  if (q) {
    const like = arg(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(x.name like ${like} escape '\\' or x.description like ${like} escape '\\' or x.area like ${like} escape '\\')`);
  }
  if (KINDS.includes(u.get('kind'))) where.push(`x.kind = ${arg(u.get('kind'))}`);
  const area = clean(u.get('area'), 80);
  if (area) where.push(`x.area like ${arg(`%${area.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)} escape '\\'`);
  if (FEATURES.includes(u.get('feature'))) where.push(`exists (select 1 from json_each(x.features) f where f.value = ${arg(u.get('feature'))})`);
  const cursor = /^\d{4}-\d\d-\d\dT[\d:.]+Z\|loc-[a-z0-9]{12}$/.test(u.get('cursor') ?? '') ? u.get('cursor').split('|') : null;
  if (cursor) where.push(`(x.created_at < ${arg(cursor[0])} or (x.created_at = ?${args.length} and x.id < ${arg(cursor[1])}))`);
  const { results } = await env.DB.prepare(`${SELECT} where ${where.join(' and ')} order by x.created_at desc, x.id desc limit ${PAGE + 1}`).bind(...args).all();
  const page = results.slice(0, PAGE);
  const last = page[page.length - 1];
  return json({
    places: page.map((r) => shape(r, actor)),
    next: results.length > PAGE && last ? `${last.created_at}|${last.id}` : null,
    can_hide: isTeam(actor),
    limits: { live: MAX_LIVE_PER_MEMBER },
  });
}

/** GET /m/location-library/places/:id (signed in): one place. */
async function one({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const row = await placeFor(env, actor, params.id);
  if (!row) return refused('That place isn’t here.', 404);
  return json({ place: shape(row, actor), can_hide: isTeam(actor) });
}

/** POST /m/location-library/places { name, kind, area, description?, features?, access_notes?, permit_notes? } (signed in). */
async function add({ env, actor, request }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { out, error } = placeFields(await readJson(request), { partial: false });
  if (error) return refused(error);
  const live = (await env.DB.prepare("select count(*) as n from location_library_places where owner_id = ?1 and status = 'live'").bind(actor.id).first()).n;
  if (live >= MAX_LIVE_PER_MEMBER) return refused(`You can share up to ${MAX_LIVE_PER_MEMBER} places at a time. Archive one first.`, 409);
  const id = `loc-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const at = nowIso();
  await env.DB.prepare(`insert into location_library_places (id, owner_id, name, kind, area, description, features, access_notes, permit_notes, created_at, updated_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`)
    .bind(id, actor.id, out.name, out.kind, out.area, out.description, out.features, out.access_notes, out.permit_notes, at).run();
  return json({ place: shape(await placeFor(env, actor, id), actor) }, 201);
}

/** PUT /m/location-library/places/:id { any field } (its owner): changes a place. A hidden place stays hidden. */
async function edit({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await placeFor(env, actor, params.id);
  if (!was) return refused('That place isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who shared this place can change it.', 403);
  const { out, error } = placeFields(await readJson(request), { partial: true });
  if (error) return refused(error);
  const keys = Object.keys(out);
  if (!keys.length) return refused('Nothing to change.');
  await env.DB.prepare(`update location_library_places set ${keys.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 where id = ?1`)
    .bind(was.id, nowIso(), ...keys.map((k) => out[k])).run();
  return json({ place: shape(await placeFor(env, actor, was.id), actor) });
}

/** POST /m/location-library/places/:id/archive { archived } (its owner): takes it out of the library, or puts it back. */
async function archive({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await placeFor(env, actor, params.id);
  if (!was) return refused('That place isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who shared this place can archive it.', 403);
  const b = await readJson(request);
  if (typeof b.archived !== 'boolean') return refused('Say whether to archive it or put it back.');
  if (was.status === 'hidden') return refused('This place was hidden by a moderator, so it can’t be put back.', 409);
  if (!b.archived && was.status === 'archived') {
    const live = (await env.DB.prepare("select count(*) as n from location_library_places where owner_id = ?1 and status = 'live'").bind(actor.id).first()).n;
    if (live >= MAX_LIVE_PER_MEMBER) return refused(`You can share up to ${MAX_LIVE_PER_MEMBER} places at a time. Archive one first.`, 409);
  }
  await env.DB.prepare('update location_library_places set status = ?2, updated_at = ?3 where id = ?1').bind(was.id, b.archived ? 'archived' : 'live', nowIso()).run();
  return json({ id: was.id, status: b.archived ? 'archived' : 'live' });
}

/** POST /m/location-library/places/:id/hide { hidden, reason } (moderator or Super Admin): hides a place, or shows it again. Audited. */
async function hide({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = isPlaceId(params.id) ? await env.DB.prepare('select id, name, owner_id, status, hidden_reason, hidden_from from location_library_places where id = ?1').bind(params.id).first() : null;
  if (!was) return refused('That place isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.hidden !== 'boolean') return refused('Say whether to hide it or show it again.');
  const reason = clean(b.reason, 300);
  if (b.hidden && reason.length < 3) return refused('Say why it is being hidden. The member who shared it sees the reason.');
  if (b.hidden === (was.status === 'hidden')) return json({ id: was.id, status: was.status });
  const at = nowIso();
  // Shown again, it goes back to the status it had before it was hidden (live or archived).
  const status = b.hidden ? 'hidden' : (['live', 'archived'].includes(was.hidden_from) ? was.hidden_from : 'live');
  await env.DB.batch([
    env.DB.prepare('update location_library_places set status = ?2, hidden_reason = ?3, hidden_by = ?4, hidden_at = ?5, hidden_from = ?6, updated_at = ?5 where id = ?1')
      .bind(was.id, status, b.hidden ? reason : null, b.hidden ? actor.id : null, at, b.hidden ? was.status : null),
    auditStatement(env, actor.id, 'content', b.hidden ? 'Location library place hidden' : 'Location library place shown again', {
      kind: 'location_library_place', target: was.id, action: b.hidden ? 'location_library_hide' : 'location_library_unhide',
      before: { status: was.status, hidden_reason: was.hidden_reason ?? null }, after: { status, hidden_reason: b.hidden ? reason : null, owner_id: was.owner_id, name: was.name },
    }),
  ]);
  return json({ id: was.id, status });
}

/** PUT /m/location-library/places/:id/save { saved } (signed in): saves a place to the viewer's list, or takes it off. */
async function save({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await placeFor(env, actor, params.id);
  if (!was || was.status !== 'live') return refused('That place isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.saved !== 'boolean') return refused('Say whether to save it or take it off your list.');
  if (b.saved) await env.DB.prepare('insert into location_library_saves (profile_id, place_id) values (?1, ?2) on conflict do nothing').bind(actor.id, was.id).run();
  else await env.DB.prepare('delete from location_library_saves where profile_id = ?1 and place_id = ?2').bind(actor.id, was.id).run();
  return json({ id: was.id, saved: b.saved });
}

export const routes = [
  { method: 'GET', path: '/m/location-library/places', module: ID, allow: member, handler: list },
  { method: 'POST', path: '/m/location-library/places', module: ID, allow: member, handler: add },
  { method: 'GET', path: '/m/location-library/places/:id', module: ID, allow: member, handler: one },
  { method: 'PUT', path: '/m/location-library/places/:id', module: ID, allow: member, handler: edit },
  { method: 'POST', path: '/m/location-library/places/:id/archive', module: ID, allow: member, handler: archive },
  { method: 'POST', path: '/m/location-library/places/:id/hide', module: ID, allow: moderator, handler: hide },
  { method: 'PUT', path: '/m/location-library/places/:id/save', module: ID, allow: member, handler: save },
];
