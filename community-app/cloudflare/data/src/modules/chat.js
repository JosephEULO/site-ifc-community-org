// Direct messages, blocking, the Lounge chat and chat reports: piece 4 of moving the app to Cloudflare. Each route
// stands in for the Supabase function or row rule named next to it (20261113130000_community_features_two.sql and
// later changes), with the same refusal words. Guide chats (talking to an AI guide) stay with the guide jobs, piece 9.
import { member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { detectLang } from '../rules/content.js';
import { viewerOf, byIds } from '../posts.js';
import { moduleOn, gateOpen } from '../modules.js';
import { ruleAllows } from './collectivePlus.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

// The rules behind the functions ------------------------------------------------------------------------------

const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const canModerate = (v) => v.signedIn && (v.role === 'moderator' || v.role === 'super_admin');

/** private.effective_tier, without paid plans (none for a year): an active grant, else the profile's tier. */
async function effectiveTier(env, v) {
  if (!v.signedIn) return 'community';
  if (v.viewAs) return v.viewAs; // Super Admin "View as" a member level (Joey, Nov 28)
  const g = await env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(v.id).first();
  if (g && (!g.ends_at || g.ends_at > nowIso())) return g.tier;
  return v.tier ?? 'community';
}

/** private.module_access_for: 'full', 'view' or 'locked' for a module, by the rule in module_access. */
async function moduleAccessFor(env, v, module) {
  if (v.signedIn && v.role === 'super_admin') return 'full';
  const rule = parse((await env.DB.prepare('select rule from module_access where module_id = ?1').bind(module).first())?.rule);
  if (!rule) return 'full';
  const tier = await effectiveTier(env, v);
  const allowed = await ruleAllows(env, v.signedIn && !v.viewAs ? v.id : null, tier, rule);
  if (allowed) return 'full';
  return rule.below === 'view' ? 'view' : 'locked';
}

const MODULE_OFF = { messages: 'Messages are switched off right now.', lounge_chat: 'Lounge chat is switched off right now.' };
/** private.module_insert_guard on conversations, conversation_members, direct_messages and lounge_messages: the
 *  module's switch is on, or the person is a moderator (private.module_open), else the switch's words. */
async function guardModule(env, v, module) {
  if (!(await moduleOn(env, module)) && !canModerate(v)) refuse(MODULE_OFF[module]);
}

/** private.is_active_member */
const isActive = async (env, id) => Boolean(id && (await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(id).first()));

/** private.blocked_between */
export const blockedBetween = async (env, a, b) => Boolean(await env.DB.prepare(
  'select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first());

/** private.connections_on: off unless its row says on. */
const connectionsOn = async (env) => ((await env.DB.prepare("select enabled from community_modules where id = 'connections'").first())?.enabled ?? 0) === 1;

/**
 * The delete_notifications_messages switch (Joey, 2026-11-28: "Allow members to delete notifications and messages"): on only
 * when its row says so (a missing row is off). Its columns come with migration 0017, so nothing reads them while it's off.
 */
export const deleteForMeOn = async (env) => ((await env.DB.prepare("select enabled from community_modules where id = 'delete_notifications_messages'").first())?.enabled ?? 0) === 1
  && (await gateOpen(env, 'delete_notifications_messages'));

/** SQL for "message d is still there for member ?1": not hidden by a moderator, and (with the switch on) not deleted for
 *  them, one by one or with the whole conversation (mine.cleared_at, from conversation_members mine). */
const shownToMe = (on) => (on
  ? "d.hidden_at is null and (mine.cleared_at is null or d.created_at > mine.cleared_at) and not exists (select 1 from direct_message_hides h where h.message_id = d.id and h.profile_id = ?1)"
  : 'd.hidden_at is null');

/** chat_photos, message_reactions and read_receipts (docked desktop chat extras): each off unless its row says on. Their
 *  columns and table come with migration 0019, so nothing reads them while the switch is off. */
const extraOn = async (env, id) => ((await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled ?? 0) === 1
  && (await gateOpen(env, id));
export const chatPhotosOn = (env) => extraOn(env, 'chat_photos');
/** The reactions a member can leave on a message. */
export const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥'];
/** A chat photo is the sender's own post-image upload: {member}/{file}.webp (or the kept animation). */
const isChatImagePath = (path, owner) => typeof path === 'string' && path.length < 200 && path.startsWith(`${owner}/`)
  && /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}\.(webp|jpg|jpeg|png|gif|avif)$/.test(path) && !path.includes('..');

/**
 * messenger_call_messages (MSG-007): a voice or video message left after a call wasn't answered. The recording is uploaded to
 * call-messages/{member}/{voice|video}-{file}.{ext} (the media Worker checks its bytes and size) and the message carries it.
 * Its table comes with migration 0096, so nothing reads it while the switch is off. It needs calls themselves on too.
 */
export const callMessagesOn = async (env) => (await extraOn(env, 'messenger_call_messages')) && (await extraOn(env, 'messenger_chat_heads'));
const CLIP_PATH = /^([0-9a-f-]{36})\/(voice|video)-[A-Za-z0-9_-]{8,64}\.(mp4|webm|ogg)$/;
const CLIP_MAX = { voice: 2 * 1024 * 1024, video: 10 * 1024 * 1024 };
/** A minute, and a moment for the recorder to stop. */
const CLIP_MAX_MS = 61_000;
const CLIPS_PER_HOUR = 20;
const CLIPS_PER_PAIR_HOUR = 5;
const CLIP_BAD = "That recording can't be sent. Record it again.";
const CLIP_TOO_MANY = "You've left a lot of messages in the last hour. Try again later.";
const clipKey = (path) => `call-messages/${path}`;
/** voice or video, when the path is one this member may use for a recording of their own. */
const clipKind = (path, owner) => { const m = typeof path === 'string' ? CLIP_PATH.exec(path) : null; return m && m[1] === owner && !(m[2] === 'video' && m[3] === 'ogg') ? m[2] : null; };
const clipsSentThisHour = async (env, me) => (await env.DB.prepare(`select count(*) as n from direct_messages d join direct_message_clips k on k.message_id = d.id
  where d.sender_id = ?1 and d.created_at > ?2`).bind(me, ago(3600e3)).first()).n;

/** Whether this member may put a recording at this path (the media Worker asks before it stores one). */
export async function canUploadCallMessage(env, v, path) {
  if (!v.signedIn || v.gone || v.viewAs || v.isAi || !clipKind(path, v.id) || !(await callMessagesOn(env))) return false;
  if ((await moduleAccessFor(env, v, 'messages')) !== 'full') return false;
  return (await clipsSentThisHour(env, v.id)) < CLIPS_PER_HOUR;
}

/** Whether this member may play a recording: the two people of its conversation, while the message is still there for them; a
 *  moderator only while a member's report about that message is open. */
export async function canReadCallMessage(env, v, path) {
  if (!v.signedIn || !(await callMessagesOn(env))) return false;
  const gone = (await deleteForMeOn(env))
    ? ' and (mine.cleared_at is null or d.created_at > mine.cleared_at) and not exists (select 1 from direct_message_hides h where h.message_id = d.id and h.profile_id = ?2)' : '';
  if (await env.DB.prepare(`select 1 from direct_message_clips k join direct_messages d on d.id = k.message_id
    join conversation_members mine on mine.conversation_id = d.conversation_id and mine.profile_id = ?2
    where k.path = ?1 and d.hidden_at is null${gone}`).bind(path, v.id).first()) return true;
  return canModerate(v) && Boolean(await env.DB.prepare(`select 1 from direct_message_clips k join message_reports r on r.direct_message_id = k.message_id and r.status = 'open'
    where k.path = ?1`).bind(path).first());
}

/** The recording a new message carries, checked against the stored file, or a refusal. */
async function clipFor(env, v, to, clip) {
  if (!(await callMessagesOn(env))) refuse('Leaving a message after a call is switched off right now.');
  const kind = clipKind(clip.path, v.id);
  const ms = Number(clip.ms);
  if (!kind || !Number.isInteger(ms) || ms < 500 || !env.MEDIA) refuse(CLIP_BAD);
  if (ms > CLIP_MAX_MS) refuse('A message can be up to 60 seconds.');
  const file = await env.MEDIA.head(clipKey(clip.path));
  if (!file || file.size < 1) refuse(CLIP_BAD);
  if (file.size > CLIP_MAX[kind]) refuse('That recording is too large to send. Record a shorter one.');
  if (await env.DB.prepare('select 1 from direct_message_clips where path = ?1').bind(clip.path).first()) refuse('That recording was already sent.');
  const pair = await env.DB.prepare(`select count(*) as n from direct_message_clips k join direct_messages d on d.id = k.message_id join conversations c on c.id = d.conversation_id
    where c.pair_key = ?1 and d.sender_id = ?2 and d.created_at > ?3`).bind(pairKey(v.id, to), v.id, ago(3600e3)).first();
  if (pair.n >= CLIPS_PER_PAIR_HOUR || (await clipsSentThisHour(env, v.id)) >= CLIPS_PER_HOUR) refuse(CLIP_TOO_MANY);
  const side = (n) => (Number.isInteger(n) && n > 0 && n <= 8192 ? n : null);
  return { path: clip.path, kind, ms, bytes: file.size, width: kind === 'video' ? side(clip.width) : null, height: kind === 'video' ? side(clip.height) : null };
}

/** A recording that was uploaded but refused is deleted again, unless a message already carries it. */
async function dropClip(env, me, path) {
  if (!env.MEDIA || !clipKind(path, me)) return;
  const used = await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'direct_message_clips'").first()
    && await env.DB.prepare('select 1 from direct_message_clips where path = ?1').bind(path).first();
  if (!used) await env.MEDIA.delete(clipKey(path)).catch(() => undefined);
}
const clipJson = (k) => ({ bucket: 'call-messages', path: k.path, kind: k.kind, ms: k.ms, width: k.width ?? null, height: k.height ?? null });

/**
 * The staff_message_anyone switch (off unless its row says on): Super Admins and Moderators may message any member, past
 * that member's "Who can message me". Blocks and AI accounts still stop them.
 */
export const staffMessageAnyone = async (env, v) => canModerate(v)
  && ((await env.DB.prepare("select enabled from community_modules where id = 'staff_message_anyone'").first())?.enabled ?? 0) === 1
  && (await gateOpen(env, 'staff_message_anyone'));

/** private.can_message: who may start or carry on a conversation with whom. staff: staffMessageAnyone for the sender. */
export async function canMessage(env, actor, target, staff = false) {
  if (!actor || !target || actor === target) return false;
  if (!(await isActive(env, actor)) || !(await isActive(env, target))) return false;
  const t = await env.DB.prepare('select is_ai from profiles where id = ?1').bind(target).first();
  if ((t?.is_ai ?? 0) === 1 || (await blockedBetween(env, actor, target))) return false;
  if (staff) return true;
  const key = pairKey(actor, target);
  if (await env.DB.prepare('select 1 from conversations c join direct_messages d on d.conversation_id = c.id where c.pair_key = ?1 and d.sender_id = ?2 limit 1').bind(key, target).first()) return true;
  const who = (await env.DB.prepare('select who_can_message from account_settings where profile_id = ?1').bind(target).first())?.who_can_message ?? 'shared';
  if (who === 'everyone') return true;
  if (who === 'nobody') return false;
  const shared = await env.DB.prepare(`select 1 from space_members a join space_members b on b.space_id = a.space_id join spaces sp on sp.id = a.space_id
    where a.profile_id = ?1 and b.profile_id = ?2 and sp.kind <> 'lounge' limit 1`).bind(actor, target).first();
  if (shared) return true;
  return (await connectionsOn(env)) && Boolean(await env.DB.prepare("select 1 from connections where pair_key = ?1 and status = 'accepted'").bind(key).first());
}

/** private.guide_chat_open: the guide takes chats, and it's live (or it's a demo guide while Demo content is on). */
async function guideChatOpen(env, v, guideProfile) {
  const g = await env.DB.prepare('select g.id, g.scope, g.guide_on, g.chat_on, p.is_demo from guides g join profiles p on p.id = g.profile_id where g.profile_id = ?1').bind(guideProfile).first();
  if (!g || g.chat_on !== 1) return false;
  const settingsOn = ((await env.DB.prepare('select guide_on from guide_settings limit 1').first())?.guide_on ?? 0) === 1;
  return (settingsOn && g.guide_on === 1 && g.scope !== 'draft') || (v.demo && g.is_demo === 1);
}

const inConversation = async (env, v, conv) => v.signedIn && isId(conv)
  && Boolean(await env.DB.prepare('select 1 from conversation_members where conversation_id = ?1 and profile_id = ?2').bind(conv, v.id).first());

// Direct messages -------------------------------------------------------------------------------------------------

/** public.can_message_member */
async function canMessageMember(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !isId(params.id)) return json(false);
  return json((await moduleAccessFor(env, v, 'messages')) === 'full' && (await canMessage(env, v.id, params.id, await staffMessageAnyone(env, v))));
}

/**
 * The New message box's search (message_member_search, Joey 2026-11-27: "Allow members to find other members by typing in
 * their name or handle"). Every member whose name or @handle matches (Joey, 2026-11-28: everyone in the community), each
 * with canMessage (the can_message rules), worked out in one query so a search stays inside the Worker's query budget:
 * never yourself, an AI account, a deleted or trashed person, or anyone blocked either way. Demo people only while Demo content shows them to you, as in the conversation list;
 * they are AI demo guides on the live data and are found even so (their replies come through the guide chat).
 * A leading @ is ignored. The Members switch off means no member search, as with @ suggestions; the Messages switch off
 * or a membership without Messages means none either.
 */
async function messageRecipients(env, actor, url) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || (await moduleAccessFor(env, v, 'messages')) !== 'full' || !(await moduleOn(env, 'members'))) return json([]);
  // The Messages switch off: only moderators can still start conversations (module_insert_guard), so only they search.
  if (!(await moduleOn(env, 'messages')) && !canModerate(v)) return json([]);
  const q = (url.searchParams.get('q') ?? '').trim().replace(/^@+/, '').trim().toLowerCase().slice(0, 60);
  if (!q) return json([]);
  const max = Math.max(1, Math.min(Number(url.searchParams.get('max')) || 8, 20));
  const like = q.replace(/[\\%_]/g, (c) => '\\' + c);
  // Everyone in the community shows (Joey, 2026-11-28: "Everyone thats in the community need to show up in the new
  // message boxes"). Whether they take messages from you comes back as can_message (the same rules as can_message), so the
  // box marks the ones who don't and offers no way to write to them: their "Who can message me" still holds. Blocks and
  // real AI accounts stay out. ?6: staff_message_anyone for a Super Admin or Moderator.
  const { results } = await env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar, p.is_demo,
      case when ?6 = 1 or coalesce(p.is_demo, 0) = 1
        or exists (select 1 from conversations c join direct_messages d on d.conversation_id = c.id
          where c.pair_key = (case when ?1 < p.id then ?1 || ':' || p.id else p.id || ':' || ?1 end) and d.sender_id = p.id)
        or coalesce(s.who_can_message, 'shared') = 'everyone'
        or (coalesce(s.who_can_message, 'shared') <> 'nobody' and (
          exists (select 1 from space_members a join space_members b on b.space_id = a.space_id join spaces sp on sp.id = a.space_id
            where a.profile_id = ?1 and b.profile_id = p.id and sp.kind <> 'lounge')
          or (?4 = 1 and exists (select 1 from connections k where k.status = 'accepted'
            and k.pair_key = (case when ?1 < p.id then ?1 || ':' || p.id else p.id || ':' || ?1 end)))))
      then 1 else 0 end as can_message
    from profiles p
    left join account_settings s on s.profile_id = p.id
    where p.id <> ?1 and p.deleted_at is null and p.trashed_at is null
      -- Demo people are AI-written demo guides on the live data (is_ai = 1): they stay findable while Demo content shows
      -- them, as their profile's Message button is (Joey, 2026-11-28: the search found no one). Other AI accounts never.
      and (coalesce(p.is_ai, 0) = 0 or (coalesce(p.is_demo, 0) = 1 and ?3 = 1))
      and (coalesce(p.is_demo, 0) = 0 or ?3 = 1)
      and (lower(p.handle) like '%' || ?2 || '%' escape '\\' or lower(p.display_name) like '%' || ?2 || '%' escape '\\')
      and not exists (select 1 from member_blocks x where (x.blocker_id = ?1 and x.blocked_id = p.id) or (x.blocker_id = p.id and x.blocked_id = ?1))
    -- The same order the Worker re-scores by (exact handle, starts with, a word starts with, anywhere; people you can
    -- write to first), so the 200 rows kept are the best ones even in a big community (code check L1).
    order by case when lower(p.handle) = ?5 then 0 when lower(p.handle) like ?2 || '%' escape '\\' or lower(p.display_name) like ?2 || '%' escape '\\' then 1
        when lower(p.display_name) like '% ' || ?2 || '%' escape '\\' or lower(p.display_name) like '%-' || ?2 || '%' escape '\\' then 2 else 3 end,
      can_message desc, p.display_name limit 200`).bind(v.id, like, v.demo ? 1 : 0, (await connectionsOn(env)) ? 1 : 0, q, (await staffMessageAnyone(env, v)) ? 1 : 0).all();
  const score = (p) => {
    const h = p.handle.toLowerCase(); const n = p.display_name.toLowerCase();
    if (h === q) return 4;
    if (h.startsWith(q) || n.startsWith(q)) return 3;
    return n.split(/[\s-]+/).some((w) => w.startsWith(q)) ? 2 : 1;
  };
  // People you can write to come first within the same match strength.
  const picked = results.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s || b.p.can_message - a.p.can_message || a.p.display_name.localeCompare(b.p.display_name)).slice(0, max);
  return json(picked.map(({ p }) => ({ id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar), isDemo: p.is_demo === 1, canMessage: p.can_message === 1 })));
}

// The inbox and badge use the same visibility rules and newest-200 limit.
const conversationScope = (deleteOn) => `from conversation_members mine
    join conversations c on c.id = mine.conversation_id
    join conversation_members other on other.conversation_id = c.id and other.profile_id <> mine.profile_id
    join profiles p on p.id = other.profile_id
    where mine.profile_id = ?1 and (?2 = 1 or mine.hidden_at is null)
      ${deleteOn ? 'and (mine.cleared_at is null or c.last_message_at > mine.cleared_at)' : ''}
      and p.trashed_at is null and (coalesce(p.is_demo, 0) = 0 or ?3 = 1)
      and not exists (select 1 from member_blocks x where (x.blocker_id = ?1 and x.blocked_id = p.id) or (x.blocker_id = p.id and x.blocked_id = ?1))
    order by c.last_message_at desc limit 200`;

const unreadInConversation = (shown) => `select count(*) from direct_messages d
    where d.conversation_id = mine.conversation_id and ${shown} and d.sender_id is not ?1
      and d.created_at >= coalesce(mine.last_read_at, '') and d.created_at is not mine.last_read_at`;

async function unreadConversationCount(env, actor) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json(0);
  const deleteOn = await deleteForMeOn(env);
  const count = await env.DB.prepare(`with inbox as (
      select c.id as conversation_id, mine.last_read_at${deleteOn ? ', mine.cleared_at' : ''}
      ${conversationScope(deleteOn)}
    )
    select coalesce(sum((${unreadInConversation(shownToMe(deleteOn))})), 0) as unread
    from inbox mine`)
    .bind(v.id, 0, v.demo ? 1 : 0).first('unread');
  return json(Number(count));
}

/** public.my_conversations: the member's conversations, newest first, with the last message, unread count and whether
 *  they can still reply. Conversations with a trashed, blocked or hidden demo person are left out. */
async function myConversations(env, actor, _p, url) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const includeArchived = url.searchParams.get('archived') === '1';
  const deleteOn = await deleteForMeOn(env);
  const shown = shownToMe(deleteOn);
  // read_receipts on: the other member's read mark, for the small "seen" photo.
  const seen = await extraOn(env, 'read_receipts');
  // messenger_call_messages on: whether the newest message is a voice or a video message, for the list's line about it.
  const clips = await callMessagesOn(env);
  // With delete_notifications_messages on, a conversation you deleted stays out of your list until a newer message.
  const { results } = await env.DB.prepare(`select c.id as conversation_id, c.last_message_at, mine.last_read_at, mine.hidden_at, other.last_read_at as their_read_at,
      p.id, p.handle, p.display_name, p.avatar, p.is_ai, p.ai_tag, p.is_demo,
      (select d.body from direct_messages d where d.conversation_id = c.id and ${shown} order by d.created_at desc limit 1) as last_body,
      (select d.sender_id from direct_messages d where d.conversation_id = c.id and ${shown} order by d.created_at desc limit 1) as last_sender,
      ${clips ? `(select k.kind from direct_messages d left join direct_message_clips k on k.message_id = d.id where d.conversation_id = c.id and ${shown} order by d.created_at desc limit 1)` : 'null'} as last_clip,
      (${unreadInConversation(shown)}) as unread
    ${conversationScope(deleteOn)}`).bind(v.id, includeArchived ? 1 : 0, v.demo ? 1 : 0).all();
  const staff = await staffMessageAnyone(env, v);
  const out = [];
  for (const r of results) {
    const isAi = r.is_ai === 1;
    out.push({
      conversation_id: r.conversation_id,
      member: { id: r.id, handle: r.handle, displayName: r.display_name, avatar: parse(r.avatar), isAi, aiTag: r.ai_tag === 1, isDemo: r.is_demo === 1 },
      last_body: r.last_body, last_sender: r.last_sender, last_message_at: r.last_message_at, unread: Number(r.unread), archived: r.hidden_at != null,
      // A guide's conversation stays open while the guide takes chats; blocking was ruled out above.
      can_reply: isAi ? await guideChatOpen(env, v, r.id) : await canMessage(env, v.id, r.id, staff),
      ...(r.last_clip ? { last_clip: r.last_clip } : {}),
      ...(seen && !isAi ? { their_read_at: r.their_read_at ?? null } : {}),
    });
  }
  return json(out);
}

/** The "read your conversations" row rule on direct_messages: only your own conversations, hidden messages left out. */
async function conversationMessages(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!(await inConversation(env, v, params.id))) return json([]);
  const photos = await chatPhotosOn(env);
  const cols = `d.id, d.sender_id, d.body, d.created_at${photos ? ', d.image_path, d.image_width, d.image_height' : ''}`;
  // With delete_notifications_messages on, messages this member deleted for themselves are left out.
  const { results } = (await deleteForMeOn(env))
    ? await env.DB.prepare(`select ${cols} from direct_messages d
        join conversation_members mine on mine.conversation_id = d.conversation_id and mine.profile_id = ?1
        where d.conversation_id = ?2 and ${shownToMe(true)} order by d.created_at limit 500`).bind(v.id, params.id).all()
    : await env.DB.prepare(`select ${cols} from direct_messages d
        where d.conversation_id = ?1 and d.hidden_at is null order by d.created_at limit 500`).bind(params.id).all();
  // message_reactions on: each message's reactions, counted by emoji, with whether one is yours.
  const reactions = new Map();
  if (await extraOn(env, 'message_reactions')) {
    const { results: rs } = await env.DB.prepare(`select r.message_id, r.emoji, count(*) as n, max(r.profile_id = ?2) as mine from direct_message_reactions r
      join direct_messages d on d.id = r.message_id where d.conversation_id = ?1 group by r.message_id, r.emoji order by min(r.created_at)`).bind(params.id, v.id).all();
    for (const r of rs) reactions.set(r.message_id, [...(reactions.get(r.message_id) ?? []), { emoji: r.emoji, count: Number(r.n), mine: r.mine === 1 }]);
  }
  const clips = new Map();
  if (await callMessagesOn(env)) {
    const { results: ks } = await env.DB.prepare('select k.* from direct_message_clips k join direct_messages d on d.id = k.message_id where d.conversation_id = ?1').bind(params.id).all();
    for (const k of ks) clips.set(k.message_id, clipJson(k));
  }
  return json(results.map(({ image_path, image_width, image_height, ...m }) => ({
    ...m,
    ...(image_path ? { image: { bucket: 'post-images', path: image_path, width: image_width ?? null, height: image_height ?? null } } : {}),
    ...(clips.has(m.id) ? { clip: clips.get(m.id) } : {}),
    ...(reactions.has(m.id) ? { reactions: reactions.get(m.id) } : {}),
  })));
}

/** public.send_direct_message: the conversation's id. */
async function sendDirectMessage(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (d.clip === undefined || d.clip === null) return sendMessage(env, v, d);
  try { return await sendMessage(env, v, d); } catch (e) {
    if (v.signedIn) await dropClip(env, v.id, d.clip?.path);
    throw e;
  }
}
async function sendMessage(env, v, d) {
  const to = d.member;
  const words = btrim(d.body ?? '');
  // chat_photos: a photo the sender uploaded first (post-images), with or without words.
  const image = d.image && typeof d.image === 'object' ? d.image : null;
  // messenger_call_messages: a recording the sender uploaded first, by itself.
  const recorded = d.clip && typeof d.clip === 'object' ? d.clip : null;
  if (!v.signedIn) refuse('Sign in to send messages.');
  if ((await moduleAccessFor(env, v, 'messages')) !== 'full') refuse("Messages aren't part of your membership.");
  if (to === v.id) refuse("You can't message yourself.");
  if (image && !(await chatPhotosOn(env))) refuse('Photos in messages are switched off right now.');
  if (image && !isChatImagePath(image.path, v.id)) refuse("That photo can't be sent. Upload it again.");
  if (recorded && (image || chars(words) > 0)) refuse(CLIP_BAD);
  if (chars(words) === 0 && !image && !recorded) refuse('Write a message first.');
  if (chars(words) > 2000) refuse('Keep a message to 2,000 characters.');
  if (!isId(to) || !(await canMessage(env, v.id, to, await staffMessageAnyone(env, v)))) refuse("This member isn't taking messages from you.");
  const recent = await env.DB.prepare('select count(*) as n from direct_messages where sender_id = ?1 and created_at > ?2').bind(v.id, ago(10 * 60e3)).first();
  if (recent.n >= 30) refuse("You're sending messages very fast. Wait a few minutes and try again.");
  const clip = recorded ? await clipFor(env, v, to, recorded) : null;
  const messageId = crypto.randomUUID();
  const key = pairKey(v.id, to);
  let conv = (await env.DB.prepare('select id from conversations where pair_key = ?1').bind(key).first())?.id ?? null;
  const now = nowIso();
  const out = [];
  let isNew = false;
  if (!conv) {
    const started = await env.DB.prepare(`select count(*) as n from conversations c join conversation_members m on m.conversation_id = c.id and m.profile_id = ?1
      where c.created_at > ?2 and (select d.sender_id from direct_messages d where d.conversation_id = c.id order by d.created_at limit 1) = ?1`).bind(v.id, ago(86400e3)).first();
    if (started.n >= 20) refuse("You've started 20 conversations today. Try again tomorrow.");
    await guardModule(env, v, 'messages');
    conv = crypto.randomUUID();
    isNew = true;
    out.push(
      env.DB.prepare('insert into conversations (id, pair_key, created_at, last_message_at) values (?1, ?2, ?3, ?3)').bind(conv, key, now),
      env.DB.prepare('insert into conversation_members (conversation_id, profile_id, last_read_at) values (?1, ?2, ?3), (?1, ?4, null)').bind(conv, v.id, now, to),
    );
  } else {
    await guardModule(env, v, 'messages');
  }
  // One notification per unread stretch, not one per message.
  const earlierUnread = !isNew && Boolean(await env.DB.prepare(`select 1 from direct_messages d join conversation_members m on m.conversation_id = d.conversation_id and m.profile_id = ?2
    where d.conversation_id = ?1 and d.sender_id = ?3 and d.hidden_at is null and (m.last_read_at is null or d.created_at > m.last_read_at) limit 1`).bind(conv, to, v.id).first());
  out.push(
    image
      ? env.DB.prepare('insert into direct_messages (id, conversation_id, sender_id, body, lang, created_at, image_path, image_width, image_height) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(messageId, conv, v.id, words, words ? detectLang(words) : null, now, image.path, Number.isInteger(image.width) ? image.width : null, Number.isInteger(image.height) ? image.height : null)
      : env.DB.prepare('insert into direct_messages (id, conversation_id, sender_id, body, lang, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(messageId, conv, v.id, words, words ? detectLang(words) : null, now),
    ...(clip ? [env.DB.prepare('insert into direct_message_clips (message_id, path, kind, ms, bytes, width, height) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(messageId, clip.path, clip.kind, clip.ms, clip.bytes, clip.width, clip.height)] : []),
    env.DB.prepare('update conversations set last_message_at = ?2 where id = ?1').bind(conv, now),
    env.DB.prepare('update conversation_members set hidden_at = null where conversation_id = ?1').bind(conv),
    env.DB.prepare('update conversation_members set last_read_at = ?3 where conversation_id = ?1 and profile_id = ?2').bind(conv, v.id, now),
  );
  if (isNew || !earlierUnread) out.push(...notifyStatements(env, to, 'message', v.id, { link: `/messages/${conv}` }));
  await env.DB.batch(out);
  return json(conv);
}

/** message_reactions: react to a message in your conversation with one of REACTIONS, change it, or take it back (emoji null). */
async function reactToMessage(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  if (!(await extraOn(env, 'message_reactions'))) refuse('Reactions are switched off right now.');
  if (!(await inConversation(env, v, params.id)) || !isId(params.message)) refuse("That conversation isn't yours.");
  const d = await readJson(request);
  const emoji = d.emoji ?? null;
  if (emoji !== null && !REACTIONS.includes(emoji)) refuse('Pick one of the reactions shown.');
  const m = await env.DB.prepare('select 1 from direct_messages where id = ?1 and conversation_id = ?2 and hidden_at is null').bind(params.message, params.id).first();
  if (!m) refuse('That message is gone.');
  await (emoji === null
    ? env.DB.prepare('delete from direct_message_reactions where message_id = ?1 and profile_id = ?2').bind(params.message, v.id)
    : env.DB.prepare('insert or replace into direct_message_reactions (message_id, profile_id, emoji, created_at) values (?1, ?2, ?3, ?4)').bind(params.message, v.id, emoji, nowIso())).run();
  return json(true);
}

/** public.mark_conversation_read: your read mark, and the message notifications for it. */
async function markConversationRead(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !isId(params.id)) return json(true);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('update conversation_members set last_read_at = ?3 where conversation_id = ?1 and profile_id = ?2').bind(params.id, v.id, now),
    env.DB.prepare("update notifications set read_at = ?3 where profile_id = ?1 and kind = 'message' and read_at is null and link = ?2").bind(v.id, `/messages/${params.id}`, now),
  ]);
  return json(true);
}

/** public.archive_conversation */
async function archiveConversation(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!(await inConversation(env, v, params.id))) refuse("That conversation isn't yours.");
  await env.DB.prepare('update conversation_members set hidden_at = ?3 where conversation_id = ?1 and profile_id = ?2')
    .bind(params.id, v.id, d.archived ? nowIso() : null).run();
  return json(true);
}

/** Delete one message for yourself (delete_notifications_messages): the other person keeps their copy. */
async function deleteMessageForMe(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!(await deleteForMeOn(env))) refuse('Deleting messages is switched off right now.');
  if (!(await inConversation(env, v, params.id)) || !isId(params.message)) refuse("That conversation isn't yours.");
  const m = await env.DB.prepare('select 1 from direct_messages where id = ?1 and conversation_id = ?2').bind(params.message, params.id).first();
  if (!m) refuse('That message is already gone.');
  await env.DB.prepare('insert or ignore into direct_message_hides (profile_id, message_id) values (?1, ?2)').bind(v.id, params.message).run();
  return json(true);
}

/** Delete a whole conversation for yourself (delete_notifications_messages): its messages so far go from your side and it
 *  leaves your list; the other person keeps theirs. A newer message brings it back with only what came after. */
async function deleteConversationForMe(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!(await deleteForMeOn(env))) refuse('Deleting messages is switched off right now.');
  if (!(await inConversation(env, v, params.id))) refuse("That conversation isn't yours.");
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('update conversation_members set cleared_at = ?3, last_read_at = ?3 where conversation_id = ?1 and profile_id = ?2').bind(params.id, v.id, now),
    env.DB.prepare("update notifications set read_at = ?3 where profile_id = ?1 and kind = 'message' and read_at is null and link = ?2").bind(v.id, `/messages/${params.id}`, now),
  ]);
  return json(true);
}

// Blocking -----------------------------------------------------------------------------------------------------------

/** The "see who you blocked" row rule, with each blocked member's card (hidden demo people left out, as on Supabase). */
async function blockedList(env, actor) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const { results } = await env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar, p.is_demo, p.trashed_at from member_blocks b join profiles p on p.id = b.blocked_id
    where b.blocker_id = ?1 order by b.created_at`).bind(v.id).all();
  return json(results.filter((p) => !p.trashed_at && (p.is_demo !== 1 || v.demo)).map((p) => ({ id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) })));
}

