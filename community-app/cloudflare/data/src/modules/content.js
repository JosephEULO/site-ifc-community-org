// The feed, posts, comments, reactions, tags, reports and the moderation queue: piece 2 of moving the app to
// Cloudflare. Each route stands in for the Supabase table read, trigger or function named next to it, with the
// same rules and the same words members see today.
import { anyone, member } from '../policies.js';
import { guideJobStatements } from './guides.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { moduleOn, commentReactionsOn } from '../modules.js';
import { memberCard } from '../profiles.js';
import { notifyStatements } from '../notify.js';
import { Problems, raiseProblems, chars } from '../rules/profile.js';
import {
  cleanRichText, richTextProblems, postMediaProblems, postMediaPaths, mentionedHandles, tagsIn, clip, detectLang, POST_MAX, COMMENT_MAX, REASON_LABELS,
} from '../rules/content.js';
import { viewerOf, canModerateSpace, looksAfterSpace, readablePosts, seePost, hydratePosts, loadPost, authorCards, commentRow, byIds } from '../posts.js';
import { pushForNotificationStatements } from '../push.js';
import { chapterWriteRefusal } from './chapters.js';
import { wallWriteCheck, wallChapterOf, leadPinsHere, wallAuditStatement } from './chapterWall.js';
import { tierMeets } from './collectivePlus.js';

export const FEED_PAGE = 50;
const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const NOT_HERE = "You can't do that here.";
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'a member';

/**
 * The chapter rules for writing in a Space: the area rule (Chapters, migration 0029), then, while the chapter wall is on,
 * its membership rule (chapterWall.js). Refuses, or returns the wall's chapter (null for any other Space) for the audit line.
 */
async function chapterRules(env, v, spaceId) {
  const no = await chapterWriteRefusal(env, v, spaceId);
  if (no) refuse(no);
  const { chapter, refusal } = await wallWriteCheck(env, v, spaceId);
  if (refusal) refuse(refusal);
  return chapter;
}

// Tags and @everyone ----------------------------------------------------------------------------------------

/** private.can_tag_as */
async function canTagAs(env, actorId, target) {
  if (!actorId || !target || target === actorId) return false;
  const rows = await byIds(env, 'select id from profiles where deleted_at is null and id in ({ids})', [actorId, target]);
  if (rows.length < 2) return false;
  const s = await env.DB.prepare('select who_can_tag from account_settings where profile_id = ?1').bind(target).first();
  const who = s?.who_can_tag ?? 'everyone';
  if (who === 'everyone') return true;
  if (who === 'nobody') return false;
  return Boolean(await env.DB.prepare(`select 1 from space_members x join space_members y on y.space_id = x.space_id join spaces sp on sp.id = x.space_id
    where x.profile_id = ?1 and y.profile_id = ?2 and sp.kind <> 'lounge' limit 1`).bind(actorId, target).first());
}

/** private.member_can_read_post */
async function memberCanReadPost(env, memberId, post) {
  if (post.visibility === 'public') return true;
  if (post.visibility === 'members') return memberId != null;
  return Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(post.space_id, memberId).first());
}

/** public.resolve_handle, then the handle itself, as private.sync_mentions looked people up. */
async function personForHandle(env, h) {
  const live = await env.DB.prepare('select id from profiles where lower(handle) = ?1 and deleted_at is null and trashed_at is null').bind(h).first();
  if (live) return live.id;
  const held = await env.DB.prepare(`select p.id from private_handle_holds x join profiles p on p.id = x.profile_id
    where x.handle = ?1 and x.held_until > ?2 and p.deleted_at is null and p.trashed_at is null`).bind(h, nowIso()).first();
  if (held) return held.id;
  return (await env.DB.prepare('select id from profiles where lower(handle) = ?1 and deleted_at is null').bind(h).first())?.id ?? null;
}

