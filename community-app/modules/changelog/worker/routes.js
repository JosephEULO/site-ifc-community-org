// The public /changelog (changelog; PILOT-CL-001; docs/beta/BETA-PROGRAM.md build step 6). Mounted by `pnpm gen:modules`.
// The switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and again by requireLevel. Uses
// the data service only through its public door.
//
// Anyone, signed in or not, reads the published items: the fixes, features and improvements the team shipped, each with
// the members whose bug reports or ideas led to it. Credit is opt-out (the plan): a member is named unless they turned
// public credit off here. Only a confirmed bug report (the team's triage) or an idea the team accepted (Planned, Building
// or Done, not a duplicate or spam) credits anyone, and only by display name: never a handle, photo, email or link, and
// never AI, demo, deleted or trashed accounts. With comments (changelog_comments) on, each item also has its comment,
// 👏 and ✓ Works for me counts; the comments themselves are for members.
//
// The Super Admin writes items as drafts, links them to bug reports and ideas, publishes, unpublishes and retires them.
// Every change is one Audit log line.
import { auditStatement, hideHibernatedSql, json, kitModuleOn, member, nowIso, readJson, requireLevel, superAdmin, anyone } from '../../../cloudflare/data/src/public.js';

const ID = 'changelog';
export const KINDS = Object.freeze(['fix', 'feature', 'improvement']);
const LINK_KINDS = ['bug', 'idea'];
const MAX_LINKS = 20;
const MAX_ITEMS = 100;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const isItemId = (s) => typeof s === 'string' && /^cl-[a-z0-9]{8,32}$/.test(s);
const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanBody = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000) : '');
/** A real calendar day, YYYY-MM-DD. */
export const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const team = (actor) => actor?.signedIn && !actor.viewAs && actor.role === 'super_admin';
const marks = (list, from = 1) => list.map((_, i) => `?${i + from}`).join(', ');
/** Members suspended or hibernated by Member actions never show on the page, nor hibernated ones (as elsewhere). The Super
 * Admin sees everyone, so the editor can tell who a fix would thank. */
const suspendedSql = (a) => ` and not exists (select 1 from member_status ms where ms.profile_id = ${a}.id and ms.state in ('hibernated', 'suspended'))`;
export async function hiddenPeopleSql(env, actor, a) {
  if (team(actor)) return '';
  return `${await hideHibernatedSql(env, actor, a)}${suspendedSql(a)}`;
}

/** The links as given, checked: at most twenty, each a bug report or an idea by its id, no repeats. Undefined when bad. */
export function cleanLinks(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_LINKS) return undefined;
  const out = [];
  for (const l of raw) {
    if (!LINK_KINDS.includes(l?.kind) || !isUuid(l?.id)) return undefined;
    if (!out.some((x) => x.kind === l.kind && x.id === l.id.toLowerCase())) out.push({ kind: l.kind, id: l.id.toLowerCase() });
  }
  return out;
}

/**
 * Who each item credits: { itemId: [{ profile_id, name }] }, in the order they reported, and how many more turned credit
 * off. Confirmed bug reports and accepted ideas only; real people only.
 */
export async function creditsOf(env, itemIds, actor = null) {
  const out = new Map(itemIds.map((id) => [id, { names: [], hidden: 0 }]));
  if (!itemIds.length) return out;
  const hidden = await hiddenPeopleSql(env, actor, 'p');
  const { results } = await env.DB.prepare(`select l.item_id, p.id as profile_id, p.display_name as name, coalesce(cp.hide_credit, 0) as hide, min(x.at) as first_at from changelog_links l
      join (
        select 'bug' as kind, id, reporter_id as who, created_at as at from bug_reports where triage = 'confirmed'
        union all
        select 'idea', id, author_id, created_at from feature_suggestions where status in ('planned', 'building', 'done') and triage is null
      ) x on x.kind = l.source_kind and x.id = l.source_id
      join profiles p on p.id = x.who
      left join changelog_prefs cp on cp.profile_id = p.id
    where l.item_id in (${marks(itemIds)}) and p.is_ai = 0 and p.is_demo = 0 and p.deleted_at is null and p.trashed_at is null${hidden}
    group by l.item_id, p.id order by first_at`).bind(...itemIds).all();
  for (const r of results) {
    const c = out.get(r.item_id);
    if (r.hide === 1) c.hidden += 1;
    else c.names.push({ profile_id: r.profile_id, name: r.name });
  }
  return out;
}