/** public.block_member */
async function blockMember(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!v.signedIn) refuse('Sign in first.');
  if (d.member === v.id) refuse("You can't block yourself.");
  if (d.blocked) {
    if (!isId(d.member) || !(await env.DB.prepare('select 1 from profiles where id = ?1').bind(d.member).first())) refuse("That member isn't here.");
    await env.DB.prepare('insert into member_blocks (blocker_id, blocked_id, created_at) values (?1, ?2, ?3) on conflict do nothing').bind(v.id, d.member, nowIso()).run();
  } else {
    await env.DB.prepare('delete from member_blocks where blocker_id = ?1 and blocked_id = ?2').bind(v.id, d.member ?? null).run();
  }
  return json(true);
}

// The Lounge chat ----------------------------------------------------------------------------------------------------

/** The Lounge row rules: signed in; hidden messages only for moderators; trashed members' messages never. The newest
 *  100, oldest first. A demo person's card comes back empty while Demo content is off, as their profile row did. */
async function loungeList(env, actor) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const { results } = await env.DB.prepare(`select m.id, m.body, m.created_at, m.hidden_at, m.author_id from lounge_messages m
    left join profiles p on p.id = m.author_id
    where (m.hidden_at is null or ?1 = 1) and (p.id is null or p.trashed_at is null)
    order by m.created_at desc limit 100`).bind(canModerate(v) ? 1 : 0).all();
  const ids = [...new Set(results.map((r) => r.author_id).filter(Boolean))];
  const people = await byIds(env, 'select id, handle, display_name, avatar, is_demo from profiles where id in ({ids})', ids);
  const card = new Map(people.filter((p) => p.is_demo !== 1 || v.demo).map((p) => [p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) }]));
  return json(results.reverse().map((r) => ({ id: r.id, body: r.body, created_at: r.created_at, hidden_at: r.hidden_at, author: card.get(r.author_id) ?? null })));
}