/** private.sync_mentions, as statements: tags follow the words, and each new tag notifies once. */
async function mentionStatements(env, post, commentId, authorId, body) {
  const wanted = [];
  for (const h of mentionedHandles(body)) {
    const target = await personForHandle(env, h);
    if (target && !wanted.includes(target) && (await canTagAs(env, authorId, target)) && (await memberCanReadPost(env, target, post))) wanted.push(target);
  }
  const existing = (await env.DB.prepare('select profile_id, removed_at from mentions where post_id = ?1 and comment_id is ?2').bind(post.id, commentId).all()).results;
  const out = [];
  for (const m of existing) {
    if (m.removed_at === null && !wanted.includes(m.profile_id)) {
      out.push(env.DB.prepare('delete from mentions where post_id = ?1 and comment_id is ?2 and profile_id = ?3 and removed_at is null').bind(post.id, commentId, m.profile_id));
    }
  }
  const had = new Set(existing.map((m) => m.profile_id));
  for (const target of wanted.filter((t) => !had.has(t))) {
    out.push(env.DB.prepare('insert into mentions (post_id, comment_id, profile_id, author_id, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(post.id, commentId, target, authorId, nowIso()));
    out.push(...notifyStatements(env, target, 'mention', authorId, { post: post.id, comment: commentId }));
  }
  return out;
}

/** private.sync_everyone: @everyone from a moderator or the Super Admin notifies everyone who can read the post, once. */
async function everyoneStatements(env, post, commentId, authorId, body) {
  if (!mentionedHandles(body).includes('everyone')) return [];
  const can = await env.DB.prepare(`select 1 from profiles where id = ?1 and platform_role in ('moderator', 'super_admin')
    and deleted_at is null and trashed_at is null and is_ai = 0`).bind(authorId).first();
  if (!can) return [];
  if (await env.DB.prepare('select 1 from everyone_mentions where post_id = ?1 and comment_id is ?2').bind(post.id, commentId).first()) return [];
  return [
    env.DB.prepare('insert into everyone_mentions (post_id, comment_id, author_id, created_at) values (?1, ?2, ?3, ?4)').bind(post.id, commentId, authorId, nowIso()),
    env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, post_id, comment_id, created_at)
      select p.id, 'everyone', ?1, ?2, ?3, ?6 from profiles p
      where p.id <> ?1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0
        and (?4 <> 'space' or exists (select 1 from space_members m where m.space_id = ?5 and m.profile_id = p.id))
        and coalesce((select s.notify_mentions from account_settings s where s.profile_id = p.id), 1) = 1`)
      .bind(authorId, post.id, commentId, post.visibility, post.space_id, nowIso()),
    ...pushForNotificationStatements(env),
  ];
}

/** private.sync_post_tags */
const postTagStatements = (env, postId, body) => {
  const wanted = tagsIn(body);
  return [
    env.DB.prepare(`delete from post_tags where post_id = ?1 and lower(tag) not in (select value from json_each(?2))`).bind(postId, JSON.stringify(wanted)),
    ...wanted.map((t) => env.DB.prepare('insert or ignore into post_tags (post_id, tag) values (?1, ?2)').bind(postId, t)),
  ];
};

/** private.sync_post_files */
const postFileStatements = (env, postId, media) => [
  env.DB.prepare('delete from post_files where post_id = ?1').bind(postId),
  ...postMediaPaths(media).map((p) => env.DB.prepare('insert or ignore into post_files (post_id, path) values (?1, ?2)').bind(postId, p)),
];

// The feed -------------------------------------------------------------------------------------------------

/** getFeed: pinned first, then newest, one page. `rows` is what the database sent, as withRowCount counts it. */
async function feed({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const space = url.searchParams.get('space');
  const rows = await readablePosts(env, v, space ? 'p.space_id = ?2' : '', space ? [space] : [],
    `order by p.pinned desc, p.created_at desc, p.id desc limit ${FEED_PAGE}`, { ownRooms: !space });
  return json({ rows: await hydratePosts(env, v, rows) });
}

/** getOlderPosts: the next page after a cursor, keyset on (created_at, id), pinned posts left out. */
async function olderPosts({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const at = url.searchParams.get('at') ?? '';
  const id = url.searchParams.get('id') ?? '';
  const space = url.searchParams.get('space');
  const rows = await readablePosts(env, v,
    `p.pinned = 0 and (p.created_at < ?2 or (p.created_at = ?2 and p.id < ?3))${space ? ' and p.space_id = ?4' : ''}`,
    space ? [at, id, space] : [at, id], `order by p.created_at desc, p.id desc limit ${FEED_PAGE}`, { ownRooms: !space });
  const last = rows.at(-1);
  return json({ rows: await hydratePosts(env, v, rows), more: rows.length >= FEED_PAGE, next: last ? { at: last.created_at, id: last.id } : null });
}

async function getPost({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  return json({ post: isId(params.id) ? await loadPost(env, v, params.id) : null });
}

// Posting ------------------------------------------------------------------------------------------------

const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];

/** private.effective_tier, without paid plans (none for a year): an active grant, else the profile's tier. */
async function effectiveTier(env, v) {
  if (!v.signedIn) return 'community';
  if (v.viewAs) return v.viewAs; // Super Admin "View as" a member level (Joey, Nov 28)
  const g = await env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(v.id).first();
  if (g && (!g.ends_at || g.ends_at > nowIso())) return g.tier;
  return v.tier ?? 'community';
}

/** private.can_participate_in_space */
async function canParticipate(env, v, space) {
  if (!v.signedIn) return false;
  const isMember = Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space.id, v.id).first());
  if (space.visibility === 'private' || space.visibility === 'application') return isMember || looksAfterSpace(v, space.id);
  if (isMember || !space.min_tier || v.superAdmin) return true;
  return tierMeets(env, v.viewAs ? null : v.id, await effectiveTier(env, v), space.min_tier);
}

const activityOn = async (env, spaceId) =>
  ((await env.DB.prepare("select enabled from space_modules where space_id = ?1 and module_id = 'activity'").bind(spaceId).first())?.enabled ?? 1) === 1;

/** createPost: the "post as yourself where you can take part" rule and the insert triggers. */
async function createPost({ env, actor, request }) {
  return run(async () => {
    const input = await readJson(request, 64 * 1024);
    const v = await viewerOf(env, actor);
    if (v.gone) refuse('This account was deleted.');
    const body = cleanRichText(input.body);
    const media = input.media ?? null;
    raiseProblems([...richTextProblems(body, POST_MAX, 'Posts'), ...postMediaProblems(media, v.id)]);
    let spaceId = null;
    let wall = null;
    let visibility = input.audience === 'public' ? 'public' : 'members';
    if (input.audience !== 'public' && input.audience !== 'members') {
      const space = isId(input.audience) ? await env.DB.prepare('select id, visibility, min_tier from spaces where id = ?1 and trashed_at is null').bind(input.audience).first() : null;
      if (!space) refuse("You can't post in that Space.");
      if (!(await canParticipate(env, v, space)) || !(await activityOn(env, space.id))) refuse(NOT_HERE);
      // The chapter rules (area, and the wall's members-only rule): only while their switches are on and the Space is a chapter's.
      wall = await chapterRules(env, v, space.id);
      spaceId = space.id;
      visibility = space.visibility === 'public' ? 'public' : space.visibility === 'members' ? 'members' : 'space';
    }
    if (media && media.kind === 'video' && !v.superAdmin) refuse(NOT_HERE);
    const id = crypto.randomUUID();
    const post = { id, space_id: spaceId, visibility };
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into posts (id, author_id, space_id, visibility, body, media, lang, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
        .bind(id, v.id, spaceId, visibility, body, media === null ? null : JSON.stringify(media), detectLang(body), now),
      // AFTER INSERT, in Supabase's order: @everyone, tags, files.
      ...(await everyoneStatements(env, post, null, v.id, body)),
      ...(await mentionStatements(env, post, null, v.id, body)),
      ...postFileStatements(env, id, media),
      ...postTagStatements(env, id, body),
      // The guide's work this post starts (Supabase's guide triggers on posts), after the post's own insert.
      ...(await guideJobStatements(env, 'post', { id, author_id: v.id, space_id: spaceId, body })),
      ...(wall ? [wallAuditStatement(env, v, wall, 'Posted', { kind: 'post', target: id, detail: body, action: 'create' })] : []),
    ]);
    return json(await loadPost(env, v, id));
  });
}

/** addComment: the "comment as yourself on posts you can see" rule and the insert triggers (replies, answers, tags). */
async function addComment({ env, actor, request, params }) {
  return run(async () => {
    const input = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    if (v.gone) refuse('This account was deleted.');
    const body = cleanRichText(input.body);
    if (!body) refuse('Write a comment first.');
    raiseProblems(richTextProblems(body, COMMENT_MAX, 'Comments'));
    const post = isId(params.id) ? await seePost(env, v, params.id) : null;
    if (!post) refuse(NOT_HERE);
    // The chapter rules (area, and the wall's members-only rule): only while their switches are on and the Space is a chapter's.
    const wall = await chapterRules(env, v, post.space_id);
    const id = crypto.randomUUID();
    const now = nowIso();
    const asker = post.kind === 'question' ? post.author_id : null;
    await env.DB.batch([
      env.DB.prepare('insert into comments (id, post_id, author_id, body, lang, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, post.id, v.id, body, detectLang(body), now),
      ...(await everyoneStatements(env, post, id, v.id, body)),
      ...(await mentionStatements(env, post, id, v.id, body)),
      ...(asker ? [...notifyStatements(env, asker, 'answer', v.id, { post: post.id, comment: id })] : []),
      ...(await guideJobStatements(env, 'comment', { id, post_id: post.id, author_id: v.id, body })),
      ...(wall ? [wallAuditStatement(env, v, wall, 'Replied to a post', { kind: 'comment', target: id, detail: body, action: 'create' })] : []),
      // private.notify_reply: the post's author hears of the reply, unless they were tagged in it. On a question the
      // answer notice stands instead (private.skip_reply_on_questions).
      ...(asker ? [] : [env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, post_id, comment_id, created_at)
        select ?1, 'reply', ?2, ?3, ?4, ?5 where ?1 is not ?2
          and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null)
          and coalesce((select s.notify_comments from account_settings s where s.profile_id = ?1), 1) = 1
          and not exists (select 1 from notifications n where n.comment_id = ?4 and n.profile_id = ?1 and n.kind = 'mention')`)
        .bind(post.author_id, v.id, post.id, id, now), ...pushForNotificationStatements(env)]),
    ]);
    const c = await env.DB.prepare('select * from comments where id = ?1').bind(id).first();
    return json(commentRow(c, await authorCards(env, v, [v.id])));
  });
}

