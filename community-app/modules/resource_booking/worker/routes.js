// Resource booking (resource_booking; ECO-001). Mounted by `pnpm gen:modules`. Every route names this module and its access
// rule; the switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and requireLevel checks it
// again with the member level in force. Uses the data service only through its public door.
//
// Members share a space or a kit others can book for a shoot or a session: a studio, an edit suite, a rehearsal room, a
// sound booth, a screening room or a gear kit. Booking is free or arranged directly between members: IFC takes no payments,
// and nothing here stores a price, a fee or a deposit. Another member asks for a time (UTC; the page converts from their
// time zone) with a purpose; the owner accepts or declines. A time can't overlap an accepted booking, and accepting one
// declines the open requests it overlaps. Either side can cancel (the owner says why). Who booked is seen only by the owner;
// other members see only which times are taken. A moderator or the Super Admin can hide a resource with a reason (one Audit
// log line each). Members in a block with the viewer, either way, are never shown and can't book each other.
import { auditStatement, json, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'resource_booking';
export const KINDS = ['studio', 'edit_suite', 'rehearsal_room', 'sound_booth', 'screening_room', 'gear_kit', 'other'];
export const MAX_LIVE_PER_MEMBER = 10;
export const MAX_DAYS_AHEAD = 180;
const LIVE = ['active', 'paused'];
const PAGE = 24;
const HOUR = 3600e3;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const VIEW_AS = () => refused('Exit View as first.', 403);
const isTeam = (a) => !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin');
const isResourceId = (s) => typeof s === 'string' && /^res-[a-z0-9]{12}$/.test(s);
const isRequestId = (s) => typeof s === 'string' && /^rreq-[a-z0-9]{12}$/.test(s);
const newId = (prefix) => `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
export const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const cleanLines = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
/** A UTC moment as the app sends it (toISOString), or null. Kept to the minute. */
export function utcMinute(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?Z$/.test(s)) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  return new Date(Math.floor(t / 60e3) * 60e3).toISOString();
}

/** Not deleted, not a demo person or AI guide, not hibernated, and no block with the viewer (?1) either way. */
const visible = (alias, col) => `${alias}.deleted_at is null and ${alias}.trashed_at is null and ${alias}.is_demo = 0 and ${alias}.is_ai = 0
  and not exists (select 1 from member_blocks b where (b.blocker_id = ?1 and b.blocked_id = ${col}) or (b.blocker_id = ${col} and b.blocked_id = ?1))
  and not exists (select 1 from member_activity hib where hib.profile_id = ${col} and hib.hibernated_at is not null)`;

const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);

/** The resource fields a member sends, checked. partial: only the fields present. Returns { out } or { error }. */
export function resourceFields(b, { partial }) {
  const out = {};
  const has = (k) => !partial || b[k] !== undefined;
  if (has('name')) {
    out.name = clean(b.name, 100);
    if (out.name.length < 3) return { error: 'Give it a name of at least 3 letters.' };
  }
  if (has('kind')) {
    if (!KINDS.includes(b.kind)) return { error: 'Pick what kind of space or kit it is.' };
    out.kind = b.kind;
  }
  if (has('area')) {
    out.area = clean(b.area, 80);
    if (out.area.length < 2) return { error: 'Say the city or neighbourhood it is in.' };
  }
  if (has('capacity')) {
    if (b.capacity === null || b.capacity === '' || b.capacity === undefined) out.capacity = null;
    else if ((out.capacity = int(b.capacity, 1, 500)) === undefined) return { error: 'How many people it fits has to be a whole number from 1 to 500.' };
  }
  if (has('description')) out.description = cleanLines(b.description, 1500);
  if (has('house_rules')) out.house_rules = cleanLines(b.house_rules, 1000);
  if (has('usually_available')) out.usually_available = clean(b.usually_available, 300);
  if (has('min_notice_hours')) {
    const v = b.min_notice_hours === undefined ? 24 : int(b.min_notice_hours, 0, 336);
    if (v === undefined) return { error: 'The notice needed has to be from 0 to 336 hours (two weeks).' };
    out.min_notice_hours = v;
  }
  if (has('max_hours')) {
    const v = b.max_hours === undefined ? 8 : int(b.max_hours, 1, 72);
    if (v === undefined) return { error: 'The longest booking has to be from 1 to 72 hours.' };
    out.max_hours = v;
  }
  return { out };
}

/** Whether [starts, ends) overlaps an accepted booking of the resource (other than `except`). */
const overlapsAccepted = async (env, resourceId, starts, ends, except = '') => Boolean(await env.DB.prepare(`select 1 from resource_booking_requests
  where resource_id = ?1 and status = 'accepted' and id <> ?4 and starts_at < ?3 and ends_at > ?2 limit 1`).bind(resourceId, starts, ends, except).first());

const SELECT = `select x.*, p.handle, p.display_name from resource_booking_resources x join profiles p on p.id = x.owner_id`;

function shape(row, actor) {
  const own = row.owner_id === actor.id;
  return {
    id: row.id, name: row.name, kind: row.kind, area: row.area, capacity: row.capacity ?? null, description: row.description,
    house_rules: row.house_rules, usually_available: row.usually_available, min_notice_hours: row.min_notice_hours, max_hours: row.max_hours,
    status: row.status, hidden_reason: own || isTeam(actor) ? row.hidden_reason ?? null : null, created_at: row.created_at,
    updated_at: row.updated_at, owner: { handle: row.handle, display_name: row.display_name }, mine: own,
  };
}

/** A resource the viewer may open: active or paused from someone they may see, their own of any status, any for the team. */
async function resourceFor(env, actor, id) {
  if (!isResourceId(id)) return null;
  const row = await env.DB.prepare(`${SELECT} where x.id = ?2 and ${visible('p', 'x.owner_id')}`).bind(actor.id, id).first();
  if (!row) return null;
  if (LIVE.includes(row.status) || row.owner_id === actor.id || isTeam(actor)) return row;
  return null;
}

const shapeRequest = (r, actor) => ({
  id: r.id, starts_at: r.starts_at, ends_at: r.ends_at, purpose: r.purpose, status: r.status, decided_note: r.decided_note,
  created_at: r.created_at, decided_at: r.decided_at ?? null, mine: r.requester_id === actor.id,
  requester: { handle: r.handle, display_name: r.display_name },
});

/**
 * GET /m/resource-booking/resources?q=&kind=&area=&mine=1&cursor= (signed in): active resources, newest first, a page of
 * 24 and the cursor for the next. mine=1 lists the viewer's own of every status.
 */
async function list({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const u = new URL(request.url).searchParams;
  const mine = u.get('mine') === '1';
  const where = [visible('p', 'x.owner_id')];
  const args = [actor.id];
  const arg = (v) => { args.push(v); return `?${args.length}`; };
  const like = (v) => arg(`%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  where.push(mine ? 'x.owner_id = ?1' : "x.status = 'active'");
  const q = clean(u.get('q'), 80);
  if (q) { const l = like(q); where.push(`(x.name like ${l} escape '\\' or x.description like ${l} escape '\\')`); }
  if (KINDS.includes(u.get('kind'))) where.push(`x.kind = ${arg(u.get('kind'))}`);
  const area = clean(u.get('area'), 80);
  if (area) where.push(`x.area like ${like(area)} escape '\\'`);
  const cursor = /^\d{4}-\d\d-\d\dT[\d:.]+Z\|res-[a-z0-9]{12}$/.test(u.get('cursor') ?? '') ? u.get('cursor').split('|') : null;
  if (cursor) where.push(`(x.created_at < ${arg(cursor[0])} or (x.created_at = ?${args.length} and x.id < ${arg(cursor[1])}))`);
  const { results } = await env.DB.prepare(`${SELECT} where ${where.join(' and ')} order by x.created_at desc, x.id desc limit ${PAGE + 1}`).bind(...args).all();
  const page = results.slice(0, PAGE);
  const last = page[page.length - 1];
  return json({ resources: page.map((r) => shape(r, actor)), next: results.length > PAGE && last ? `${last.created_at}|${last.id}` : null, can_hide: isTeam(actor) });
}

