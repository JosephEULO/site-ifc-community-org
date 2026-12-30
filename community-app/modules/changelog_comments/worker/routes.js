// Comments, 👏 and ✓ Works for me on the /changelog (changelog_comments; PILOT-CL-001; docs/beta/BETA-PROGRAM.md build
// step 6). Mounted by `pnpm gen:modules`. The switch (and its parent, the changelog) is checked before the handler runs
// (moduleGate.js, a missing row reads OFF) and again by requireLevel. Uses the data service only through its public door.
//
// Members only (guests see counts on the changelog itself): read and write comments on a published item, add or take
// back 👏, and tap ✓ Works for me on a fix. With Pilot points on, ✓ Works for me earns "Fix checked" (2, raised by the
// multiplier in effect) once per member and item, through the ledger; taking it back takes the points back. A member
// turns their own comment into a bug report (⚠ Report as bug): the same report Report a bug files, within its ten a day.
// Comments by the team (moderators and Super Admins) are marked so the page can highlight them. A member deletes their
// own comment; the team deletes any.
import {
  fileBugFromText, hideHibernatedSql, json, member, nowIso, readJson, recordFixCheckedPoints, requireLevel, takeBackFixCheckedPoints,
} from '../../../cloudflare/data/src/public.js';

const ID = 'changelog_comments';
/** Comments a member can post in a day (UTC), across every item. */
export const COMMENTS_PER_DAY = 30;
const PAGE = 200;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isItemId = (s) => typeof s === 'string' && /^cl-[a-z0-9]{8,32}$/.test(s);
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const cleanBody = (s) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000) : '');
const isTeam = (actor) => !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin');

/**
 * Whose comments this viewer doesn't see: anyone they blocked or who blocked them, suspended members, and hibernated
 * members as elsewhere on the site. The team sees every comment, so it can moderate them.
 */
async function hiddenAuthorsSql(env, actor, a) {
  if (isTeam(actor)) return '';
  return `${await hideHibernatedSql(env, actor, a)}
    and not exists (select 1 from member_status ms where ms.profile_id = ${a}.id and ms.state in ('hibernated', 'suspended'))
    and not exists (select 1 from member_blocks bx where (bx.blocker_id = ?2 and bx.blocked_id = ${a}.id) or (bx.blocker_id = ${a}.id and bx.blocked_id = ?2))`;
}

/** A published, live item (the only ones members can talk about), or null. */
const liveItem = (env, id) => (isItemId(id)
  ? env.DB.prepare('select id, kind, title from changelog_items where id = ?1 and published_at is not null and retired_at is null').bind(id).first() : null);