/** toggleReaction: "react as yourself" and "take back your own reaction", with private.notify_reaction. */
async function toggleReaction({ env, actor, request, params }) {
  return run(async () => {
    const { kind } = await readJson(request);
    if (!['applause', 'insight', 'heart'].includes(kind)) refuse('Pick a reaction.');
    const v = await viewerOf(env, actor);
    const post = isId(params.id) ? await seePost(env, v, params.id) : null;
    if (!post) refuse(NOT_HERE);
    const mine = await env.DB.prepare('select 1 from reactions where post_id = ?1 and profile_id = ?2 and kind = ?3').bind(params.id, v.id, kind).first();
    if (mine) {
      const wall = await wallChapterOf(env, post.space_id);
      await env.DB.batch([
        env.DB.prepare('delete from reactions where post_id = ?1 and profile_id = ?2 and kind = ?3').bind(params.id, v.id, kind),
        env.DB.prepare(`delete from notifications where kind = 'reaction' and post_id = ?1 and actor_id = ?2 and reaction = ?3 and read_at is null`).bind(params.id, v.id, kind),
        ...(wall ? [wallAuditStatement(env, v, wall, `Took back their ${kind} reaction`, { kind: 'post', target: post.id, action: 'delete' })] : []),
      ]);
    } else {
      if (!post) refuse(NOT_HERE);
      if (v.gone) refuse('This account was deleted.');
      // The chapter rules (area, and the wall's members-only rule): only while their switches are on and the Space is a chapter's.
      const wall = await chapterRules(env, v, post.space_id);
      await env.DB.batch([
        env.DB.prepare('insert into reactions (post_id, profile_id, kind, created_at) values (?1, ?2, ?3, ?4)').bind(post.id, v.id, kind, nowIso()),
        ...notifyStatements(env, post.author_id, 'reaction', v.id, { post: post.id, reaction: kind }),
        ...(wall ? [wallAuditStatement(env, v, wall, `Reacted (${kind}) to a post`, { kind: 'post', target: post.id, action: 'create' })] : []),
      ]);
    }
    const out = await loadPost(env, v, params.id);
    return out ? json(out) : fail(NOT_HERE);
  });
}