/** public.post_lounge_message: the new message's id. */
async function postLoungeMessage(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const words = btrim(d.body ?? '');
  if (!v.signedIn) refuse('Sign in to chat in the Lounge.');
  if (!(await isActive(env, v.id))) refuse("Your account can't chat right now.");
  if (chars(words) === 0) refuse('Write a message first.');
  if (chars(words) > 1000) refuse('Keep a Lounge message to 1,000 characters.');
  const recent = await env.DB.prepare('select count(*) as n from lounge_messages where author_id = ?1 and created_at > ?2').bind(v.id, ago(60e3)).first();
  if (recent.n >= 10) refuse('Slow down a little: 10 Lounge messages a minute at most.');
  await guardModule(env, v, 'lounge_chat');
  const id = crypto.randomUUID();
  await env.DB.prepare('insert into lounge_messages (id, author_id, body, lang, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, v.id, words, detectLang(words), nowIso()).run();
  return json(id);
}

/** public.hide_lounge_message */
async function hideLoungeMessage(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!canModerate(v)) refuse('Only community moderators can hide Lounge messages.');
  const hidden = Boolean(d.hidden);
  if (!isId(params.id) || !(await env.DB.prepare('select 1 from lounge_messages where id = ?1').bind(params.id).first())) refuse("That message isn't here.");
  await env.DB.batch([
    env.DB.prepare('update lounge_messages set hidden_at = ?2, hidden_by = ?3 where id = ?1').bind(params.id, hidden ? nowIso() : null, hidden ? v.id : null),
    auditStatement(env, v.id, 'content', hidden ? 'Hid a Lounge chat message' : 'Restored a Lounge chat message'),
  ]);
  return json(true);
}

