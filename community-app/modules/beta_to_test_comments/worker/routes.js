// Pilot HQ › To test comments (beta_to_test_comments; PILOT-HQ-002). Mounted by `pnpm gen:modules`. Every route names
// this module and its access rule; the switch (and its parent, beta_hq) is checked before the handler runs (moduleGate.js,
// a missing row reads OFF) and again by requireLevel. A kit feature's parent must be a module, so To test's own switch
// (beta_to_test, also under Pilot HQ) is read here. Uses the data service only through its public door.
//
// One thread per To test item. A member reads the thread and posts plain-text comments (up to 1,000 characters, 30 a day);
// they can take down their own. Blocks count both ways, and suspended or hibernated members' comments are hidden. A Moderator or the Super Admin can take down anyone's (one Audit log line each). The
// Super Admin's and Moderators' comments are marked as the team's. Comments earn no points. The item itself is read from
// beta_to_test's table (this module's parent), never changed.
import {
  auditStatement, hideHibernatedSql, json, kitModuleOn, member, nowIso, readJson, requireLevel, scorecardOn,
} from '../../../cloudflare/data/src/public.js';

const ID = 'beta_to_test_comments';
export const MAX_BODY = 1000;
export const DAILY_LIMIT = 30;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isItemId = (s) => typeof s === 'string' && /^[a-z0-9-]{3,64}$/.test(s);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const team = (role) => role === 'super_admin' || role === 'moderator';

/**
 * The switch, its parent (Pilot HQ) and the member level, then To test and Pilot Builder points, which these threads need:
 * the gate checks a kit switch and its parent only. Null when the caller may go on.
 */
async function closed(env, actor) {
  return (await requireLevel(env, actor, ID))
    ?? ((await kitModuleOn(env, 'beta_to_test')) && (await scorecardOn(env)) ? null : OFF());
}

/** A comment's words: plain text, line breaks kept (at most one blank line in a row), trimmed, or '' when empty. */
export function cleanBody(s) {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Whose comments this viewer doesn't see: anyone they blocked or who blocked them, suspended or hibernated members (as
 * elsewhere on the site). The team (not in View as) sees every comment, so it can moderate them. Uses ?2 for the viewer.
 */
async function hiddenAuthorsSql(env, actor, a) {
  if (team(actor.role) && !actor.viewAs) return '';
  return `${await hideHibernatedSql(env, actor, a)}
    and not exists (select 1 from member_status ms where ms.profile_id = ${a}.id and ms.state in ('hibernated', 'suspended'))
    and not exists (select 1 from member_blocks bx where (bx.blocker_id = ?2 and bx.blocked_id = ${a}.id) or (bx.blocker_id = ${a}.id and bx.blocked_id = ?2))`;
}

async function itemOf(env, id) {
  return isItemId(id) ? env.DB.prepare('select id, phase_id, title, steps, link, retired_at from beta_to_test_items where id = ?1').bind(id).first() : null;
}

/** GET /m/beta-to-test-comments/items/:id (signed in): the item and its thread, oldest first. */
async function thread({ env, actor, params }) {
  const no = await closed(env, actor);
  if (no) return no;
  const item = await itemOf(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  const hidden = await hiddenAuthorsSql(env, actor, 'p');
  const { results } = await env.DB.prepare(`select c.id, c.body, c.created_at, c.profile_id, p.display_name, p.handle, p.platform_role
    from beta_to_test_comments c join profiles p on p.id = c.profile_id and p.deleted_at is null and p.trashed_at is null
    where c.item_id = ?1 and c.removed_at is null ${hidden} order by c.created_at, c.id`).bind(...(hidden ? [item.id, actor.id] : [item.id])).all();
  const mod = team(actor.role) && !actor.viewAs;
  return json({
    item: { id: item.id, phase_id: item.phase_id, title: item.title, steps: item.steps, link: item.link, retired: Boolean(item.retired_at) },
    can_moderate: mod,
    comments: results.map((c) => ({
      id: c.id, body: c.body, created_at: c.created_at,
      author: { name: c.display_name, handle: c.handle || null, team: team(c.platform_role) },
      mine: c.profile_id === actor.id,
      can_remove: c.profile_id === actor.id || mod,
    })),
  });
}

/** POST /m/beta-to-test-comments/items/:id { body } (signed in): adds a comment. */
async function add({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const item = await itemOf(env, params.id);
  if (!item) return refused('That item isn’t here.', 404);
  if (item.retired_at) return refused('That item was taken off the list, so its thread is closed.', 409);
  const b = await readJson(request);
  const body = cleanBody(b.body);
  if (!body) return refused('Write something first.');
  if (body.length > MAX_BODY) return refused(`A comment can be up to ${MAX_BODY} characters.`);
  const since = new Date(Date.now() - 864e5).toISOString();
  const today = (await env.DB.prepare('select count(*) as n from beta_to_test_comments where profile_id = ?1 and created_at > ?2').bind(actor.id, since).first()).n;
  if (today >= DAILY_LIMIT) return refused(`That’s ${DAILY_LIMIT} comments in a day. Try again in a few hours.`, 429);
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.prepare('insert into beta_to_test_comments (id, item_id, profile_id, body, created_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(id, item.id, actor.id, body, at).run();
  return json({ id, body, created_at: at });
}

/** POST /m/beta-to-test-comments/comments/:id/remove (signed in): its writer, a Moderator or the Super Admin takes it down. */
async function remove({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const c = isId(params.id) ? await env.DB.prepare('select id, item_id, profile_id, removed_at from beta_to_test_comments where id = ?1').bind(params.id).first() : null;
  if (!c || c.removed_at) return refused('That comment isn’t here.', 404);
  const own = c.profile_id === actor.id;
  if (!own && !team(actor.role)) return refused('Only its writer, a Moderator or the Super Admin can take a comment down.', 403);
  const at = nowIso();
  const out = [env.DB.prepare('update beta_to_test_comments set removed_at = ?2, removed_by = ?3 where id = ?1 and removed_at is null').bind(c.id, at, actor.id)];
  // Someone else's comment: one Audit log line (ids only, never the words).
  if (!own) {
    out.push(auditStatement(env, actor.id, 'members', 'Pilot To test comment taken down', { kind: 'beta_to_test_comment', target: c.id,
      action: 'beta_to_test_comment_remove', detail: { item_id: c.item_id, writer: c.profile_id } }));
  }
  await env.DB.batch(out);
  return json({ id: c.id, removed: true });
}

export const routes = [
  { method: 'GET', path: '/m/beta-to-test-comments/items/:id', module: ID, allow: member, handler: thread },
  { method: 'POST', path: '/m/beta-to-test-comments/items/:id', module: ID, allow: member, handler: add },
  { method: 'POST', path: '/m/beta-to-test-comments/comments/:id/remove', module: ID, allow: member, handler: remove },
];