/**
 * toggleCommentReaction: the post reactions (Applause, Insightful, Love) on a comment, behind the comment_reactions switch
 * (starts off; migrations/0010_comment_reactions.sql). A member reacts as themselves on a comment they can see, and a
 * second press takes it back. Answers with the whole post, like toggleReaction. No notification yet.
 */
async function toggleCommentReaction({ env, actor, request, params }) {
  return run(async () => {
    if (!(await commentReactionsOn(env))) refuse('Reactions on comments are switched off.');
    const { kind } = await readJson(request);
    if (!['applause', 'insight', 'heart'].includes(kind)) refuse('Pick a reaction.');
    const v = await viewerOf(env, actor);
    const c = isId(params.id) ? await env.DB.prepare(`select c.id, c.post_id, c.hidden_at from comments c join profiles a on a.id = c.author_id
      where c.id = ?1 and c.trashed_at is null and a.trashed_at is null`).bind(params.id).first() : null;
    const post = c ? await seePost(env, v, c.post_id) : null;
    if (!post || (c.hidden_at !== null && !canModerateSpace(v, post.space_id))) refuse(NOT_HERE);
    const mine = await env.DB.prepare('select 1 from comment_reactions where comment_id = ?1 and profile_id = ?2 and kind = ?3').bind(c.id, v.id, kind).first();
    if (mine) {
      const wall = await wallChapterOf(env, post.space_id);
      await env.DB.batch([
        env.DB.prepare('delete from comment_reactions where comment_id = ?1 and profile_id = ?2 and kind = ?3').bind(c.id, v.id, kind),
        ...(wall ? [wallAuditStatement(env, v, wall, `Took back their ${kind} reaction on a reply`, { kind: 'comment', target: c.id, action: 'delete' })] : []),
      ]);
    } else {
      if (v.gone) refuse('This account was deleted.');
      if (c.hidden_at !== null) refuse('Restore the comment before reacting to it.');
      // The chapter rules (area, and the wall's members-only rule): only while their switches are on and the Space is a chapter's.
      const wall = await chapterRules(env, v, post.space_id);
      await env.DB.batch([
        env.DB.prepare('insert into comment_reactions (comment_id, profile_id, kind, created_at) values (?1, ?2, ?3, ?4)').bind(c.id, v.id, kind, nowIso()),
        ...(wall ? [wallAuditStatement(env, v, wall, `Reacted (${kind}) to a reply`, { kind: 'comment', target: c.id, action: 'create' })] : []),
      ]);
    }
    const out = await loadPost(env, v, post.id);
    return out ? json(out) : fail(NOT_HERE);
  });
}

// Editing, hiding and pinning ---------------------------------------------------------------------------------

/** What changed between two rows, for the audit log's before and after (private.note_audit_change). */
const diff = (old, next, keys) => {
  const before = {}; const after = {};
  for (const k of keys) if (old[k] !== next[k]) { before[k] = old[k]; after[k] = next[k]; }
  return { before, after };
};

