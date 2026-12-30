// Gear exchange (gear_exchange; ECO-001). Mounted by `pnpm gen:modules`. Every route names this module and its access rule;
// the switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and requireLevel checks it again
// with the member level in force. Uses the data service only through its public door.
//
// Members list film gear to lend, give away or swap. No money changes hands through IFC: nothing here stores a price, a fee
// or a deposit. Another member sends a request (with the dates they need it, for a loan); the owner accepts or declines.
// Accepting a loan marks the item lent until the last day asked for and declines the other open requests; accepting a give
// or a swap marks it given. The owner marks a loan returned. A request is seen only by its sender and the item's owner.
// A moderator or the Super Admin can hide an item with a reason (one Audit log line each). Members in a block with the
// viewer, either way, are never shown and can't send requests to each other.
import { auditStatement, json, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'gear_exchange';
export const CATEGORIES = ['camera', 'lens', 'lighting', 'grip', 'audio', 'monitor', 'power', 'storage', 'costume_props', 'other'];
export const OFFERS = ['lend', 'give', 'swap'];
export const CONDITIONS = ['like_new', 'good', 'worn'];
export const MAX_LIVE_PER_MEMBER = 40;
const LIVE = ['available', 'lent'];
const PAGE = 24;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const VIEW_AS = () => refused('Exit View as first.', 403);
const isTeam = (a) => !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin');
const isItemId = (s) => typeof s === 'string' && /^gear-[a-z0-9]{12}$/.test(s);
const isRequestId = (s) => typeof s === 'string' && /^greq-[a-z0-9]{12}$/.test(s);
const newId = (prefix) => `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
export const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const cleanLines = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const today = () => nowIso().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

/** Not deleted, not a demo person or AI guide, not hibernated, and no block with the viewer (?1) either way. `col` is the person's id. */
const visible = (alias, col) => `${alias}.deleted_at is null and ${alias}.trashed_at is null and ${alias}.is_demo = 0 and ${alias}.is_ai = 0
  and not exists (select 1 from member_blocks b where (b.blocker_id = ?1 and b.blocked_id = ${col}) or (b.blocker_id = ${col} and b.blocked_id = ?1))
  and not exists (select 1 from member_activity hib where hib.profile_id = ${col} and hib.hibernated_at is not null)`;

/** The item fields a member sends, checked. partial: only the fields present. Returns { out } or { error }. */
export function itemFields(b, { partial }) {
  const out = {};
  const has = (k) => !partial || b[k] !== undefined;
  if (has('title')) {
    out.title = clean(b.title, 100);
    if (out.title.length < 3) return { error: 'Give the gear a name of at least 3 letters, like “Sony A7S III body”.' };
  }
  if (has('category')) {
    if (!CATEGORIES.includes(b.category)) return { error: 'Pick what kind of gear it is.' };
    out.category = b.category;
  }
  if (has('offer')) {
    if (!OFFERS.includes(b.offer)) return { error: 'Say whether you’ll lend it, give it away or swap it.' };
    out.offer = b.offer;
  }
  if (has('condition')) {
    if (!CONDITIONS.includes(b.condition)) return { error: 'Say what condition it is in.' };
    out.condition = b.condition;
  }
  if (has('area')) {
    out.area = clean(b.area, 80);
    if (out.area.length < 2) return { error: 'Say the city or neighbourhood where it can be picked up.' };
  }
  if (has('description')) out.description = cleanLines(b.description, 1500);
  if (has('swap_wanted')) out.swap_wanted = cleanLines(b.swap_wanted, 300);
  return { out };
}

const ITEM_SELECT = `select x.*, p.handle, p.display_name from gear_exchange_items x join profiles p on p.id = x.owner_id`;

function shapeItem(row, actor) {
  const own = row.owner_id === actor.id;
  return {
    id: row.id, title: row.title, category: row.category, offer: row.offer, condition: row.condition, area: row.area,
    description: row.description, swap_wanted: row.swap_wanted, status: row.status, lent_until: row.lent_until ?? null,
    hidden_reason: own || isTeam(actor) ? row.hidden_reason ?? null : null, created_at: row.created_at, updated_at: row.updated_at,
    owner: { handle: row.handle, display_name: row.display_name }, mine: own,
  };
}

/** An item the viewer may open: available or lent from someone they may see, their own of any status, any for the team. */
async function itemFor(env, actor, id) {
  if (!isItemId(id)) return null;
  const row = await env.DB.prepare(`${ITEM_SELECT} where x.id = ?2 and ${visible('p', 'x.owner_id')}`).bind(actor.id, id).first();
  if (!row) return null;
  if (LIVE.includes(row.status) || row.owner_id === actor.id || isTeam(actor)) return row;
  return null;
}

/** The requests on an item the viewer may see: all of them for its owner (from people they may see), else only their own. */
async function requestsOn(env, actor, item) {
  const own = item.owner_id === actor.id;
  const { results } = await env.DB.prepare(`select r.*, p.handle, p.display_name from gear_exchange_requests r join profiles p on p.id = r.requester_id
    where r.item_id = ?2 and ${own ? visible('p', 'r.requester_id') : 'r.requester_id = ?1'} order by r.created_at desc limit 100`).bind(actor.id, item.id).all();
  return results.map((r) => ({
    id: r.id, message: r.message, wanted_from: r.wanted_from ?? null, wanted_to: r.wanted_to ?? null, status: r.status,
    created_at: r.created_at, decided_at: r.decided_at ?? null, mine: r.requester_id === actor.id,
    requester: { handle: r.handle, display_name: r.display_name },
  }));
}

/**
 * GET /m/gear-exchange/items?q=&category=&offer=&area=&mine=1&cursor= (signed in): available gear, newest first, a page of
 * 24 and the cursor for the next. mine=1 lists the viewer's own gear of every status.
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
  if (mine) where.push('x.owner_id = ?1');
  else where.push("x.status = 'available'");
  const q = clean(u.get('q'), 80);
  if (q) { const l = like(q); where.push(`(x.title like ${l} escape '\\' or x.description like ${l} escape '\\')`); }
  if (CATEGORIES.includes(u.get('category'))) where.push(`x.category = ${arg(u.get('category'))}`);
  if (OFFERS.includes(u.get('offer'))) where.push(`x.offer = ${arg(u.get('offer'))}`);
  const area = clean(u.get('area'), 80);
  if (area) where.push(`x.area like ${like(area)} escape '\\'`);
  const cursor = /^\d{4}-\d\d-\d\dT[\d:.]+Z\|gear-[a-z0-9]{12}$/.test(u.get('cursor') ?? '') ? u.get('cursor').split('|') : null;
  if (cursor) where.push(`(x.created_at < ${arg(cursor[0])} or (x.created_at = ?${args.length} and x.id < ${arg(cursor[1])}))`);
  const { results } = await env.DB.prepare(`${ITEM_SELECT} where ${where.join(' and ')} order by x.created_at desc, x.id desc limit ${PAGE + 1}`).bind(...args).all();
  const page = results.slice(0, PAGE);
  const last = page[page.length - 1];
  return json({ items: page.map((r) => shapeItem(r, actor)), next: results.length > PAGE && last ? `${last.created_at}|${last.id}` : null, can_hide: isTeam(actor) });
}

/** GET /m/gear-exchange/items/:id (signed in): one item and the requests the viewer may see on it. */
async function one({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const row = await itemFor(env, actor, params.id);
  if (!row) return refused('That gear isn’t here.', 404);
  return json({ item: shapeItem(row, actor), requests: await requestsOn(env, actor, row), can_hide: isTeam(actor) });
}

/** POST /m/gear-exchange/items { title, category, offer, condition, area, description?, swap_wanted? } (signed in). */
async function add({ env, actor, request }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { out, error } = itemFields(await readJson(request), { partial: false });
  if (error) return refused(error);
  const live = (await env.DB.prepare("select count(*) as n from gear_exchange_items where owner_id = ?1 and status in ('available', 'lent')").bind(actor.id).first()).n;
  if (live >= MAX_LIVE_PER_MEMBER) return refused(`You can list up to ${MAX_LIVE_PER_MEMBER} pieces of gear at a time. Archive one first.`, 409);
  const id = newId('gear');
  const at = nowIso();
  await env.DB.prepare(`insert into gear_exchange_items (id, owner_id, title, category, offer, condition, area, description, swap_wanted, created_at, updated_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`)
    .bind(id, actor.id, out.title, out.category, out.offer, out.condition, out.area, out.description, out.offer === 'swap' ? out.swap_wanted : '', at).run();
  return json({ item: shapeItem(await itemFor(env, actor, id), actor) }, 201);
}

/** PUT /m/gear-exchange/items/:id { any field } (its owner). A hidden or given item can't be changed. */
async function edit({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await itemFor(env, actor, params.id);
  if (!was) return refused('That gear isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who listed this gear can change it.', 403);
  if (['hidden', 'given'].includes(was.status)) return refused('This gear can’t be changed any more.', 409);
  const { out, error } = itemFields(await readJson(request), { partial: true });
  if (error) return refused(error);
  if ((out.offer ?? was.offer) !== 'swap' && out.swap_wanted === undefined) out.swap_wanted = '';
  const keys = Object.keys(out);
  if (!keys.length) return refused('Nothing to change.');
  await env.DB.prepare(`update gear_exchange_items set ${keys.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 where id = ?1`)
    .bind(was.id, nowIso(), ...keys.map((k) => out[k])).run();
  return json({ item: shapeItem(await itemFor(env, actor, was.id), actor) });
}

/** POST /m/gear-exchange/items/:id/archive { archived } (its owner): takes available gear off the list, or puts it back. */
async function archive({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await itemFor(env, actor, params.id);
  if (!was) return refused('That gear isn’t here.', 404);
  if (was.owner_id !== actor.id) return refused('Only the member who listed this gear can archive it.', 403);
  const b = await readJson(request);
  if (typeof b.archived !== 'boolean') return refused('Say whether to archive it or put it back.');
  if (b.archived && was.status !== 'available') return refused(was.status === 'lent' ? 'Mark it returned first.' : 'This gear can’t be archived.', 409);
  if (!b.archived && was.status !== 'archived') return refused('Only archived gear can be put back.', 409);
  const at = nowIso();
  const statements = [env.DB.prepare('update gear_exchange_items set status = ?2, updated_at = ?3 where id = ?1').bind(was.id, b.archived ? 'archived' : 'available', at)];
  // Archiving closes the open requests on it.
  if (b.archived) statements.push(env.DB.prepare("update gear_exchange_requests set status = 'declined', decided_at = ?2 where item_id = ?1 and status = 'pending'").bind(was.id, at));
  await env.DB.batch(statements);
  return json({ id: was.id, status: b.archived ? 'archived' : 'available' });
}

/** POST /m/gear-exchange/items/:id/hide { hidden, reason } (moderator or Super Admin): hides an item, or shows it again. Audited. */
async function hide({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = isItemId(params.id) ? await env.DB.prepare('select id, title, owner_id, status, hidden_reason, hidden_from from gear_exchange_items where id = ?1').bind(params.id).first() : null;
  if (!was) return refused('That gear isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.hidden !== 'boolean') return refused('Say whether to hide it or show it again.');
  const reason = clean(b.reason, 300);
  if (b.hidden && reason.length < 3) return refused('Say why it is being hidden. The member who listed it sees the reason.');
  if (b.hidden === (was.status === 'hidden')) return json({ id: was.id, status: was.status });
  const at = nowIso();
  // Shown again, it goes back to the status it had before it was hidden: lent gear stays lent (its accepted request and
  // last day are untouched by the hide, so the owner can still mark it returned), given and archived gear stay so.
  const status = b.hidden ? 'hidden' : (['available', 'lent', 'given', 'archived'].includes(was.hidden_from) ? was.hidden_from : 'available');
  const statements = [
    env.DB.prepare('update gear_exchange_items set status = ?2, hidden_reason = ?3, hidden_by = ?4, hidden_at = ?5, hidden_from = ?6, updated_at = ?5 where id = ?1')
      .bind(was.id, status, b.hidden ? reason : null, b.hidden ? actor.id : null, at, b.hidden ? was.status : null),
    auditStatement(env, actor.id, 'content', b.hidden ? 'Gear exchange item hidden' : 'Gear exchange item shown again', {
      kind: 'gear_exchange_item', target: was.id, action: b.hidden ? 'gear_exchange_hide' : 'gear_exchange_unhide',
      before: { status: was.status, hidden_reason: was.hidden_reason ?? null }, after: { status, hidden_reason: b.hidden ? reason : null, owner_id: was.owner_id, title: was.title },
    }),
  ];
  if (b.hidden) statements.push(env.DB.prepare("update gear_exchange_requests set status = 'declined', decided_at = ?2 where item_id = ?1 and status = 'pending'").bind(was.id, at));
  await env.DB.batch(statements);
  return json({ id: was.id, status });
}

/** POST /m/gear-exchange/items/:id/requests { message, wanted_from?, wanted_to? } (signed in, not the owner). */
async function askFor({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const item = await itemFor(env, actor, params.id);
  if (!item) return refused('That gear isn’t here.', 404);
  if (item.owner_id === actor.id) return refused('This is your own gear.', 409);
  if (item.status !== 'available') return refused('This gear isn’t available right now.', 409);
  const b = await readJson(request);
  const message = cleanLines(b.message, 600);
  if (!message) return refused('Say a few words about what you need it for.');
  let from = null; let to = null;
  if (item.offer === 'lend') {
    if (!isDay(b.wanted_from) || !isDay(b.wanted_to)) return refused('Pick the first and last day you’d need it.');
    if (b.wanted_from < today()) return refused('The first day can’t be in the past.');
    if (b.wanted_to < b.wanted_from) return refused('The last day has to be on or after the first day.');
    if (b.wanted_to > addDays(today(), 365)) return refused('Ask for days within the next year.');
    from = b.wanted_from; to = b.wanted_to;
  }
  if (await env.DB.prepare("select 1 from gear_exchange_requests where item_id = ?1 and requester_id = ?2 and status = 'pending'").bind(item.id, actor.id).first()) {
    return refused('You already asked for this gear. Wait for an answer, or cancel your request first.', 409);
  }
  const id = newId('greq');
  await env.DB.prepare('insert into gear_exchange_requests (id, item_id, requester_id, message, wanted_from, wanted_to, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, item.id, actor.id, message, from, to, nowIso()).run();
  return json({ id, status: 'pending', wanted_from: from, wanted_to: to }, 201);
}

/**
 * PUT /m/gear-exchange/requests/:id { action } : the owner accepts, declines or marks a loan returned; the sender cancels.
 */
async function decide({ env, actor, request, params }) {
  if (actor.viewAs) return VIEW_AS();
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const r = isRequestId(params.id) ? await env.DB.prepare(`select r.*, x.owner_id, x.offer, x.status as item_status from gear_exchange_requests r
    join gear_exchange_items x on x.id = r.item_id where r.id = ?1`).bind(params.id).first() : null;
  const mayKnow = r && (r.owner_id === actor.id || r.requester_id === actor.id);
  if (!mayKnow) return refused('That request isn’t here.', 404);
  const blocked = await env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(r.owner_id, r.requester_id).first();
  const { action } = await readJson(request);
  const at = nowIso();
  const owner = r.owner_id === actor.id;
  if (action === 'cancel') {
    if (owner && r.requester_id !== actor.id) return refused('Only the member who asked can cancel a request. You can decline it.', 403);
    if (r.status !== 'pending') return refused('Only an open request can be cancelled.', 409);
    await env.DB.prepare("update gear_exchange_requests set status = 'cancelled', decided_at = ?2 where id = ?1").bind(r.id, at).run();
    return json({ id: r.id, status: 'cancelled' });
  }
  if (!owner) return refused('Only the member who listed this gear can answer requests.', 403);
  if (action === 'decline') {
    if (r.status !== 'pending') return refused('Only an open request can be declined.', 409);
    await env.DB.prepare("update gear_exchange_requests set status = 'declined', decided_at = ?2 where id = ?1").bind(r.id, at).run();
    return json({ id: r.id, status: 'declined' });
  }
  if (action === 'accept') {
    if (r.status !== 'pending') return refused('Only an open request can be accepted.', 409);
    if (r.item_status !== 'available') return refused('This gear isn’t available any more.', 409);
    if (blocked) return refused('This request can’t be accepted.', 409);
    const itemStatus = r.offer === 'lend' ? 'lent' : 'given';
    // Claim the item first, only while it is still available: two accepts at the same moment can't both win.
    const claimed = await env.DB.prepare("update gear_exchange_items set status = ?2, lent_until = ?3, updated_at = ?4 where id = ?1 and status = 'available'")
      .bind(r.item_id, itemStatus, r.offer === 'lend' ? r.wanted_to : null, at).run();
    if (!claimed.meta?.changes) return refused('This gear isn’t available any more.', 409);
    await env.DB.batch([
      env.DB.prepare("update gear_exchange_requests set status = 'accepted', decided_at = ?2 where id = ?1").bind(r.id, at),
      env.DB.prepare("update gear_exchange_requests set status = 'declined', decided_at = ?3 where item_id = ?1 and id <> ?2 and status = 'pending'").bind(r.item_id, r.id, at),
    ]);
    return json({ id: r.id, status: 'accepted', item_status: itemStatus });
  }
  if (action === 'returned') {
    if (r.status !== 'accepted' || r.offer !== 'lend' || r.item_status !== 'lent') return refused('Only gear that is lent out can be marked returned.', 409);
    const back = await env.DB.prepare("update gear_exchange_items set status = 'available', lent_until = null, updated_at = ?2 where id = ?1 and status = 'lent'").bind(r.item_id, at).run();
    if (!back.meta?.changes) return refused('Only gear that is lent out can be marked returned.', 409);
    await env.DB.prepare("update gear_exchange_requests set status = 'returned', decided_at = ?2 where id = ?1").bind(r.id, at).run();
    return json({ id: r.id, status: 'returned', item_status: 'available' });
  }
  return refused('Say what to do: accept, decline, returned or cancel.');
}

/** GET /m/gear-exchange/requests/mine (signed in): the requests the viewer sent, newest first, with the gear's title. */
async function mine({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { results } = await env.DB.prepare(`select r.id, r.item_id, r.message, r.wanted_from, r.wanted_to, r.status, r.created_at, r.decided_at,
      x.title, x.offer, p.handle, p.display_name from gear_exchange_requests r join gear_exchange_items x on x.id = r.item_id join profiles p on p.id = x.owner_id
    where r.requester_id = ?1 and ${visible('p', 'x.owner_id')} order by r.created_at desc limit 100`).bind(actor.id).all();
  return json({
    requests: results.map((r) => ({
      id: r.id, item: { id: r.item_id, title: r.title, offer: r.offer }, message: r.message, wanted_from: r.wanted_from ?? null, wanted_to: r.wanted_to ?? null,
      status: r.status, created_at: r.created_at, decided_at: r.decided_at ?? null, owner: { handle: r.handle, display_name: r.display_name },
    })),
  });
}

export const routes = [
  { method: 'GET', path: '/m/gear-exchange/items', module: ID, allow: member, handler: list },
  { method: 'POST', path: '/m/gear-exchange/items', module: ID, allow: member, handler: add },
  { method: 'GET', path: '/m/gear-exchange/items/:id', module: ID, allow: member, handler: one },
  { method: 'PUT', path: '/m/gear-exchange/items/:id', module: ID, allow: member, handler: edit },
  { method: 'POST', path: '/m/gear-exchange/items/:id/archive', module: ID, allow: member, handler: archive },
  { method: 'POST', path: '/m/gear-exchange/items/:id/hide', module: ID, allow: moderator, handler: hide },
  { method: 'POST', path: '/m/gear-exchange/items/:id/requests', module: ID, allow: member, handler: askFor },
  { method: 'PUT', path: '/m/gear-exchange/requests/:id', module: ID, allow: member, handler: decide },
  { method: 'GET', path: '/m/gear-exchange/requests/mine', module: ID, allow: member, handler: mine },
];
