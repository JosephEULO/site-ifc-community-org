// Room features (Joey, Nov 29, 2026: "Can you do all of this", about the 8 new Room features he previewed). Each one has
// its own per-Room switch in space_modules, and for these 8 a missing row means OFF (unlike Activity, Events, Member list
// and Discussions, where a missing row means on), so no Room changes until a Super Admin switches a feature on.
//
// Resources, Live, Challenges and Casting & Jobs read the community's existing lists and keep the ones that belong to the
// Room (in the app). What needs the server is here: the Pinned Welcome and the Room's job departments (both set by the
// Room's moderators), the Rough Cuts by the Room's members, the members' showcase reels, and the Room Chat.
import { member, anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, raiseProblems, btrim, chars } from '../rules/profile.js';
import { cleanRichText, richTextProblems, detectLang } from '../rules/content.js';
import { viewerOf, byIds, canModerateSpace, looksAfterSpace } from '../posts.js';
import { memberCards } from '../profiles.js';
import { chapterWriteRefusal } from './chapters.js';
import { watcher, readableFilms, filmRows } from './films.js';

export const ROOM_FEATURE_IDS = ['welcome', 'resources', 'rough_cuts', 'challenges', 'casting_jobs', 'live', 'room_chat', 'showcase'];

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** A Room feature's switch: on only when its row says so (a missing row means off for these 8). */
export async function roomFeatureOn(env, spaceId, feature) {
  const row = await env.DB.prepare('select enabled from space_modules where space_id = ?1 and module_id = ?2').bind(spaceId, feature).first();
  return row?.enabled === 1;
}

const liveSpace = (env, id) => (isId(id) ? env.DB.prepare('select * from spaces where id = ?1 and trashed_at is null').bind(id).first() : null);
const isMember = async (env, v, spaceId) => v.signedIn && Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(spaceId, v.id).first());

/** private.can_see_space, as spaces.js has it: demo and trashed Rooms hidden, private Rooms only for members and the Super Admin. */
async function canSeeSpace(env, v, s) {
  if (!s || s.trashed_at || (s.is_demo === 1 && !v.demo)) return false;
  return s.visibility !== 'private' || v.superAdmin || looksAfterSpace(v, s.id) || (await isMember(env, v, s.id));
}

/** The Room, when the reader may see it and the feature is on; otherwise null (the app shows nothing). */
async function openRoom(env, v, id, feature) {
  const s = await liveSpace(env, id);
  if (!s || !(await canSeeSpace(env, v, s)) || !(await roomFeatureOn(env, s.id, feature))) return null;
  return s;
}

/** Who may change the Room's Welcome and job departments: its moderators and the community team, as for About. */
const canEditRoom = (v, s) => v.signedIn && (v.superAdmin || v.staff || v.moderates.has(s.id));

// Pinned Welcome -----------------------------------------------------------------------------------------------------

async function saveWelcome({ env, actor, request, params }) {
  return run(async () => {
    const { text } = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    const s = await liveSpace(env, params.id);
    if (!s || !(await canSeeSpace(env, v, s)) || !canEditRoom(v, s)) refuse("You can't change this Room's welcome.");
    if (!(await roomFeatureOn(env, s.id, 'welcome'))) refuse("This Room's welcome is switched off.");
    const body = cleanRichText(String(text ?? ''));
    const next = body.trim() === '' ? null : body;
    if (next) raiseProblems(richTextProblems(next, 1500, 'A welcome'));
    if (next !== (s.welcome_body ?? null)) {
      await env.DB.batch([
        env.DB.prepare('update spaces set welcome_body = ?2 where id = ?1').bind(s.id, next),
        auditStatement(env, v.id, 'space', `Edited the welcome for ${s.name}`, { kind: 'space', target: s.id, before: { welcome: s.welcome_body ?? null }, after: { welcome: next } }),
      ]);
    }
    return json({ welcome_body: next });
  });
}

// Casting & Jobs: the Room's departments -----------------------------------------------------------------------------