/** Comment, 👏 and ✓ Works for me counts, and the member's own 👏 and ✓, when comments are on. */
async function reactionsOf(env, actor, ids) {
  const counts = new Map(ids.map((id) => [id, { comments: 0, claps: 0, works: 0 }]));
  const mine = new Map(ids.map((id) => [id, { clapped: false, works: false }]));
  if (!ids.length) return { counts, mine };
  const q = async (sql, ...extra) => (await env.DB.prepare(sql).bind(...ids, ...extra).all()).results;
  const hidden = await hiddenPeopleSql(env, actor, 'p');
  for (const r of await q(`select c.item_id, count(*) as n from changelog_comments c join profiles p on p.id = c.author_id
    where c.deleted_at is null and p.deleted_at is null and p.trashed_at is null${hidden} and c.item_id in (${marks(ids)}) group by c.item_id`)) counts.get(r.item_id).comments = r.n;
  for (const r of await q(`select item_id, count(*) as n from changelog_claps where item_id in (${marks(ids)}) group by item_id`)) counts.get(r.item_id).claps = r.n;
  for (const r of await q(`select item_id, count(*) as n from changelog_works where item_id in (${marks(ids)}) group by item_id`)) counts.get(r.item_id).works = r.n;
  if (actor?.signedIn) {
    const me = `?${ids.length + 1}`;
    for (const r of await q(`select item_id from changelog_claps where item_id in (${marks(ids)}) and profile_id = ${me}`, actor.id)) mine.get(r.item_id).clapped = true;
    for (const r of await q(`select item_id from changelog_works where item_id in (${marks(ids)}) and profile_id = ${me}`, actor.id)) mine.get(r.item_id).works = true;
  }
  return { counts, mine };
}

/**
 * GET /m/changelog/items (anyone): the published items, newest first, with who they credit. The Super Admin also gets
 * drafts and retired items, each item's links, and how many people turned credit off.
 */