/**
 * A change to a post through private.guard_post, private.audit_post and the body triggers (language, translations,
 * tags, @mentions, @everyone). `change` holds body, hidden_at or pinned. Shared by editing and by resolving a report.
 */
export async function postChangeStatements(env, v, old, change) {
  const next = { ...old, ...change };
  if ('body' in change) next.body = cleanRichText(change.body);
  const bodyChanged = next.body !== old.body;
  const hiddenChanged = next.hidden_at !== old.hidden_at;
  const pinnedChanged = Number(next.pinned) !== Number(old.pinned);
  if (bodyChanged) raiseProblems(richTextProblems(next.body, POST_MAX, 'Posts'));
  if (hiddenChanged && !canModerateSpace(v, old.space_id)) refuse('Only moderators and the super-admin can hide or pin posts.');
  // Chapter leads (the chapter Room's moderators) also pin on their chapter's wall, while the chapter wall is on.
  if (pinnedChanged && !v.staff && !(!next.pinned && next.hidden_at !== null) && !(await leadPinsHere(env, v, old.space_id))) refuse('Only moderators and the super-admin can hide or pin posts.');
  if (next.pinned && next.hidden_at !== null) refuse('Restore the post before pinning it.');
  if (bodyChanged && old.author_id !== v.id && !v.staff) refuse('Space moderators can hide and restore posts, not change their words.');
  next.pinned = next.pinned ? 1 : 0;
  if (bodyChanged) { next.edited_at = nowIso(); next.lang = detectLang(next.body); }
  if (!bodyChanged && !hiddenChanged && !pinnedChanged) return [];
  const out = [env.DB.prepare('update posts set body = ?2, hidden_at = ?3, pinned = ?4, edited_at = ?5, lang = ?6 where id = ?1')
    .bind(old.id, next.body, next.hidden_at, next.pinned, next.edited_at, next.lang)];
  // The first audit line of an update carries what changed (write_audit clears it after one use).
  const changed = diff(old, next, ['body', 'hidden_at', 'pinned', 'edited_at', 'lang']);
  let target = { kind: 'post', target: old.id, ...changed };
  const who = await nameOf(env, old.author_id);
  const audit = (summary, detail) => { out.push(auditStatement(env, v.id, 'content', summary, { detail, ...(target ?? {}) })); target = null; };
  if (bodyChanged && old.author_id !== v.id) audit(`Edited ${who}'s post`, `Before: "${clip(old.body)}" After: "${clip(next.body)}"`);
  // On a chapter's wall (switch chapter_wall) an author's own edit is logged too.
  if (bodyChanged && old.author_id === v.id) { const wall = await wallChapterOf(env, old.space_id); if (wall) out.push(wallAuditStatement(env, v, wall, 'Edited their post', { kind: 'post', target: old.id, detail: next.body })); }
  if (hiddenChanged) audit(`${next.hidden_at === null ? 'Restored ' : 'Hid '}${who}'s post`, `"${clip(next.body)}"`);
  if (pinnedChanged) audit(`${next.pinned ? 'Pinned ' : 'Unpinned '}${who}'s post`, `"${clip(next.body)}"`);
  if (bodyChanged || next.lang !== old.lang) out.push(env.DB.prepare("delete from content_translations where kind = 'post' and item_id = ?1").bind(old.id));
  if (bodyChanged) {
    out.push(...(await everyoneStatements(env, old, null, old.author_id, next.body)));
    out.push(...(await mentionStatements(env, old, null, old.author_id, next.body)));
    out.push(...postTagStatements(env, old.id, next.body));
  }
  return out;
}

/** editPost, setPostHidden and setPostPinned: "edit own posts, or any post as a moderator". */
async function editPost({ env, actor, request, params }) {
  return run(async () => {
    const input = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    const old = isId(params.id) ? await seePost(env, v, params.id) : null;
    const wording = 'body' in input;
    const allowed = old && (old.author_id === v.id || canModerateSpace(v, old.space_id));
    if (!allowed) refuse(wording ? 'You can only edit your own posts.' : 'Only moderators and the super-admin can do that.');
    const change = {};
    if (wording) change.body = String(input.body ?? '');
    if ('hidden' in input) Object.assign(change, input.hidden ? { hidden_at: old.hidden_at ?? nowIso(), pinned: 0 } : { hidden_at: null });
    if ('pinned' in input) change.pinned = input.pinned ? 1 : 0;
    const statements = await postChangeStatements(env, v, old, change);
    if (statements.length) await env.DB.batch(statements);
    return json(await loadPost(env, v, old.id));
  });
}

