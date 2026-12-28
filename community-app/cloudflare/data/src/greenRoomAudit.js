// R-003 for Green Rooms (owner, Dec 14, 2026: "everything the Super Admin does is audited"). Every write a Super Admin makes
// inside a Green Room they don't host is written to audit_log, whichever route made it: editing the room (name, picture,
// banner, About, settings, Room switches), adding or removing members, posting, hiding or trashing posts, comments and
// Room Chat messages, answering join requests, and trashing the room. src/index.js asks greenRoomTarget before the
// handler runs (a deleted post can't be traced afterwards) and writes the line only when the handler succeeded.
// The line holds ids and the route only, never message or post text.
import { superAdminPasses } from './policies.js';
import { auditStatement } from './audit.js';

const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
/** Routes whose handler writes its own, fuller audit line (greenRooms.js answer), so this one stays quiet. */
const OWN_AUDIT = new Set(['/green-room-requests/:id/answer']);
/** Writes that change nothing in the room for anyone else. */
const NOT_ACTIONS = new Set(['/spaces/:id/read']);

async function bodyOf(request) {
  try { const text = await request.clone().text(); return text ? JSON.parse(text) : {}; } catch { return {}; }
}
const postSpace = async (env, id) => (isId(id) ? (await env.DB.prepare('select space_id from posts where id = ?1').bind(id).first())?.space_id ?? null : null);
const commentSpace = async (env, id) => (isId(id) ? (await env.DB.prepare('select p.space_id from comments c join posts p on p.id = c.post_id where c.id = ?1').bind(id).first())?.space_id ?? null : null);

/** The room a route touches, with the ids it names: { spaceId, ids }, or null. */
async function touched(env, route, params, request) {
  const p = route.path;
  if (/^\/(admin\/|billing\/)?spaces\/:id(\/|$)/.test(p) || /^\/green-rooms\/:id(\/|$)/.test(p)) {
    return { spaceId: params.id, ids: { ...(params.msg ? { message: params.msg } : {}), ...(params.pid ? { member: params.pid } : {}), ...(params.module ? { module: params.module } : {}) } };
  }
  if (p.startsWith('/posts/:id')) return { spaceId: await postSpace(env, params.id), ids: { post: params.id } };
  if (p.startsWith('/comments/:id')) return { spaceId: await commentSpace(env, params.id), ids: { comment: params.id } };
  if (p === '/posts') {
    const b = await bodyOf(request);
    return isId(b.audience) ? { spaceId: b.audience, ids: {} } : null;
  }
  if (p === '/reports/:id/resolve') {
    const r = isId(params.id) ? await env.DB.prepare('select post_id, comment_id, space_id from reports where id = ?1').bind(params.id).first() : null;
    return r ? { spaceId: r.space_id ?? (await postSpace(env, r.post_id)), ids: { report: params.id, post: r.post_id, ...(r.comment_id ? { comment: r.comment_id } : {}) } } : null;
  }
  if (p === '/trash' || p === '/trash/:id/restore' || p === '/trash/:id/purge') {
    let kind; let item;
    if (p === '/trash') ({ kind, item } = await bodyOf(request));
    else {
      const t = isId(params.id) ? await env.DB.prepare('select kind, item_id from trash_items where id = ?1').bind(params.id).first() : null;
      kind = t?.kind; item = t?.item_id;
    }
    const spaceId = kind === 'space' ? item : kind === 'post' ? await postSpace(env, item) : kind === 'comment' ? await commentSpace(env, item) : null;
    return spaceId ? { spaceId, ids: { [kind]: item } } : null;
  }
  return null;
}

/**
 * Before a write: the Green Room it touches when the actor is a Super Admin who doesn't host it, else null. Reads only.
 */
export async function greenRoomTarget(env, actor, route, params, request) {
  if (request.method === 'GET' || !superAdminPasses(actor) || OWN_AUDIT.has(route.path) || NOT_ACTIONS.has(route.path)) return null;
  const t = await touched(env, route, params, request);
  if (!t?.spaceId || !isId(t.spaceId)) return null;
  const s = await env.DB.prepare('select id, name, green_room_of from spaces where id = ?1').bind(t.spaceId).first();
  if (!s?.green_room_of || s.green_room_of === actor.id) return null;
  if (await env.DB.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(s.id, actor.id).first()) return null;
  return { space: s, ids: t.ids };
}

/** After a successful write: the audit line. Ids and the route only. */
export async function auditGreenRoomAction(env, actor, target, route, request) {
  const key = `${request.method} ${route.path}`;
  await auditStatement(env, actor.id, 'green_room', `Super Admin action in ${target.space.name}: ${key}`, {
    kind: 'space', target: target.space.id, action: 'super_admin_action', detail: { route: key, space: target.space.id, ...target.ids },
  }).run();
}