async function saveJobDepartments({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const s = await liveSpace(env, params.id);
    if (!s || !(await canSeeSpace(env, v, s)) || !canEditRoom(v, s)) refuse("You can't change this Room's job departments.");
    if (!(await roomFeatureOn(env, s.id, 'casting_jobs'))) refuse("This Room's Casting & Jobs tab is switched off.");
    if (!Array.isArray(d.departments) || d.departments.length > 20) refuse('Pick up to 20 departments.');
    const clean = [...new Set(d.departments.map((x) => btrim(String(x ?? ''))).filter((x) => x !== ''))];
    if (clean.some((x) => chars(x) > 60)) refuse('Keep each department to 60 characters.');
    const next = clean.length ? JSON.stringify(clean) : null;
    await env.DB.batch([
      env.DB.prepare('update spaces set job_departments = ?2 where id = ?1').bind(s.id, next),
      auditStatement(env, v.id, 'space', `Set the job departments for ${s.name}`, { kind: 'space', target: s.id, after: { departments: clean } }),
    ]);
    return json({ job_departments: clean });
  });
}

// Rough Cuts by the Room's members -----------------------------------------------------------------------------------

/** Listed rough cuts whose owner belongs to the Room, by the same watch rules as the Rough Cuts page, newest first. */
async function roomRoughCuts({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = await openRoom(env, v, params.id, 'rough_cuts');
  if (!s) return json([]);
  const c = await watcher(env, v);
  const films = await readableFilms(env, c, "f.kind = 'rough_cut' and f.status = 'listed' and f.owner_id in (select profile_id from space_members where space_id = ?8)",
    [s.id], 'order by f.listed_at desc limit 24');
  return json(await filmRows(env, c, films));
}

// Showcase: the Room's members' reels --------------------------------------------------------------------------------

/** Members of the Room who have filled in any portfolio, with it, for people allowed to see their full profile. The app
 *  picks the reels out of each portfolio (which sections are reels depends on the member's roles). At most 60 people. */
async function roomShowcase({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const s = await openRoom(env, v, params.id, 'showcase');
  if (!s) return json([]);
  const people = (await env.DB.prepare(`select p.* from profiles p join space_members sm on sm.profile_id = p.id
    where sm.space_id = ?1 and p.deleted_at is null and p.trashed_at is null and (p.is_ai = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?2 = 1)
      and p.portfolio is not null and p.portfolio not in ('', '{}', 'null')
    order by p.display_name, p.handle limit 60`).bind(s.id, v.demo ? 1 : 0).all()).results;
  const roles = await byIds(env, 'select profile_id, role_id, rank, display_label from profile_roles where profile_id in ({ids}) order by rank', people.map((p) => p.id));
  const rolesById = new Map(people.map((p) => [p.id, roles.filter((r) => r.profile_id === p.id).map(({ profile_id: _x, ...r }) => r)]));
  // Signed in, so every card is a full one (seesFullProfile). Batched like the member directory (code check M1).
  const cards = await memberCards(env, actor, people, rolesById);
  return json(cards.map((card, i) => ({ ...card, portfolio: parse(people[i].portfolio) ?? {} })));
}

// Room Chat ------------------------------------------------------------------------------------------------------------

/** Room Chat is for the Room's members; the community team and the Room's moderators can read it to look after it. */
async function chatRoom(env, v, id) {
  const s = await openRoom(env, v, id, 'room_chat');
  if (!s || !v.signedIn) return null;
  const member = await isMember(env, v, s.id);
  const looksAfter = canModerateSpace(v, s.id);
  if (!member && !looksAfter) return null;
  return { s, member, looksAfter };
}

/** The newest 100 messages, oldest first. Hidden ones only for whoever looks after the Room. */
async function listRoomChat({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const room = await chatRoom(env, v, params.id);
  if (!room) return json(null);
  const { results } = await env.DB.prepare(`select m.id, m.body, m.created_at, m.hidden_at, m.author_id from room_chat_messages m
    left join profiles p on p.id = m.author_id
    where m.space_id = ?1 and (m.hidden_at is null or ?2 = 1) and (p.id is null or p.trashed_at is null)
    order by m.created_at desc limit 100`).bind(room.s.id, room.looksAfter ? 1 : 0).all();
  const ids = [...new Set(results.map((r) => r.author_id).filter(Boolean))];
  const people = await byIds(env, 'select id, handle, display_name, avatar, is_demo from profiles where id in ({ids})', ids);
  const card = new Map(people.filter((p) => p.is_demo !== 1 || v.demo).map((p) => [p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) }]));
  return json({
    can_post: room.member && !v.gone, can_hide: room.looksAfter,
    messages: results.reverse().map((r) => ({ id: r.id, body: r.body, created_at: r.created_at, hidden_at: r.hidden_at, author: card.get(r.author_id) ?? null })),
  });
}

async function postRoomChat({ env, actor, request, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const d = await readJson(request);
    const room = await chatRoom(env, v, params.id);
    if (!room || !room.member) refuse('Join this Room to chat in it.');
    if (v.gone) refuse("Your account can't chat right now.");
    // The chapter area rule (Chapters, migration 0029): Room chat in a chapter's Space follows it too (Code check M1).
    { const no = await chapterWriteRefusal(env, v, room.s.id); if (no) refuse(no); }
    const words = btrim(String(d.body ?? ''));
    if (chars(words) === 0) refuse('Write a message first.');
    if (chars(words) > 1000) refuse('Keep a message to 1,000 characters.');
    const recent = await env.DB.prepare('select count(*) as n from room_chat_messages where author_id = ?1 and created_at > ?2').bind(v.id, ago(60e3)).first();
    if (recent.n >= 10) refuse('Slow down a little: 10 messages a minute at most.');
    const id = crypto.randomUUID();
    await env.DB.prepare('insert into room_chat_messages (id, space_id, author_id, body, lang, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, room.s.id, v.id, words, detectLang(words), nowIso()).run();
    return json(id);
  });
}

async function hideRoomChat({ env, actor, request, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const d = await readJson(request);
    const room = await chatRoom(env, v, params.id);
    if (!room || !room.looksAfter) refuse("Only this Room's moderators and the community team can hide messages.");
    const m = isId(params.msg) ? await env.DB.prepare('select id from room_chat_messages where id = ?1 and space_id = ?2').bind(params.msg, room.s.id).first() : null;
    if (!m) refuse("That message isn't here.");
    const hidden = Boolean(d.hidden);
    await env.DB.batch([
      env.DB.prepare('update room_chat_messages set hidden_at = ?2, hidden_by = ?3 where id = ?1').bind(m.id, hidden ? nowIso() : null, hidden ? v.id : null),
      auditStatement(env, v.id, 'content', `${hidden ? 'Hid' : 'Restored'} a Room Chat message in ${room.s.name}`),
    ]);
    return json(true);
  });
}

export const roomFeatureRoutes = [
  { method: 'POST', path: '/spaces/:id/welcome', module: 'spaces', allow: member, handler: saveWelcome },
  { method: 'POST', path: '/spaces/:id/job-departments', module: 'spaces', allow: member, handler: saveJobDepartments },
  { method: 'GET', path: '/spaces/:id/rough-cuts', module: 'spaces', allow: anyone, handler: roomRoughCuts },
  { method: 'GET', path: '/spaces/:id/showcase', module: 'spaces', allow: anyone, handler: roomShowcase },
  { method: 'GET', path: '/spaces/:id/chat', module: 'spaces', allow: member, handler: listRoomChat },
  { method: 'POST', path: '/spaces/:id/chat', module: 'spaces', allow: member, handler: postRoomChat },
  { method: 'POST', path: '/spaces/:id/chat/:msg/hide', module: 'spaces', allow: member, handler: hideRoomChat },
];