/** editComment and setCommentHidden: "edit own comments, or any comment as a moderator", private.guard_comment and audit_comment. */
async function editComment({ env, actor, request, params }) {
  return run(async () => {
    const input = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    const wording = 'body' in input;
    const old = isId(params.id) ? await env.DB.prepare('select c.* from comments c join profiles ca on ca.id = c.author_id where c.id = ?1 and c.trashed_at is null and ca.trashed_at is null').bind(params.id).first() : null;
    const post = old ? await seePost(env, v, old.post_id) : null;
    const canModerate = post ? canModerateSpace(v, post.space_id) : false;
    const visible = post && (old.hidden_at === null || canModerate);
    if (!visible || !(old.author_id === v.id || canModerate)) refuse(wording ? 'You can only edit your own comments.' : 'Only moderators and the super-admin can do that.');
    const next = { ...old };
    if (wording) next.body = cleanRichText(input.body);
    if ('hidden' in input) next.hidden_at = input.hidden ? old.hidden_at ?? nowIso() : null;
    const bodyChanged = next.body !== old.body;
    const hiddenChanged = next.hidden_at !== old.hidden_at;
    if (bodyChanged) raiseProblems(richTextProblems(next.body, COMMENT_MAX, 'Comments'));
    if (hiddenChanged && !canModerate) refuse('Only moderators and the super-admin can hide comments.');
    if (bodyChanged && old.author_id !== v.id && !v.staff) refuse('Space moderators can hide and restore comments, not change their words.');
    if (bodyChanged) { next.edited_at = nowIso(); next.lang = detectLang(next.body); }
    if (bodyChanged || hiddenChanged) {
      const out = [env.DB.prepare('update comments set body = ?2, hidden_at = ?3, edited_at = ?4, lang = ?5 where id = ?1').bind(old.id, next.body, next.hidden_at, next.edited_at, next.lang)];
      let target = { kind: 'comment', target: old.id, ...diff(old, next, ['body', 'hidden_at', 'edited_at', 'lang']) };
      const who = await nameOf(env, old.author_id);
      const audit = (summary, detail) => { out.push(auditStatement(env, v.id, 'content', summary, { detail, ...(target ?? {}) })); target = null; };
      if (bodyChanged && old.author_id !== v.id) audit(`Edited ${who}'s comment`, `Before: "${clip(old.body)}" After: "${clip(next.body)}"`);
      // On a chapter's wall (switch chapter_wall) an author's own edit is logged too.
      if (bodyChanged && old.author_id === v.id) { const wall = await wallChapterOf(env, post.space_id); if (wall) out.push(wallAuditStatement(env, v, wall, 'Edited their reply', { kind: 'comment', target: old.id, detail: next.body })); }
      if (hiddenChanged) audit(`${next.hidden_at === null ? 'Restored ' : 'Hid '}${who}'s comment`, `"${clip(next.body)}"`);
      if (bodyChanged || next.lang !== old.lang) out.push(env.DB.prepare("delete from content_translations where kind = 'comment' and item_id = ?1").bind(old.id));
      if (bodyChanged) {
        out.push(...(await everyoneStatements(env, post, old.id, old.author_id, next.body)));
        out.push(...(await mentionStatements(env, post, old.id, old.author_id, next.body)));
      }
      await env.DB.batch(out);
    }
    const c = await env.DB.prepare('select * from comments where id = ?1').bind(old.id).first();
    return json(commentRow(c, await authorCards(env, v, [c.author_id])));
  });
}

// Tags --------------------------------------------------------------------------------------------------------

/** public.remove_my_tag */
async function removeMyTag({ env, actor, request, params }) {
  return run(async () => {
    const { comment = null } = await readJson(request);
    const v = await viewerOf(env, actor);
    const now = nowIso();
    const r = await env.DB.prepare('update mentions set removed_at = ?4 where post_id = ?1 and comment_id is ?2 and profile_id = ?3 and removed_at is null')
      .bind(params.id, comment, v.id, now).run();
    if (!r.meta.changes) refuse('You aren\'t tagged there.');
    await env.DB.prepare(`update notifications set read_at = coalesce(read_at, ?4) where profile_id = ?1 and kind = 'mention' and post_id = ?2 and comment_id is ?3`)
      .bind(v.id, params.id, comment, now).run();
    const out = await loadPost(env, v, params.id);
    return out ? json(out) : fail(NOT_HERE);
  });
}

/** public.mention_suggestions: up to 6 people you may tag, best match first. */
async function mentionSuggestions({ env, actor, url }) {
  if (!(await moduleOn(env, 'members'))) return json([]);
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const max = Math.max(1, Math.min(Number(url.searchParams.get('max')) || 6, 20));
  const like = q.replace(/[\\%_]/g, (c) => '\\' + c);
  const rows = (await env.DB.prepare(`select * from profiles where deleted_at is null and trashed_at is null and id <> ?1
    and (?2 = '' or lower(handle) like '%' || ?3 || '%' escape '\\' or lower(display_name) like '%' || ?3 || '%' escape '\\')
    order by display_name limit 300`).bind(actor.id, q, like).all()).results;
  const score = (p) => {
    if (!q) return 0;
    const h = p.handle.toLowerCase(); const n = p.display_name.toLowerCase();
    if (h.startsWith(q) || n.startsWith(q)) return 3;
    if (n.split(/[\s-]+/).some((w) => w.startsWith(q))) return 2;
    return 1;
  };
  const scored = rows.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || a.p.display_name.localeCompare(b.p.display_name));
  const out = [];
  for (const { p } of scored) {
    if (out.length >= max) break;
    if (await canTagAs(env, actor.id, p.id)) out.push(p);
  }
  const roles = new Map((await Promise.all(out.map(async (p) => [p.id, (await env.DB.prepare('select role_id, rank, display_label from profile_roles where profile_id = ?1 order by rank').bind(p.id).all()).results]))));
  return json(await Promise.all(out.map((p) => memberCard(env, actor, p, roles.get(p.id)))));
}