/**
 * GET /m/resource-booking/resources/:id (signed in): the resource, its taken times from now on (start and end only), and
 * the requests the viewer may see: every request for its owner, else only their own.
 */
async function one({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const row = await resourceFor(env, actor, params.id);
  if (!row) return refused('That space isn’t here.', 404);
  const now = nowIso();
  const taken = (await env.DB.prepare(`select starts_at, ends_at from resource_booking_requests where resource_id = ?1 and status = 'accepted' and ends_at > ?2
    order by starts_at limit 200`).bind(row.id, now).all()).results;
  const own = row.owner_id === actor.id;
  const requests = (await env.DB.prepare(`select r.*, p.handle, p.display_name from resource_booking_requests r join profiles p on p.id = r.requester_id
    where r.resource_id = ?2 and ${own ? visible('p', 'r.requester_id') : 'r.requester_id = ?1'} and (r.ends_at > ?3 or r.status = 'pending')
    order by r.starts_at limit 200`).bind(actor.id, row.id, now).all()).results;
  return json({ resource: shape(row, actor), taken, requests: requests.map((r) => shapeRequest(r, actor)), can_hide: isTeam(actor) });
}

/** POST /m/resource-booking/resources { name, kind, area, capacity?, description?, house_rules?, usually_available?, min_notice_hours?, max_hours? }. */
async function add({ env, actor, request }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { out, error } = resourceFields(await readJson(request), { partial: false });
  if (error) return refused(error);
  const live = (await env.DB.prepare("select count(*) as n from resource_booking_resources where owner_id = ?1 and status in ('active', 'paused')").bind(actor.id).first()).n;
  if (live >= MAX_LIVE_PER_MEMBER) return refused(`You can share up to ${MAX_LIVE_PER_MEMBER} spaces or kits at a time. Archive one first.`, 409);
  const id = newId('res');
  const at = nowIso();
  await env.DB.prepare(`insert into resource_booking_resources (id, owner_id, name, kind, area, capacity, description, house_rules, usually_available,
    min_notice_hours, max_hours, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`)
    .bind(id, actor.id, out.name, out.kind, out.area, out.capacity, out.description, out.house_rules, out.usually_available, out.min_notice_hours, out.max_hours, at).run();
  return json({ resource: shape(await resourceFor(env, actor, id), actor) }, 201);
}

/** PUT /m/resource-booking/resources/:id { any field, status?: active|paused } (its owner). Bookings already accepted stay. */
async function edit({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await resourceFor(env, actor, params.id);
  if (!was) return refused('That space isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who shared it can change it.', 403);
  if (was.status === 'hidden') return refused('A moderator hid this, so it can’t be changed.', 409);
  const b = await readJson(request);
  const { out, error } = resourceFields(b, { partial: true });
  if (error) return refused(error);
  if (b.status !== undefined) {
    if (!LIVE.includes(b.status)) return refused('It can be open for booking or paused.');
    if (was.status === 'archived') return refused('Put it back from the archive first.', 409);
    out.status = b.status;
  }
  const keys = Object.keys(out);
  if (!keys.length) return refused('Nothing to change.');
  await env.DB.prepare(`update resource_booking_resources set ${keys.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 where id = ?1`)
    .bind(was.id, nowIso(), ...keys.map((k) => out[k])).run();
  return json({ resource: shape(await resourceFor(env, actor, was.id), actor) });
}

/** POST /m/resource-booking/resources/:id/archive { archived } (its owner): archiving declines open requests; accepted ones stay. */
async function archive({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await resourceFor(env, actor, params.id);
  if (!was) return refused('That space isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who shared it can archive it.', 403);
  const b = await readJson(request);
  if (typeof b.archived !== 'boolean') return refused('Say whether to archive it or put it back.');
  if (was.status === 'hidden') return refused('A moderator hid this, so it can’t be changed.', 409);
  if (!b.archived && was.status !== 'archived') return json({ id: was.id, status: was.status });
  if (!b.archived) {
    const live = (await env.DB.prepare("select count(*) as n from resource_booking_resources where owner_id = ?1 and status in ('active', 'paused')").bind(actor.id).first()).n;
    if (live >= MAX_LIVE_PER_MEMBER) return refused(`You can share up to ${MAX_LIVE_PER_MEMBER} spaces or kits at a time. Archive one first.`, 409);
  }
  const at = nowIso();
  const status = b.archived ? 'archived' : 'paused';
  const statements = [env.DB.prepare('update resource_booking_resources set status = ?2, updated_at = ?3 where id = ?1').bind(was.id, status, at)];
  if (b.archived) statements.push(env.DB.prepare("update resource_booking_requests set status = 'declined', decided_at = ?2, decided_note = 'No longer bookable.' where resource_id = ?1 and status = 'pending'").bind(was.id, at));
  await env.DB.batch(statements);
  return json({ id: was.id, status });
}

/** POST /m/resource-booking/resources/:id/hide { hidden, reason } (moderator or Super Admin): hides it, or shows it again (paused). Audited. */
async function hide({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = isResourceId(params.id) ? await env.DB.prepare('select id, name, owner_id, status, hidden_reason, hidden_from from resource_booking_resources where id = ?1').bind(params.id).first() : null;
  if (!was) return refused('That space isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.hidden !== 'boolean') return refused('Say whether to hide it or show it again.');
  const reason = clean(b.reason, 300);
  if (b.hidden && reason.length < 3) return refused('Say why it is being hidden. The member who shared it sees the reason.');
  if (b.hidden === (was.status === 'hidden')) return json({ id: was.id, status: was.status });
  const at = nowIso();
  // Shown again, it goes back to the status it had before it was hidden (open, paused or archived).
  const status = b.hidden ? 'hidden' : (['active', 'paused', 'archived'].includes(was.hidden_from) ? was.hidden_from : 'paused');
  const statements = [
    env.DB.prepare('update resource_booking_resources set status = ?2, hidden_reason = ?3, hidden_by = ?4, hidden_at = ?5, hidden_from = ?6, updated_at = ?5 where id = ?1')
      .bind(was.id, status, b.hidden ? reason : null, b.hidden ? actor.id : null, at, b.hidden ? was.status : null),
    auditStatement(env, actor.id, 'content', b.hidden ? 'Resource booking space hidden' : 'Resource booking space shown again', {
      kind: 'resource_booking_resource', target: was.id, action: b.hidden ? 'resource_booking_hide' : 'resource_booking_unhide',
      before: { status: was.status, hidden_reason: was.hidden_reason ?? null }, after: { status, hidden_reason: b.hidden ? reason : null, owner_id: was.owner_id, name: was.name },
    }),
  ];
  if (b.hidden) statements.push(env.DB.prepare("update resource_booking_requests set status = 'declined', decided_at = ?2, decided_note = 'No longer bookable.' where resource_id = ?1 and status = 'pending'").bind(was.id, at));
  await env.DB.batch(statements);
  return json({ id: was.id, status });
}

/** POST /m/resource-booking/resources/:id/requests { starts_at, ends_at, purpose } (signed in, not the owner, resource active). */
async function book({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const res = await resourceFor(env, actor, params.id);
  if (!res) return refused('That space isn’t here.', 404);
  if (res.owner_id === actor.id) return refused('This is your own space.', 409);
  if (res.status !== 'active') return refused('It isn’t open for booking right now.', 409);
  const b = await readJson(request);
  const starts = utcMinute(b.starts_at);
  const ends = utcMinute(b.ends_at);
  if (!starts || !ends) return refused('Pick the day, the start time and the end time.');
  if (ends <= starts) return refused('The end time has to be after the start time.');
  const now = Date.now();
  if (Date.parse(starts) < now + res.min_notice_hours * HOUR) {
    return refused(res.min_notice_hours ? `Ask at least ${res.min_notice_hours} hours ahead.` : 'The start time can’t be in the past.');
  }
  if (Date.parse(starts) > now + MAX_DAYS_AHEAD * 24 * HOUR) return refused(`Ask for a time within the next ${MAX_DAYS_AHEAD} days.`);
  if (Date.parse(ends) - Date.parse(starts) > res.max_hours * HOUR) return refused(`A booking here can be up to ${res.max_hours} hours long.`);
  const purpose = cleanLines(b.purpose, 500);
  if (!purpose) return refused('Say a few words about what it’s for.');
  if (await overlapsAccepted(env, res.id, starts, ends)) return refused('That time is already booked. Pick another time.', 409);
  const pending = (await env.DB.prepare("select count(*) as n from resource_booking_requests where resource_id = ?1 and requester_id = ?2 and status = 'pending'").bind(res.id, actor.id).first()).n;
  if (pending >= 5) return refused('You have 5 open requests here already. Wait for an answer first.', 409);
  const id = newId('rreq');
  await env.DB.prepare('insert into resource_booking_requests (id, resource_id, requester_id, starts_at, ends_at, purpose, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, res.id, actor.id, starts, ends, purpose, nowIso()).run();
  return json({ id, status: 'pending', starts_at: starts, ends_at: ends }, 201);
}

/** PUT /m/resource-booking/requests/:id { action, note? }: the owner accepts or declines; the sender or the owner cancels. */
async function decide({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const r = isRequestId(params.id) ? await env.DB.prepare(`select r.*, x.owner_id, x.status as resource_status from resource_booking_requests r
    join resource_booking_resources x on x.id = r.resource_id where r.id = ?1`).bind(params.id).first() : null;
  if (!r || (r.owner_id !== actor.id && r.requester_id !== actor.id)) return refused('That request isn’t here.', 404);
  const b = await readJson(request);
  const note = clean(b.note, 300);
  const owner = r.owner_id === actor.id;
  const at = nowIso();
  if (b.action === 'cancel') {
    if (!['pending', 'accepted'].includes(r.status)) return refused('Only an open or accepted booking can be cancelled.', 409);
    if (r.ends_at <= at) return refused('That booking is already over.', 409);
    if (owner && r.requester_id !== actor.id && note.length < 3) return refused('Say why you’re cancelling. The member who booked sees it.');
    await env.DB.prepare("update resource_booking_requests set status = 'cancelled', decided_at = ?2, decided_note = ?3 where id = ?1").bind(r.id, at, note).run();
    return json({ id: r.id, status: 'cancelled' });
  }
  if (!owner) return refused('Only the member who shared it can answer requests.', 403);
  if (r.status !== 'pending') return refused('Only an open request can be answered.', 409);
  if (b.action === 'decline') {
    await env.DB.prepare("update resource_booking_requests set status = 'declined', decided_at = ?2, decided_note = ?3 where id = ?1").bind(r.id, at, note).run();
    return json({ id: r.id, status: 'declined' });
  }
  if (b.action === 'accept') {
    if (r.resource_status !== 'active') return refused('Open it for booking again first.', 409);
    if (r.starts_at <= at) return refused('That time has already started.', 409);
    if (await env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(r.owner_id, r.requester_id).first()) {
      return refused('This request can’t be accepted.', 409);
    }
    // One statement checks and accepts: still waiting, and no accepted booking overlaps it, so two accepts of overlapping
    // times at the same moment can't both win.
    const won = await env.DB.prepare(`update resource_booking_requests set status = 'accepted', decided_at = ?2, decided_note = ?3
      where id = ?1 and status = 'pending' and not exists (select 1 from resource_booking_requests o where o.resource_id = ?4 and o.status = 'accepted'
        and o.id <> ?1 and o.starts_at < ?6 and o.ends_at > ?5)`).bind(r.id, at, note, r.resource_id, r.starts_at, r.ends_at).run();
    if (!won.meta?.changes) return refused('That time is already booked.', 409);
    await env.DB.prepare(`update resource_booking_requests set status = 'declined', decided_at = ?5, decided_note = 'That time was booked by someone else.'
      where resource_id = ?1 and id <> ?2 and status = 'pending' and starts_at < ?4 and ends_at > ?3`).bind(r.resource_id, r.id, r.starts_at, r.ends_at, at).run();
    return json({ id: r.id, status: 'accepted' });
  }
  return refused('Say what to do: accept, decline or cancel.');
}

/** GET /m/resource-booking/requests/mine (signed in): the viewer's bookings, upcoming first, then the last 20 that are over. */
async function mine({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const now = nowIso();
  const sel = `select r.*, x.name, x.kind, x.area, p.handle as owner_handle, p.display_name as owner_name from resource_booking_requests r
    join resource_booking_resources x on x.id = r.resource_id join profiles p on p.id = x.owner_id where r.requester_id = ?1 and ${visible('p', 'x.owner_id')}`;
  const upcoming = (await env.DB.prepare(`${sel} and r.ends_at > ?2 order by r.starts_at limit 100`).bind(actor.id, now).all()).results;
  const past = (await env.DB.prepare(`${sel} and r.ends_at <= ?2 order by r.starts_at desc limit 20`).bind(actor.id, now).all()).results;
  const out = (r) => ({
    id: r.id, resource: { id: r.resource_id, name: r.name, kind: r.kind, area: r.area }, starts_at: r.starts_at, ends_at: r.ends_at, purpose: r.purpose,
    status: r.status, decided_note: r.decided_note, owner: { handle: r.owner_handle, display_name: r.owner_name },
  });
  return json({ upcoming: upcoming.map(out), past: past.map(out) });
}

export const routes = [
  { method: 'GET', path: '/m/resource-booking/resources', module: ID, allow: member, handler: list },
  { method: 'POST', path: '/m/resource-booking/resources', module: ID, allow: member, handler: add },
  { method: 'GET', path: '/m/resource-booking/resources/:id', module: ID, allow: member, handler: one },
  { method: 'PUT', path: '/m/resource-booking/resources/:id', module: ID, allow: member, handler: edit },
  { method: 'POST', path: '/m/resource-booking/resources/:id/archive', module: ID, allow: member, handler: archive },
  { method: 'POST', path: '/m/resource-booking/resources/:id/hide', module: ID, allow: moderator, handler: hide },
  { method: 'POST', path: '/m/resource-booking/resources/:id/requests', module: ID, allow: member, handler: book },
  { method: 'PUT', path: '/m/resource-booking/requests/:id', module: ID, allow: member, handler: decide },
  { method: 'GET', path: '/m/resource-booking/requests/mine', module: ID, allow: member, handler: mine },
];