// Chat reports -------------------------------------------------------------------------------------------------------

const REASONS = ['spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other'];

/** public.report_message: the report's id. */
async function reportMessage(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const lounge = d.lounge ?? null;
  const direct = d.direct ?? null;
  if (!v.signedIn) refuse('Sign in to report a message.');
  if ((lounge == null) === (direct == null)) refuse('Report one message at a time.');
  let found = null;
  if (lounge != null) {
    found = isId(lounge) ? await env.DB.prepare('select body, author_id as author from lounge_messages where id = ?1 and hidden_at is null').bind(lounge).first() : null;
  } else {
    found = isId(direct) ? await env.DB.prepare(`select d.body, d.sender_id as author from direct_messages d where d.id = ?1 and d.hidden_at is null
      and exists (select 1 from conversation_members m where m.conversation_id = d.conversation_id and m.profile_id = ?2)`).bind(direct, v.id).first() : null;
  }
  if (!found) refuse("That message isn't here.");
  if (found.author === v.id) refuse("That's your own message.");
  if (!REASONS.includes(d.reason)) refuse('Choose a reason.');
  const note = btrim(d.note ?? '');
  if (d.reason === 'other' && chars(note) === 0) refuse("Say a few words about what's wrong.");
  const dup = await env.DB.prepare(`select 1 from message_reports where reporter_id = ?1 and status = 'open'
    and lounge_message_id is ?2 and direct_message_id is ?3`).bind(v.id, lounge, direct).first();
  if (dup) refuse('You already reported this message. Moderators will look at it.');
  const id = crypto.randomUUID();
  await env.DB.prepare(`insert into message_reports (id, lounge_message_id, direct_message_id, reporter_id, author_id, body, reason, note, created_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`).bind(id, lounge, direct, v.id, found.author ?? null, found.body, d.reason, [...note].slice(0, 500).join(''), nowIso()).run();
  return json(id);
}

