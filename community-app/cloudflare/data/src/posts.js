// Reading posts with the same rules as Supabase (the "read posts you are allowed to" and "trashed posts are hidden"
// rules, private.can_see_post, private.can_moderate_space and friends), returned in the PostRow shape supabaseApi.ts
// already maps, so the app's toPost and toMember work unchanged.
import { demoOn, rolesOf } from './profiles.js';
import { commentReactionsOn } from './modules.js';

const staffRole = (role) => role === 'moderator' || role === 'super_admin';

/** Who is reading, with what the rules need: role, deleted or trashed, demo content on, and the Spaces they moderate. */
export async function viewerOf(env, actor) {
  const demo = await demoOn(env);
  if (!actor.signedIn) return { id: null, signedIn: false, role: 'visitor', staff: false, superAdmin: false, demo, moderates: new Set(), gone: false, isAi: false, tier: null };
  // View as Space Admin (SA-001): the moderator of every Space, as a Room Admin is of theirs. Look-only (index.js).
  const allRooms = actor.viewAsRole === 'space_admin';
  const [me, mods] = await Promise.all([
    env.DB.prepare('select deleted_at, trashed_at, is_ai, tier, display_name from profiles where id = ?1').bind(actor.id).first(),
    allRooms ? env.DB.prepare('select id as space_id from spaces where trashed_at is null').all()
      : env.DB.prepare('select space_id from space_moderators where profile_id = ?1').bind(actor.id).all(),
  ]);
  return {
    id: actor.id, signedIn: true, role: actor.role, staff: staffRole(actor.role), superAdmin: actor.role === 'super_admin', demo,
    // Viewing as a member level drops Room moderator rights too (Code check L1); viewing as Space Admin gives them for every Space.
    moderates: actor.viewAs && !allRooms ? new Set() : new Set(mods.results.map((r) => r.space_id)), allRooms,
    gone: Boolean(me?.deleted_at || me?.trashed_at), isAi: me?.is_ai === 1,
    tier: actor.viewAs ?? me?.tier ?? null, name: me?.display_name ?? 'a member',
    // A Super Admin viewing the site as a member level: a plain member of that tier for every read (Joey, Nov 28).
    viewAs: actor.viewAs ?? null, viewAsRole: actor.viewAsRole ?? null,
  };
}

/** private.can_moderate_space */
export const canModerateSpace = (v, spaceId) => v.staff || (spaceId != null && v.moderates.has(spaceId));

/**
 * Inside a Room the way a member is, without a membership row: its own moderators (its "Room Admin") and Super Admins
 * (Joey, Nov 29: "I am the admin for Indie film lab section. its asking me to Apply to Join the Lab"). They read the
 * Room's posts and take part like members. Member counts and member lists stay real members. View as drops it: the
 * actor is then a plain member, and viewerOf empties moderates.
 */
export const looksAfterSpace = (v, spaceId) => Boolean(v.signedIn && (v.superAdmin || (spaceId != null && v.moderates.has(spaceId))));

/** looksAfterSpace or a membership row, as SQL over the column holding the Room's id; ?1 is the reader's id. */
export const insideSpaceSql = (v, col) => `(${col} in (select space_id from space_members where profile_id = ?1)
        or ${v.signedIn && (v.superAdmin || v.allRooms) ? 1 : 0} = 1${v.viewAs ? '' : ` or ${col} in (select space_id from space_moderators where profile_id = ?1)`})`;

/**
 * The read rule for posts as SQL over posts p, profiles a (author) and spaces s (left join). ?1 is the reader's id
 * (null for visitors). A post by someone the reader can't see (a demo person while demo content is off) comes back
 * with no author, as Supabase's empty author join did, and the app leaves it out while still counting the row.
 */
