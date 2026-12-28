// The chapter wall (switch chapter_wall; owner, Dec 14, 2026: "chapter rooms and chapter group spaces get the same wall
// and interactive setup that Room spaces have"). The wall is the chapter's linked Space's own Activity: the same posts,
// replies, reactions, media, pinned posts, reports and moderation, through the same routes in content.js. This file adds
// only the chapter's rules on top, and only while the switch is on (a missing row reads as off):
//   - posting, replying and reacting there: the chapter's members and coordinators, and the Super Admin (R-003);
//   - chapter leads (its coordinators, who moderate its Room) also pin and unpin posts there, like site moderators;
//   - every post, reply and reaction there is written to the audit log (hiding, pinning, editing someone else's post,
//     reporting and resolving reports already are, in content.js);
//   - GET /chapters/:id/wall: what this reader gets on the chapter's page. Members read the whole wall through the Room
//     (mode "full"); others get a short read-only preview when the chapter allows guest preview, or nothing ("locked").
// Off, nothing here runs and every route behaves as before.
import { anyone } from '../policies.js';
import { json } from '../http.js';
import { auditStatement } from '../audit.js';
import { clip } from '../rules/content.js';
import { viewerOf, canModerateSpace, hydratePosts } from '../posts.js';
import { chaptersOn, canSee, isCoordinator } from './chapters.js';

/** How many posts a guest preview shows. */
export const WALL_PREVIEW = 5;

/** The switch: on only when its row says so (it starts off), and only while chapters are on. */
export async function chapterWallOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_wall'").first();
  return row?.enabled === 1 && (await chaptersOn(env));
}

/** The chapter a Space belongs to, while the wall is on; null otherwise (any other Space, or the switch off). */
export async function wallChapterOf(env, spaceId) {
  if (!spaceId) return null;
  const c = await env.DB.prepare('select id, name, slug, archived_at, guest_preview, is_open, space_id from chapters where space_id = ?1').bind(spaceId).first();
  if (!c) return null;
  return (await chapterWallOn(env)) ? c : null;
}

export const isChapterMember = async (env, chapterId, who) => Boolean(who
  && (await env.DB.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(chapterId, who).first()));

/** Whether `v` may post, reply and react on this chapter's wall: the Super Admin (R-003), its coordinators and members. */
export async function canPostOnWall(env, v, c) {
  if (!v?.signedIn || v.gone) return false;
  if (v.superAdmin) return true;
  if (c.archived_at) return false;
  return (await isCoordinator(env, c.id, v.id)) || (await isChapterMember(env, c.id, v.id));
}

/**
 * The membership rule for writing on a chapter's wall: null when the write may go ahead, else the words to refuse it with.
 * Also returns the chapter, for the audit line. Content.js calls this next to chapterWriteRefusal (the area rule).
 */
export async function wallWriteCheck(env, v, spaceId) {
  const c = await wallChapterOf(env, spaceId);
  if (!c) return { chapter: null, refusal: null };
  if (await canPostOnWall(env, v, c)) return { chapter: c, refusal: null };
  return { chapter: c, refusal: `Only members of the ${c.name} chapter can post on its wall. Join the chapter to take part.` };
}

/** Chapter leads pin and unpin on their chapter's wall: the Room's moderators (its coordinators), while the switch is on. */
export async function leadPinsHere(env, v, spaceId) {
  if (!spaceId || !canModerateSpace(v, spaceId)) return false;
  return Boolean(await wallChapterOf(env, spaceId));
}

/** One audit line for something done on a chapter's wall. */
export const wallAuditStatement = (env, v, c, summary, { kind, target, detail = null, action = 'edit' }) =>
  auditStatement(env, v.id, 'content', `${summary} on the ${c.name} chapter wall`, { kind, target, action, detail: { chapter: c.id, ...(detail ? { text: clip(detail) } : {}) } });

/**
 * GET /chapters/:id/wall. 404 while the switch is off or the chapter isn't there for the reader. Otherwise:
 * { mode: 'full' | 'preview' | 'locked' | 'none', can_post, can_moderate, can_pin, space: { id, slug, name } | null, posts }
 * where posts is filled only in preview mode: the newest few, read-only, without replies or who reacted.
 */
async function chapterWall({ env, actor, params }) {
  if (!(await chapterWallOn(env))) return json({ error: 'module_off', errors: ['The chapter wall is switched off right now.'] }, 404);
  const v = await viewerOf(env, actor);
  const c = await env.DB.prepare('select * from chapters where id = ?1').bind(String(params.id ?? '')).first();
  const coordinator = Boolean(c && v.signedIn && (await isCoordinator(env, c.id, v.id)));
  if (!c || !canSee(v, c, true, coordinator ? [v.id] : [])) return json({ error: 'not_found', errors: ['That chapter isn’t here.'] }, 404);
  const space = c.space_id ? await env.DB.prepare('select id, slug, name from spaces where id = ?1 and trashed_at is null').bind(c.space_id).first() : null;
  if (!space) return json({ mode: 'none', can_post: false, can_moderate: false, can_pin: false, space: null, posts: [] });
  const canPost = await canPostOnWall(env, v, c);
  const moderates = v.signedIn && canModerateSpace(v, space.id);
  const inside = canPost || v.superAdmin || moderates;
  if (inside) {
    return json({ mode: 'full', can_post: canPost, can_moderate: moderates, can_pin: v.staff || moderates, space, posts: [] });
  }
  const previewOn = c.guest_preview === 1 && !c.archived_at
    && (await env.DB.prepare("select enabled from community_modules where id = 'guest_preview'").first())?.enabled === 1;
  if (!previewOn) return json({ mode: 'locked', can_post: false, can_moderate: false, can_pin: false, space, posts: [] });
  const demo = v.demo ? 1 : 0;
  const { results } = await env.DB.prepare(`select p.* from posts p join profiles a on a.id = p.author_id
    where p.space_id = ?1 and p.trashed_at is null and p.hidden_at is null and a.trashed_at is null and a.deleted_at is null
      and (a.is_demo = 0 or ?2 = 1)
      and coalesce((select sm.enabled from space_modules sm where sm.space_id = p.space_id and sm.module_id = 'activity'), 1) = 1
    order by p.pinned desc, p.created_at desc, p.id desc limit ${WALL_PREVIEW}`).bind(space.id, demo).all();
  const rows = (await hydratePosts(env, v, results)).map((p) => ({ ...p, comments: [], reactions: [], mentions: [], everyone_mentions: [] }));
  return json({ mode: 'preview', can_post: false, can_moderate: false, can_pin: false, space, posts: rows });
}

export const chapterWallRoutes = [
  { method: 'GET', path: '/chapters/:id/wall', module: 'chapters', allow: anyone, handler: chapterWall },
];