/** GET /m/changelog-comments/items/:id/comments (signed in): an item's comments, oldest first, with team replies marked. */
async function comments({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const item = await liveItem(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  const hidden = await hiddenAuthorsSql(env, actor, 'p');
  const { results } = await env.DB.prepare(`select c.id, c.author_id, c.body, c.bug_report_id, c.created_at, p.display_name, p.handle, p.platform_role
    from changelog_comments c join profiles p on p.id = c.author_id
    where c.item_id = ?1 and c.deleted_at is null and p.deleted_at is null and p.trashed_at is null${hidden}
    order by c.created_at limit ${PAGE}`).bind(...(hidden ? [item.id, actor.id] : [item.id])).all();
  const staff = isTeam(actor);
  return json(results.map((r) => ({
    id: r.id, body: r.body, created_at: r.created_at, name: r.display_name, handle: r.handle,
    team: r.platform_role === 'moderator' || r.platform_role === 'super_admin',
    mine: r.author_id === actor.id, reported: Boolean(r.bug_report_id),
    can_delete: r.author_id === actor.id || staff, can_report: r.author_id === actor.id && !r.bug_report_id,
  })));
}

/** POST /m/changelog-comments/items/:id/comments { body } (signed in): adds a comment. Thirty a day. */
async function addComment({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const item = await liveItem(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  const body = cleanBody((await readJson(request)).body);
  if (!body) return refused('Write something first.');
  const day = nowIso().slice(0, 10);
  const today = (await env.DB.prepare('select count(*) as n from changelog_comments where author_id = ?1 and substr(created_at, 1, 10) = ?2').bind(actor.id, day).first()).n;
  if (today >= COMMENTS_PER_DAY) return refused('That’s a lot of comments today. Thank you! Please come back tomorrow.', 429);
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.prepare('insert into changelog_comments (id, item_id, author_id, body, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, item.id, actor.id, body, at).run();
  return json({ id, body, created_at: at, team: isTeam(actor), mine: true, reported: false, can_delete: true, can_report: true });
}

/** DELETE /m/changelog-comments/comments/:id (signed in): the author, or the team, deletes a comment. */
async function deleteComment({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const c = isUuid(params.id) ? await env.DB.prepare('select id, author_id, deleted_at from changelog_comments where id = ?1').bind(params.id).first() : null;
  if (!c || c.deleted_at) return refused('That comment isn’t here.', 404);
  if (c.author_id !== actor.id && !isTeam(actor)) return refused('Only the person who wrote it, or the team, can delete a comment.', 403);
  await env.DB.prepare('update changelog_comments set deleted_at = ?2, deleted_by = ?3 where id = ?1').bind(c.id, nowIso(), actor.id).run();
  return json({ id: c.id, deleted: true });
}

/**
 * POST /m/changelog-comments/comments/:id/report-bug (the comment's author): files the comment as a bug report, once.
 * Answers { id, bug_report_id }.
 */
async function reportBug({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const c = isUuid(params.id) ? await env.DB.prepare(`select c.id, c.author_id, c.body, c.bug_report_id, c.deleted_at, i.title from changelog_comments c
    join changelog_items i on i.id = c.item_id where c.id = ?1`).bind(params.id).first() : null;
  if (!c || c.deleted_at) return refused('That comment isn’t here.', 404);
  if (c.author_id !== actor.id) return refused('Only the person who wrote a comment can report it as a bug.', 403);
  if (c.bug_report_id) return refused('You already reported this one as a bug.', 409);
  const filed = await fileBugFromText(env, actor.id, { what: c.body, where: `Changelog: ${c.title}` });
  if (filed.error) return refused(filed.error, 429);
  await env.DB.prepare('update changelog_comments set bug_report_id = ?2 where id = ?1 and bug_report_id is null').bind(c.id, filed.id).run();
  return json({ id: c.id, bug_report_id: filed.id });
}

/** PUT /m/changelog-comments/items/:id/clap { on } (signed in): adds or takes back the member's 👏. Answers the count. */
async function clap({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const item = await liveItem(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  const b = await readJson(request);
  if (typeof b.on !== 'boolean') return refused('Say whether to add or take back your 👏.');
  await (b.on
    ? env.DB.prepare('insert or ignore into changelog_claps (item_id, profile_id, created_at) values (?1, ?2, ?3)').bind(item.id, actor.id, nowIso())
    : env.DB.prepare('delete from changelog_claps where item_id = ?1 and profile_id = ?2').bind(item.id, actor.id)).run();
  const n = (await env.DB.prepare('select count(*) as n from changelog_claps where item_id = ?1').bind(item.id).first()).n;
  return json({ id: item.id, clapped: b.on, claps: n });
}

/**
 * PUT /m/changelog-comments/items/:id/works { on } (signed in): ✓ Works for me on a fix, or taking it back. With Pilot
 * points on, the first tap records "Fix checked" (once per member and item); taking it back takes the points back.
 */
async function works({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const item = await liveItem(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  if (item.kind !== 'fix') return refused('✓ Works for me is for fixes.', 409);
  const b = await readJson(request);
  if (typeof b.on !== 'boolean') return refused('Say whether it works for you.');
  const sourceId = `${actor.id}:${item.id}`;
  let points = 0;
  if (b.on) {
    const r = await env.DB.prepare('insert or ignore into changelog_works (item_id, profile_id, created_at) values (?1, ?2, ?3)').bind(item.id, actor.id, nowIso()).run();
    if (r.meta?.changes) points = await recordFixCheckedPoints(env, { profileId: actor.id, sourceId });
  } else {
    const r = await env.DB.prepare('delete from changelog_works where item_id = ?1 and profile_id = ?2').bind(item.id, actor.id).run();
    if (r.meta?.changes) await takeBackFixCheckedPoints(env, { sourceId, by: actor.id });
  }
  const n = (await env.DB.prepare('select count(*) as n from changelog_works where item_id = ?1').bind(item.id).first()).n;
  return json({ id: item.id, works: b.on, count: n, points });
}

export const routes = [
  { method: 'GET', path: '/m/changelog-comments/items/:id/comments', module: ID, allow: member, handler: comments },
  { method: 'POST', path: '/m/changelog-comments/items/:id/comments', module: ID, allow: member, handler: addComment },
  { method: 'DELETE', path: '/m/changelog-comments/comments/:id', module: ID, allow: member, handler: deleteComment },
  { method: 'POST', path: '/m/changelog-comments/comments/:id/report-bug', module: ID, allow: member, handler: reportBug },
  { method: 'PUT', path: '/m/changelog-comments/items/:id/clap', module: ID, allow: member, handler: clap },
  { method: 'PUT', path: '/m/changelog-comments/items/:id/works', module: ID, allow: member, handler: works },
];