export function readablePostSql(v, { ownRooms = false } = {}) {
  const staff = v.staff ? 1 : 0;
  // View as Space Admin (SA-001): a moderator of every Space, so inside any Space, never outside one.
  const modSpace = v.allRooms ? '(p.space_id is not null)' : `(${staff} = 1 or p.space_id in (select space_id from space_moderators where profile_id = ?1))`;
  return `p.trashed_at is null and a.trashed_at is null and (s.id is null or s.trashed_at is null)
    and (p.visibility = 'public' or (p.visibility = 'members' and ${v.signedIn ? 1 : 0} = 1)
      or (p.visibility = 'space' and ${ownRooms ? "p.space_id in (select space_id from space_members where profile_id = ?1)" : insideSpaceSql(v, 'p.space_id')}))
    and (p.space_id is null or coalesce((select sm.enabled from space_modules sm where sm.space_id = p.space_id and sm.module_id = 'activity'), 1) = 1 or ${modSpace})
    and (p.hidden_at is null or ${modSpace})`;
}

const POST_FROM = 'from posts p join profiles a on a.id = p.author_id left join spaces s on s.id = p.space_id';

/**
 * Raw post rows the reader may see, filtered further by `extra` (SQL using ?2 onwards). opts.ownRooms: Room posts only
 * from Rooms the reader is a member of, for the home feed, search and trending tags; a Room's moderators and Super
 * Admins read inside a Room they look after on that Room's page and posts, not all over their home feed (Governor 106).
 */
export async function readablePosts(env, v, extra = '', binds = [], tail = '', opts = {}) {
  const sql = `select p.* ${POST_FROM} where ${readablePostSql(v, opts)} ${extra ? 'and ' + extra : ''} ${tail}`;
  return (await env.DB.prepare(sql).bind(v.id, ...binds).all()).results;
}

/** private.can_see_post, returning the raw row (or null). */
export async function seePost(env, v, postId) {
  return (await readablePosts(env, v, 'p.id = ?2', [postId]))[0] ?? null;
}

/** Runs `sql` with an "in (...)" list of ids in chunks D1 accepts; `sql` has {ids} where the list goes. */
export async function byIds(env, sql, ids, binds = []) {
  const out = [];
  const list = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < list.length; i += 80) {
    const chunk = list.slice(i, i + 80);
    const marks = chunk.map((_, k) => '?' + (binds.length + k + 1)).join(',');
    out.push(...(await env.DB.prepare(sql.replace('{ids}', marks)).bind(...binds, ...chunk).all()).results);
  }
  return out;
}

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);

/** Author cards (supabaseApi.ts AUTHOR_CARD), keyed by id. Hidden people (trashed, or demo while it's off) are left out. */
export async function authorCards(env, v, ids) {
  const rows = await byIds(env, 'select id, handle, display_name, avatar, platform_role, is_ai, ai_tag, is_demo, trashed_at from profiles where id in ({ids})', ids);
  const visible = rows.filter((r) => (!r.trashed_at || r.id === v.id) && (r.is_demo !== 1 || v.demo));
  const roles = await rolesOf(env, visible.map((r) => r.id));
  return new Map(visible.map((r) => [r.id, {
    id: r.id, handle: r.handle, display_name: r.display_name, avatar: parse(r.avatar), platform_role: r.platform_role,
    is_ai: r.is_ai === 1, ai_tag: r.ai_tag === 1, profile_roles: roles.get(r.id) ?? [],
  }]));
}

/** Space rows (supabaseApi.ts SPACE_SELECT): every column, the moderators and the module switches. */
export async function spaceRows(env, ids) {
  if (!ids.length) return new Map();
  const [spaces, mods, modules] = await Promise.all([
    byIds(env, 'select * from spaces where id in ({ids})', ids),
    byIds(env, 'select space_id, profile_id from space_moderators where space_id in ({ids})', ids),
    byIds(env, 'select space_id, module_id, enabled from space_modules where space_id in ({ids})', ids),
  ]);
  // Green Rooms (greenRooms.js): the host's name, for the room's localized title in the app.
  const hostIds = [...new Set(spaces.map((s) => s.green_room_of).filter(Boolean))];
  const hostNames = new Map(hostIds.length ? (await byIds(env, 'select id, display_name from profiles where id in ({ids})', hostIds)).map((p) => [p.id, p.display_name]) : []);
  return new Map(spaces.map((s) => [s.id, {
    ...s, ...(s.green_room_of ? { green_room_host_name: hostNames.get(s.green_room_of) ?? null } : {}), cover: parse(s.cover), icon: parse(s.icon), topics: parse(s.topics), show_avatar: s.show_avatar === 1, is_demo: s.is_demo === 1,
    space_moderators: mods.filter((m) => m.space_id === s.id).map((m) => ({ profile_id: m.profile_id })),
    space_modules: modules.filter((m) => m.space_id === s.id).map((m) => ({ module_id: m.module_id, enabled: m.enabled === 1 })),
  }]));
}