// Reports and the moderation queue ---------------------------------------------------------------------------

/** public.report_content */
async function reportContent({ env, actor, request }) {
  return run(async () => {
    const { post: postId, reason, note = '', comment = null } = await readJson(request);
    const v = await viewerOf(env, actor);
    if (v.gone) refuse('This account was deleted.');
    const clean = String(note ?? '').replace(/^ +| +$/g, '');
    const post = isId(postId) ? await seePost(env, v, postId) : null;
    if (!post) refuse('Post not found.');
    let c = null;
    if (comment !== null) {
      c = isId(comment) ? await env.DB.prepare('select * from comments where id = ?1 and post_id = ?2').bind(comment, post.id).first() : null;
      if (!c || (c.hidden_at !== null && !canModerateSpace(v, post.space_id))) refuse('Comment not found.');
      if (c.author_id === v.id) refuse('You can\'t report your own comment.');
    } else if (post.author_id === v.id) refuse('You can\'t report your own post.');
    if (!Object.hasOwn(REASON_LABELS, reason ?? '')) refuse('Pick a reason.');
    if (chars(clean) > 500) refuse('Keep the note under 500 characters.');
    if (reason === 'other' && clean === '') refuse('Say what\'s wrong, so a moderator knows what to look for.');
    if (await env.DB.prepare(`select 1 from reports where reporter_id = ?1 and post_id = ?2 and comment_id is ?3 and status = 'open'`).bind(v.id, post.id, comment).first()) {
      refuse('You\'ve already reported this. A moderator will look at it.');
    }
    const id = crypto.randomUUID();
    const who = await nameOf(env, c?.author_id ?? post.author_id);
    await env.DB.batch([
      env.DB.prepare('insert into reports (id, post_id, comment_id, space_id, reporter_id, reason, note, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
        .bind(id, post.id, comment, post.space_id, v.id, reason, clean, nowIso()),
      auditStatement(env, v.id, 'content', `Reported ${who}'s ${comment === null ? 'post' : 'comment'}`, { detail: `${REASON_LABELS[reason]}. "${clip(c?.body ?? post.body)}"` }),
    ]);
    return json({ id });
  });
}

/** public.moderation_queue: open reports grouped by what was reported, oldest first; null for anyone who moderates nothing. */
async function moderationQueue({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.staff && !v.moderates.size) return json(null);
  const staff = v.staff ? 1 : 0;
  const reports = (await env.DB.prepare(`select r.* from reports r join posts p on p.id = r.post_id
    where r.status = 'open' and (${staff} = 1 or r.space_id in (select space_id from space_moderators where profile_id = ?1))
    order by r.created_at`).bind(v.id).all()).results;
  const groups = new Map();
  for (const r of reports) {
    const key = `${r.post_id}|${r.comment_id ?? ''}|${r.space_id ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const posts = new Map((await byIds(env, 'select * from posts where id in ({ids})', reports.map((r) => r.post_id))).map((p) => [p.id, p]));
  const comments = new Map((await byIds(env, 'select * from comments where id in ({ids})', reports.map((r) => r.comment_id))).map((c) => [c.id, c]));
  const spaces = new Map((await byIds(env, 'select id, name, slug from spaces where id in ({ids})', reports.map((r) => r.space_id))).map((s) => [s.id, s]));
  const authorIds = [...groups.values()].map((g) => comments.get(g[0].comment_id)?.author_id ?? posts.get(g[0].post_id)?.author_id);
  const people = new Map((await byIds(env, 'select * from profiles where id in ({ids})', authorIds)).map((p) => [p.id, p]));
  const out = [];
  for (const g of groups.values()) {
    const r0 = g[0];
    const p = posts.get(r0.post_id);
    const c = r0.comment_id ? comments.get(r0.comment_id) : null;
    if (!p || (r0.comment_id && !c)) continue;
    const a = people.get(c?.author_id ?? p.author_id);
    const roles = a ? (await env.DB.prepare('select role_id, rank, display_label from profile_roles where profile_id = ?1 order by rank').bind(a.id).all()).results : [];
    out.push({
      reportId: r0.id, postId: r0.post_id, commentId: r0.comment_id, spaceId: r0.space_id,
      spaceName: spaces.get(r0.space_id)?.name ?? null, spaceSlug: spaces.get(r0.space_id)?.slug ?? null,
      author: a ? await memberCard(env, actor, a, roles) : null, body: c?.body ?? p.body,
      hasMedia: r0.comment_id === null && p.media !== null, hidden: (c ? c.hidden_at : p.hidden_at) !== null,
      createdAt: c?.created_at ?? p.created_at, firstReportedAt: r0.created_at,
      reports: g.map((r) => ({ id: r.id, reason: r.reason, note: r.note, createdAt: r.created_at })),
    });
  }
  return json(out);
}

/** public.resolve_report: Dismiss or Hide, closing every open report on the same thing and telling each reporter. */
async function resolveReport({ env, actor, request, params }) {
  return run(async () => {
    const { action, note = '' } = await readJson(request);
    const v = await viewerOf(env, actor);
    const r = isId(params.id) ? await env.DB.prepare('select * from reports where id = ?1').bind(params.id).first() : null;
    if (!r || !canModerateSpace(v, r.space_id)) refuse('Report not found.');
    if (r.status !== 'open') refuse('This report was already handled.');
    if (!['dismiss', 'hide'].includes(action)) refuse('Choose Dismiss or Hide.');
    const clean = String(note ?? '').replace(/^ +| +$/g, '') || null;
    if (chars(clean ?? '') > 500) refuse('Keep the note under 500 characters.');
    const p = await env.DB.prepare('select * from posts where id = ?1').bind(r.post_id).first();
    const c = r.comment_id ? await env.DB.prepare('select * from comments where id = ?1').bind(r.comment_id).first() : null;
    const what = r.comment_id === null ? 'post' : 'comment';
    const who = await nameOf(env, c?.author_id ?? p.author_id);
    const now = nowIso();
    const out = [];
    if (action === 'hide') {
      if (r.comment_id === null) out.push(...(await postChangeStatements(env, v, p, { hidden_at: p.hidden_at ?? now, pinned: 0 })));
      else if (c.hidden_at === null) {
        out.push(env.DB.prepare('update comments set hidden_at = ?2 where id = ?1').bind(c.id, now));
        out.push(auditStatement(env, v.id, 'content', `Hid ${who}'s comment`, { detail: `"${clip(c.body)}"`, kind: 'comment', target: c.id, before: { hidden_at: null }, after: { hidden_at: now } }));
      }
    }
    const open = (await env.DB.prepare(`select reporter_id from reports where post_id = ?1 and comment_id is ?2 and status = 'open'`).bind(r.post_id, r.comment_id).all()).results;
    out.push(env.DB.prepare(`update reports set status = ?3, resolved_at = ?4, resolved_by = ?5, resolution_note = ?6 where post_id = ?1 and comment_id is ?2 and status = 'open'`)
      .bind(r.post_id, r.comment_id, action === 'hide' ? 'actioned' : 'dismissed', now, v.id, clean));
    for (const x of open) out.push(...notifyStatements(env, x.reporter_id, 'report_outcome', null, { post: r.post_id, comment: r.comment_id, space: r.space_id, detail: action === 'hide' ? 'hidden' : 'dismissed' }));
    out.push(auditStatement(env, v.id, 'content', action === 'hide' ? `Hid ${who}'s ${what} after a report` : `Dismissed a report on ${who}'s ${what}`,
      { detail: `"${clip(c?.body ?? p.body)}"${clean ? `. Note: "${clean}"` : ''}` }));
    await env.DB.batch(out);
    return json({ resolved: open.length });
  });
}