async function list({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const editor = team(actor);
  const { results: items } = await env.DB.prepare(`select id, kind, title, body, shipped_on, published_at, retired_at from changelog_items
    ${editor ? '' : 'where published_at is not null and retired_at is null'} order by shipped_on desc, created_at desc limit ${MAX_ITEMS}`).all();
  const ids = items.map((i) => i.id);
  const credits = await creditsOf(env, ids, actor);
  const comments = await kitModuleOn(env, 'changelog_comments');
  const { counts, mine } = comments ? await reactionsOf(env, actor, ids) : { counts: null, mine: null };
  const links = editor && ids.length ? (await env.DB.prepare(`select item_id, source_kind, source_id from changelog_links where item_id in (${marks(ids)})`).bind(...ids).all()).results : [];
  const signedIn = Boolean(actor?.signedIn);
  return json({
    can_edit: editor, comments_on: comments, signed_in: signedIn,
    items: items.map((i) => ({
      id: i.id, kind: i.kind, title: i.title, body: i.body, shipped_on: i.shipped_on,
      published: Boolean(i.published_at), retired: Boolean(i.retired_at),
      // Guests and members get names only; the Super Admin also sees whose they are and how many asked not to be named.
      credits: credits.get(i.id).names.map((c) => (editor ? { profile_id: c.profile_id, name: c.name } : { name: c.name })),
      ...(editor ? { credits_hidden: credits.get(i.id).hidden, links: links.filter((l) => l.item_id === i.id).map((l) => ({ kind: l.source_kind, id: l.source_id })) } : {}),
      ...(comments ? { counts: counts.get(i.id), ...(signedIn ? { mine: mine.get(i.id) } : {}) } : {}),
    })),
  });
}

/** GET /m/changelog/me (signed in): whether the member turned public credit off. */
async function myCredit({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const row = await env.DB.prepare('select hide_credit from changelog_prefs where profile_id = ?1').bind(actor.id).first();
  return json({ hide_credit: row?.hide_credit === 1 });
}

/** PUT /m/changelog/me/credit { hide } (signed in): turns the member's public credit off (true) or back on (false). */
async function setCredit({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const b = await readJson(request);
  if (typeof b.hide !== 'boolean') return refused('Say whether to show your name.');
  await env.DB.prepare(`insert into changelog_prefs (profile_id, hide_credit, updated_at) values (?1, ?2, ?3)
    on conflict (profile_id) do update set hide_credit = excluded.hide_credit, updated_at = excluded.updated_at`).bind(actor.id, b.hide ? 1 : 0, nowIso()).run();
  return json({ hide_credit: b.hide });
}

// Super Admin --------------------------------------------------------------------------------------------------------

function itemFields(b, { partial }) {
  const out = {};
  if (!partial || b.kind !== undefined) {
    if (!KINDS.includes(b.kind)) return { error: 'Choose fix, feature or improvement.' };
    out.kind = b.kind;
  }
  if (!partial || b.title !== undefined) {
    out.title = clean(b.title, 120);
    if (!out.title) return { error: 'Give the item a short title.' };
  }
  if (!partial || b.body !== undefined) out.body = cleanBody(b.body);
  if (!partial || b.shipped_on !== undefined) {
    if (!isDay(b.shipped_on)) return { error: 'Give the day it shipped as a date.' };
    out.shipped_on = b.shipped_on;
  }
  return { out };
}

/** The links that name a real bug report or idea; the rest are refused. */
async function checkLinks(env, links) {
  for (const l of links) {
    const table = l.kind === 'bug' ? 'bug_reports' : 'feature_suggestions';
    if (!(await env.DB.prepare(`select 1 from ${table} where id = ?1`).bind(l.id).first())) return `That ${l.kind === 'bug' ? 'bug report' : 'idea'} isn’t here: ${l.id}`;
  }
  return null;
}
const linkStatements = (env, itemId, links) => [
  env.DB.prepare('delete from changelog_links where item_id = ?1').bind(itemId),
  ...links.map((l) => env.DB.prepare('insert into changelog_links (item_id, source_kind, source_id) values (?1, ?2, ?3)').bind(itemId, l.kind, l.id)),
];
const itemOf = (env, id) => (isItemId(id) ? env.DB.prepare('select * from changelog_items where id = ?1').bind(id).first() : null);

/** POST /m/changelog/items { kind, title, body?, shipped_on, links? } (Super Admin): adds an item as a draft. Audited. */
async function addItem({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const b = await readJson(request, 32 * 1024);
  const { out, error } = itemFields(b, { partial: false });
  if (error) return refused(error);
  const links = cleanLinks(b.links);
  if (!links) return refused('Link up to twenty bug reports or ideas by their ids.');
  const bad = await checkLinks(env, links);
  if (bad) return refused(bad);
  const id = `cl-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into changelog_items (id, kind, title, body, shipped_on, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, out.kind, out.title, out.body, out.shipped_on, actor.id, at),
    ...linkStatements(env, id, links),
    auditStatement(env, actor.id, 'members', 'Changelog item added', { kind: 'changelog_item', target: id, action: 'changelog_add', after: { ...out, links } }),
  ]);
  return json({ id, ...out, links, published: false, retired: false });
}

/** PUT /m/changelog/items/:id { kind?, title?, body?, shipped_on?, links? } (Super Admin): changes an item. Audited. */
async function editItem({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await itemOf(env, params.id);
  if (!was) return refused('That item isn’t here.', 404);
  const b = await readJson(request, 32 * 1024);
  const { out, error } = itemFields(b, { partial: true });
  if (error) return refused(error);
  const links = b.links === undefined ? null : cleanLinks(b.links);
  if (links === undefined) return refused('Link up to twenty bug reports or ideas by their ids.');
  if (links) {
    const bad = await checkLinks(env, links);
    if (bad) return refused(bad);
  }
  const keys = Object.keys(out);
  if (!keys.length && !links) return refused('Nothing to change.');
  const before = (await env.DB.prepare('select source_kind as kind, source_id as id from changelog_links where item_id = ?1').bind(was.id).all()).results;
  const at = nowIso();
  await env.DB.batch([
    ...(keys.length ? [env.DB.prepare(`update changelog_items set ${keys.map((k, i) => `${k} = ?${i + 4}`).join(', ')}, updated_by = ?2, updated_at = ?3 where id = ?1`)
      .bind(was.id, actor.id, at, ...keys.map((k) => out[k]))] : [env.DB.prepare('update changelog_items set updated_by = ?2, updated_at = ?3 where id = ?1').bind(was.id, actor.id, at)]),
    ...(links ? linkStatements(env, was.id, links) : []),
    auditStatement(env, actor.id, 'members', 'Changelog item changed', { kind: 'changelog_item', target: was.id, action: 'changelog_edit',
      before: { ...Object.fromEntries(keys.map((k) => [k, was[k]])), ...(links ? { links: before } : {}) }, after: { ...out, ...(links ? { links } : {}) } }),
  ]);
  return json({ id: was.id, ...out, ...(links ? { links } : {}) });
}

/** POST /m/changelog/items/:id/publish { published } (Super Admin): shows an item on the public page, or takes it off. Audited. */
async function publishItem({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await itemOf(env, params.id);
  if (!was) return refused('That item isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.published !== 'boolean') return refused('Say whether to publish it or take it off the page.');
  if (b.published && was.retired_at) return refused('Put the item back before publishing it.', 409);
  if (Boolean(was.published_at) === b.published) return json({ id: was.id, published: b.published });
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update changelog_items set published_at = ?2, published_by = ?3 where id = ?1').bind(was.id, b.published ? at : null, b.published ? actor.id : null),
    auditStatement(env, actor.id, 'members', b.published ? 'Changelog item published' : 'Changelog item unpublished', { kind: 'changelog_item', target: was.id,
      action: b.published ? 'changelog_publish' : 'changelog_unpublish', before: { published: Boolean(was.published_at) }, after: { published: b.published, title: was.title } }),
  ]);
  return json({ id: was.id, published: b.published });
}

/** POST /m/changelog/items/:id/retire { retired } (Super Admin): retires an item (it leaves the page) or puts it back as a draft. Audited. */
async function retireItem({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const was = await itemOf(env, params.id);
  if (!was) return refused('That item isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.retired !== 'boolean') return refused('Say whether to retire it or put it back.');
  if (Boolean(was.retired_at) === b.retired) return json({ id: was.id, retired: b.retired });
  const at = nowIso();
  await env.DB.batch([
    // Retiring unpublishes; putting back leaves it a draft to publish again.
    env.DB.prepare('update changelog_items set retired_at = ?2, retired_by = ?3, published_at = case when ?2 is null then published_at else null end where id = ?1')
      .bind(was.id, b.retired ? at : null, b.retired ? actor.id : null),
    auditStatement(env, actor.id, 'members', b.retired ? 'Changelog item retired' : 'Changelog item put back', { kind: 'changelog_item', target: was.id,
      action: b.retired ? 'changelog_retire' : 'changelog_restore', before: { retired: Boolean(was.retired_at), published: Boolean(was.published_at) }, after: { retired: b.retired, title: was.title } }),
  ]);
  return json({ id: was.id, retired: b.retired });
}

export const routes = [
  { method: 'GET', path: '/m/changelog/items', module: ID, allow: anyone, handler: list },
  { method: 'GET', path: '/m/changelog/me', module: ID, allow: member, handler: myCredit },
  { method: 'PUT', path: '/m/changelog/me/credit', module: ID, allow: member, handler: setCredit },
  { method: 'POST', path: '/m/changelog/items', module: ID, allow: superAdmin, handler: addItem },
  { method: 'PUT', path: '/m/changelog/items/:id', module: ID, allow: superAdmin, handler: editItem },
  { method: 'POST', path: '/m/changelog/items/:id/publish', module: ID, allow: superAdmin, handler: publishItem },
  { method: 'POST', path: '/m/changelog/items/:id/retire', module: ID, allow: superAdmin, handler: retireItem },
];