/** public.chat_report_queue: open reports grouped by message, oldest first. */
async function chatReportQueue(env, actor) {
  const v = await viewerOf(env, actor);
  if (!canModerate(v)) refuse('Only community moderators can see chat reports.');
  const { results } = await env.DB.prepare("select * from message_reports where status = 'open' order by created_at").all();
  const groups = new Map();
  for (const r of results) {
    const k = `${r.lounge_message_id ?? ''}|${r.direct_message_id ?? ''}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const authorIds = [...new Set(results.map((r) => r.author_id).filter(Boolean))];
  const people = new Map((await byIds(env, 'select id, handle, display_name, avatar from profiles where id in ({ids})', authorIds))
    .map((p) => [p.id, { id: p.id, handle: p.handle, displayName: p.display_name, avatar: parse(p.avatar) }]));
  // A reported voice or video message: the moderators can play it while the report is open (canReadCallMessage).
  const clips = new Map();
  if (await callMessagesOn(env)) for (const k of await byIds(env, 'select * from direct_message_clips where message_id in ({ids})', [...new Set(results.map((r) => r.direct_message_id).filter(Boolean))])) clips.set(k.message_id, clipJson(k));
  const items = [...groups.values()].map((rs) => {
    const authors = rs.map((r) => r.author_id).filter(Boolean).sort();
    const bodies = rs.map((r) => r.body).sort();
    return {
      loungeMessageId: rs[0].lounge_message_id, directMessageId: rs[0].direct_message_id,
      where: rs[0].lounge_message_id == null ? 'direct' : 'lounge',
      author: authors.length ? people.get(authors[0]) ?? null : null,
      body: bodies[0],
      ...(clips.has(rs[0].direct_message_id) ? { clip: clips.get(rs[0].direct_message_id) } : {}),
      reports: rs.map((r) => ({ id: r.id, reason: r.reason, note: r.note, createdAt: r.created_at })),
      first: rs[0].created_at,
    };
  }).sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  return json(items.map(({ first, ...i }) => i));
}

/** public.resolve_chat_report: how many reports were closed. */
async function resolveChatReport(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!canModerate(v)) refuse('Only community moderators can resolve chat reports.');
  if (d.action !== 'hide' && d.action !== 'dismiss') refuse('Choose hide or leave up.');
  const lounge = d.lounge ?? null;
  const direct = d.direct ?? null;
  const now = nowIso();
  const out = [];
  if (d.action === 'hide') {
    if (lounge != null) out.push(env.DB.prepare('update lounge_messages set hidden_at = ?2, hidden_by = ?3 where id = ?1').bind(lounge, now, v.id));
    else out.push(env.DB.prepare('update direct_messages set hidden_at = ?2 where id = ?1').bind(direct, now));
  }
  const close = env.DB.prepare(`update message_reports set status = ?3, resolved_at = ?4, resolved_by = ?5
    where status = 'open' and lounge_message_id is ?1 and direct_message_id is ?2`).bind(lounge, direct, d.action === 'hide' ? 'actioned' : 'dismissed', now, v.id);
  out.push(close, auditStatement(env, v.id, 'content', d.action === 'hide' ? 'Hid a reported chat message' : 'Left a reported chat message up'));
  const res = await env.DB.batch(out);
  return json(res[out.indexOf(close)].meta.changes ?? 0);
}

// Routes ---------------------------------------------------------------------------------------------------------------

export const chatRoutes = [
  { method: 'GET', path: '/messages/recipients', module: 'messages', allow: member, handler: ({ env, actor, url }) => messageRecipients(env, actor, url) },
  { method: 'GET', path: '/messages/can/:id', module: 'messages', allow: member, handler: ({ env, actor, params }) => canMessageMember(env, actor, params) },
  { method: 'GET', path: '/conversations', module: 'messages', allow: member, handler: ({ env, actor, params, url }) => myConversations(env, actor, params, url) },
  { method: 'GET', path: '/conversations/unread-count', module: 'messages', allow: member, handler: ({ env, actor }) => unreadConversationCount(env, actor) },
  { method: 'GET', path: '/conversations/:id/messages', module: 'messages', allow: member, handler: ({ env, actor, params }) => conversationMessages(env, actor, params) },
  { method: 'POST', path: '/messages/send', module: 'messages', allow: member, handler: ({ env, actor, request }) => run(() => sendDirectMessage(env, actor, request)) },
  { method: 'POST', path: '/conversations/:id/read', module: 'messages', allow: member, handler: ({ env, actor, params }) => markConversationRead(env, actor, params) },
  { method: 'POST', path: '/conversations/:id/messages/:message/react', module: 'messages', allow: member, handler: ({ env, actor, params, request }) => run(() => reactToMessage(env, actor, params, request)) },
  { method: 'POST', path: '/conversations/:id/archive', module: 'messages', allow: member, handler: ({ env, actor, params, request }) => run(() => archiveConversation(env, actor, params, request)) },
  { method: 'POST', path: '/conversations/:id/delete', module: 'messages', allow: member, handler: ({ env, actor, params }) => run(() => deleteConversationForMe(env, actor, params)) },
  { method: 'POST', path: '/conversations/:id/messages/:message/delete', module: 'messages', allow: member, handler: ({ env, actor, params }) => run(() => deleteMessageForMe(env, actor, params)) },
  { method: 'GET', path: '/blocks', module: 'messages', allow: member, handler: ({ env, actor }) => blockedList(env, actor) },
  { method: 'POST', path: '/blocks', module: 'messages', allow: member, handler: ({ env, actor, request }) => run(() => blockMember(env, actor, request)) },
  { method: 'GET', path: '/lounge', module: 'lounge_chat', allow: member, handler: ({ env, actor }) => loungeList(env, actor) },
  { method: 'POST', path: '/lounge', module: 'lounge_chat', allow: member, handler: ({ env, actor, request }) => run(() => postLoungeMessage(env, actor, request)) },
  { method: 'POST', path: '/lounge/:id/hide', module: 'lounge_chat', allow: member, handler: ({ env, actor, params, request }) => run(() => hideLoungeMessage(env, actor, params, request)) },
  { method: 'POST', path: '/chat-reports', module: 'messages', allow: member, handler: ({ env, actor, request }) => run(() => reportMessage(env, actor, request)) },
  { method: 'GET', path: '/chat-reports', module: 'messages', allow: member, handler: ({ env, actor }) => run(() => chatReportQueue(env, actor)) },
  { method: 'POST', path: '/chat-reports/resolve', module: 'messages', allow: member, handler: ({ env, actor, request }) => run(() => resolveChatReport(env, actor, request)) },
];