export const contentRoutes = [
  { method: 'GET', path: '/feed', module: 'feed', allow: anyone, handler: feed },
  { method: 'GET', path: '/feed/older', module: 'feed', allow: anyone, handler: olderPosts },
  { method: 'GET', path: '/posts/:id', module: 'feed', allow: anyone, handler: getPost },
  { method: 'POST', path: '/posts', module: 'feed', allow: member, handler: createPost },
  { method: 'POST', path: '/posts/:id/comments', module: 'feed', allow: member, handler: addComment },
  { method: 'POST', path: '/posts/:id/react', module: 'feed', allow: member, handler: toggleReaction },
  { method: 'POST', path: '/posts/:id/edit', module: 'feed', allow: member, handler: editPost },
  { method: 'POST', path: '/posts/:id/untag', module: 'feed', allow: member, handler: removeMyTag },
  { method: 'POST', path: '/comments/:id/edit', module: 'feed', allow: member, handler: editComment },
  { method: 'POST', path: '/comments/:id/react', module: 'comment_reactions', allow: member, handler: toggleCommentReaction },
  { method: 'GET', path: '/mentions/suggest', module: 'feed', allow: member, handler: mentionSuggestions },
  { method: 'POST', path: '/reports', module: 'moderation', allow: member, handler: reportContent },
  { method: 'GET', path: '/moderation/queue', module: 'moderation', allow: member, handler: moderationQueue },
  { method: 'POST', path: '/reports/:id/resolve', module: 'moderation', allow: member, handler: resolveReport },
];