/** A comment row with its author card, as the app reads it, and its reactions when comment reactions are on. */
export const commentRow = (c, cards, reactions) => ({
  id: c.id, post_id: c.post_id, author_id: c.author_id, body: c.body, created_at: c.created_at, edited_at: c.edited_at, hidden_at: c.hidden_at,
  lang: c.lang ?? null, author: cards.get(c.author_id) ?? null,
  ...(reactions ? { reactions: reactions.filter((r) => r.comment_id === c.id).map((r) => ({ profile_id: r.profile_id, kind: r.kind })) } : {}),
});

/**
 * Reactions on these posts' comments, or null while the comment_reactions switch is off. A missing table (the Worker
 * deployed before migrations/0010_comment_reactions.sql ran) reads as no reactions, so the feed keeps working.
 */
async function commentReactionRows(env, ids) {
  if (!(await commentReactionsOn(env))) return null;
  try {
    return await byIds(env, `select cr.comment_id, cr.profile_id, cr.kind from comment_reactions cr
      join comments c on c.id = cr.comment_id where c.post_id in ({ids})`, ids);
  } catch (e) {
    if (/no such table/i.test(String(e?.message ?? e))) return [];
    throw e;
  }
}

/** Raw posts the reader may see, filled out to the app's PostRow shape, in the same order. */
export async function hydratePosts(env, v, posts) {
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const [comments, reactions, mentions, everyone, spaces, commentReactions] = await Promise.all([
    byIds(env, `select c.* from comments c join profiles ca on ca.id = c.author_id
      where c.post_id in ({ids}) and c.trashed_at is null and ca.trashed_at is null order by c.created_at`, ids),
    byIds(env, 'select post_id, profile_id, kind from reactions where post_id in ({ids})', ids),
    byIds(env, `select m.post_id, m.profile_id, m.comment_id, m.removed_at, pr.handle, pr.is_demo, pr.trashed_at from mentions m
      left join profiles pr on pr.id = m.profile_id where m.post_id in ({ids})`, ids),
    byIds(env, 'select post_id, comment_id from everyone_mentions where post_id in ({ids})', ids),
    spaceRows(env, [...new Set(posts.map((p) => p.space_id).filter(Boolean))]),
    commentReactionRows(env, ids),
  ]);
  const bySpace = new Map(posts.map((p) => [p.id, p.space_id]));
  const shown = comments.filter((c) => c.hidden_at === null || canModerateSpace(v, bySpace.get(c.post_id)));
  const cards = await authorCards(env, v, [...posts.map((p) => p.author_id), ...shown.map((c) => c.author_id)]);
  return posts.map((p) => ({
    ...p, media: parse(p.media), pinned: p.pinned === 1,
    author: cards.get(p.author_id) ?? null,
    space: p.space_id ? spaces.get(p.space_id) ?? null : null,
    comments: shown.filter((c) => c.post_id === p.id).map((c) => commentRow(c, cards, commentReactions)),
    reactions: reactions.filter((r) => r.post_id === p.id).map((r) => ({ profile_id: r.profile_id, kind: r.kind })),
    mentions: mentions.filter((m) => m.post_id === p.id).map((m) => ({
      profile_id: m.profile_id, comment_id: m.comment_id, removed_at: m.removed_at,
      profile: m.handle && !m.trashed_at && (m.is_demo !== 1 || v.demo) ? { handle: m.handle } : null,
    })),
    everyone_mentions: everyone.filter((e) => e.post_id === p.id).map((e) => ({ comment_id: e.comment_id })),
  }));
}

/** One post the reader may see, as a PostRow, or null. */
export async function loadPost(env, v, postId) {
  const row = await seePost(env, v, postId);
  return row ? (await hydratePosts(env, v, [row]))[0] : null;
}
