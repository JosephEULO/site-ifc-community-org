// Spaces, joining and leaving, a Space's members, invite links, the Spaces page extras (topics, featured Spaces,
// new-post dots, Space requests, personal invites), About and banner pictures, and notifications: piece 3 of moving
// the app to Cloudflare. Each route stands in for the Supabase rule or function named next to it, with the same words.
import { anyone, member, moderator, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { sha256Hex } from '../actor.js';
import { memberCard } from '../profiles.js';
import { notifyStatements } from '../notify.js';
import { Problems, raiseProblems, btrim, chars } from '../rules/profile.js';
import { cleanRichText, richTextProblems } from '../rules/content.js';
import { viewerOf, looksAfterSpace, spaceRows, authorCards, byIds } from '../posts.js';
import { canEditProfile } from './members.js';
import { pushForNotificationStatements } from '../push.js';
import { gateOpen } from '../modules.js';
import { greenRoomHidden } from './greenRooms.js';
import { tierMeets } from './collectivePlus.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'a member';
const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];

// The Space rules ---------------------------------------------------------------------------------------------

const isMember = async (env, v, spaceId) => v.signedIn && Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(spaceId, v.id).first());
const moduleOnFor = async (env, spaceId, module) => ((await env.DB.prepare('select enabled from space_modules where space_id = ?1 and module_id = ?2').bind(spaceId, module).first())?.enabled ?? 1) === 1;
const liveSpace = (env, id) => env.DB.prepare('select * from spaces where id = ?1 and trashed_at is null').bind(id).first();

/** private.can_see_space, with the demo and trash rules on spaces. */
async function canSeeSpace(env, v, s) {
  if (!s || s.trashed_at || (s.is_demo === 1 && !v.demo)) return false;
  // Green Rooms (greenRooms.js) show only while their switch is on, except to the Super Admin.
  if (await greenRoomHidden(env, v, s)) return false;
  return s.visibility !== 'private' || v.superAdmin || looksAfterSpace(v, s.id) || (await isMember(env, v, s.id));
}

/** private.can_see_space_members */
async function canSeeMembers(env, v, s) {
  if (v.superAdmin) return true;
  if (!(await moduleOnFor(env, s.id, 'members_list'))) return false;
  return looksAfterSpace(v, s.id) || (await isMember(env, v, s.id)) || ((s.visibility === 'public' || s.visibility === 'members') && v.signedIn);
}

/** private.can_manage_invites */
// A crew's Room (crew_id set) follows the crew's members only, so nobody makes invites for it (src/modules/crews.js).
const canManageInvites = (v, s) => (s.kind === 'group' || s.kind === 'lab') && !s.crew_id && (v.superAdmin || v.moderates.has(s.id));
const CREW_ROOM = "This is a crew's private group. People join it by joining the crew.";

/** private.meets_tier, without paid plans (none for a year): an active grant, else the profile's tier. */
async function meetsTier(env, v, needed) {
  if (!needed || v.superAdmin) return true;
  const g = await env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(v.id).first();
  const tier = g && (!g.ends_at || g.ends_at > nowIso()) ? g.tier : v.tier ?? 'community';
  return tierMeets(env, v.id, tier, needed);
}

/** public.space_member_counts: people a viewer may count, demo people only when demo counts are on. */
async function memberCounts(env, v, spaces) {
  const demoCounts = v.demo && ((await env.DB.prepare('select count_in_stats from demo_settings limit 1').first())?.count_in_stats ?? 0) === 1;
  const rows = await byIds(env, `select sm.space_id, count(*) as n from space_members sm join profiles p on p.id = sm.profile_id
    where sm.space_id in ({ids}) and p.deleted_at is null and p.trashed_at is null and (p.is_demo = 0 or ${demoCounts ? 1 : 0} = 1) group by sm.space_id`, spaces.map((s) => s.id));
  const raw = new Map(rows.map((r) => [r.space_id, r.n]));
  const out = new Map();
  for (const s of spaces) out.set(s.id, (await canSeeMembers(env, v, s)) ? raw.get(s.id) ?? 0 : 0);
  return out;
}

/** Space rows as SPACE_SELECT plus space_members(count), in the order Supabase gave (oldest first). */
async function spacesOut(env, v, raw, withCounts = true) {
  const visible = [];
  for (const s of raw) if (await canSeeSpace(env, v, s)) visible.push(s);
  const rows = await spaceRows(env, visible.map((s) => s.id));
  const counts = withCounts ? await memberCounts(env, v, visible) : null;
  return visible.map((s) => ({ ...rows.get(s.id), ...(counts ? { space_members: [{ count: counts.get(s.id) ?? 0 }] } : {}) }));
}

async function listSpaces({ env, actor }) {
  const v = await viewerOf(env, actor);
  return json(await spacesOut(env, v, (await env.DB.prepare('select * from spaces where trashed_at is null order by created_at').all()).results));
}

async function spaceBySlug({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = await env.DB.prepare('select * from spaces where lower(slug) = lower(?1) and trashed_at is null').bind(params.slug).first();
  return json((s ? await spacesOut(env, v, [s]) : [])[0] ?? null);
}

/** joinSpace: "join open Spaces" (space_members insert rule) with the AI, deleted-account and Lab guards. Joining twice is fine. */
async function joinSpace({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const s = isId(params.id) ? await liveSpace(env, params.id) : null;
    if (!s || !(await canSeeSpace(env, v, s))) refuse('Space not found.');
    if (await isMember(env, v, s.id)) return json((await spacesOut(env, v, [s], false))[0]);
    const open = (s.visibility === 'public' || s.visibility === 'members') && (await meetsTier(env, v, s.min_tier));
    const runs = (v.superAdmin || v.moderates.has(s.id)) && s.kind !== 'lab';
    if (!open && !runs) refuse('This Space is invite only.');
    if (v.gone) refuse('This account was deleted.');
    if (v.isAi && !((await env.DB.prepare('select is_demo from profiles where id = ?1').bind(v.id).first())?.is_demo === 1 && s.is_demo === 1)) refuse('AI accounts don\'t join or moderate Spaces.');
    await env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(s.id, v.id, nowIso()).run();
    return json((await spacesOut(env, v, [s], false))[0]);
  });
}

/** leaveSpace: "leave or remove from a Space (never the Lounge or the Lab)". */
async function leaveSpace({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const s = isId(params.id) ? await liveSpace(env, params.id) : null;
    if (!s) refuse('Space not found.');
    if (s.green_room_of && s.green_room_of === v.id) refuse('You host this Green Room, so you stay in it.');
    const r = s.kind === 'lounge' || s.kind === 'lab' ? { meta: { changes: 0 } }
      : await env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, v.id).run();
    if (!r.meta.changes) refuse('Everyone in the Collective is part of the Lounge.');
    return json((await spacesOut(env, v, [s], false))[0] ?? null);
  });
}

/** getSpaceMembers: find_members(space), or null when the list is private to the viewer or switched off. */
async function spaceMembers({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = isId(params.id) ? await liveSpace(env, params.id) : null;
  if (!s || !(await canSeeSpace(env, v, s)) || !(await canSeeMembers(env, v, s))) return json(null);
  const people = (await env.DB.prepare(`select p.* from profiles p join space_members sm on sm.profile_id = p.id
    where sm.space_id = ?1 and p.deleted_at is null and p.trashed_at is null and (p.is_ai = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?2 = 1)
    order by p.display_name, p.handle limit 500`).bind(s.id, v.demo ? 1 : 0).all()).results;
  const roles = await byIds(env, 'select profile_id, role_id, rank, display_label from profile_roles where profile_id in ({ids}) order by rank', people.map((p) => p.id));
  return json(await Promise.all(people.map((p) => memberCard(env, actor, p, roles.filter((r) => r.profile_id === p.id).map(({ profile_id: _x, ...r }) => r)))));
}

// Invite links ------------------------------------------------------------------------------------------------

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tokenHash = (token) => sha256Hex(String(token ?? ''));
const inviteStatus = (i) => (!i ? 'invalid' : i.revoked_at ? 'revoked' : i.expires_at <= nowIso() ? 'expired' : i.use_count >= i.max_uses ? 'used_up' : 'active');
const inviteByToken = async (env, token) => env.DB.prepare('select * from space_invites where lower(hex(token_hash)) = ?1').bind(await tokenHash(token)).first();

/** Invite rows as supabaseApi.ts INVITE_SELECT reads them, with the maker's card. */
async function inviteRows(env, v, invites) {
  const cards = await authorCards(env, v, invites.map((i) => i.created_by));
  return invites.map((i) => ({
    id: i.id, space_id: i.space_id, token_hint: i.token_hint, created_at: i.created_at, expires_at: i.expires_at, max_uses: i.max_uses,
    use_count: i.use_count, revoked_at: i.revoked_at, creator: cards.get(i.created_by) ?? null,
  }));
}

/** getSpaceInvites: a group's links, for its moderators and the Super Admin; null for anyone else. */
async function spaceInvites({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = isId(params.id) ? await liveSpace(env, params.id) : null;
  if (!s || !(await canSeeSpace(env, v, s)) || s.kind !== 'group' || !canManageInvites(v, s)) return json(null);
  const rows = (await env.DB.prepare('select * from space_invites where space_id = ?1 order by created_at desc').bind(s.id).all()).results;
  return json(await inviteRows(env, v, rows));
}

/** public.create_space_invite */
async function createInvite({ env, actor, request, params }) {
  return run(async () => {
    const { days = 14, maxUses = 25 } = await readJson(request);
    const v = await viewerOf(env, actor);
    if (v.isAi) refuse('AI accounts can\'t make invite links.');
    const s = isId(params.id) ? await env.DB.prepare('select * from spaces where id = ?1').bind(params.id).first() : null;
    if (!s || !((await canSeeSpace(env, v, s)) || v.moderates.has(s.id))) refuse('Space not found.');
    if (s.kind === 'lounge') refuse('Everyone joins the Lounge automatically, so it needs no invite link.');
    if (!canManageInvites(v, s)) refuse('Only this Space\'s moderators and Super Admins can make invite links.');
    if (!Number.isInteger(days) || days < 1 || days > 90) refuse('Links can last from 1 to 90 days.');
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000) refuse('Links can be used from 1 to 1000 times.');
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const id = crypto.randomUUID();
    const now = new Date();
    const hint = token.slice(-4);
    await env.DB.batch([
      env.DB.prepare('insert into space_invites (id, space_id, created_by, token_hash, token_hint, expires_at, max_uses, created_at) values (?1, ?2, ?3, unhex(?4), ?5, ?6, ?7, ?8)')
        .bind(id, s.id, v.id, await tokenHash(token), hint, new Date(now.getTime() + days * 86400e3).toISOString(), maxUses, now.toISOString()),
      auditStatement(env, v.id, 'invite', `${s.kind === 'lab' ? 'Made an invite link to apply to ' : 'Made an invite link for '}${s.name}`, {
        detail: `Ends in …${hint}. Lasts ${days} day${days === 1 ? '' : 's'}, up to ${maxUses} use${maxUses === 1 ? '' : 's'}.${s.kind === 'lab' ? ' It opens the application only; Joseph decides.' : ''}`,
      }),
    ]);
    const row = await env.DB.prepare('select * from space_invites where id = ?1').bind(id).first();
    return json({ invite: (await inviteRows(env, v, [row]))[0], token });
  });
}

/** public.revoke_space_invite */
async function revokeInvite({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const i = isId(params.id) ? await env.DB.prepare('select * from space_invites where id = ?1').bind(params.id).first() : null;
    const s = i ? await env.DB.prepare('select * from spaces where id = ?1').bind(i.space_id).first() : null;
    if (!i || !s || !canManageInvites(v, s)) refuse('Invite link not found.');
    if (i.revoked_at) refuse('This link is already turned off.');
    await env.DB.batch([
      env.DB.prepare('update space_invites set revoked_at = ?2, revoked_by = ?3 where id = ?1').bind(i.id, nowIso(), v.id),
      auditStatement(env, v.id, 'invite', `Turned off an invite link for ${s.name}`, { detail: `Ends in …${i.token_hint}. ${i.use_count} joined through it.` }),
    ]);
    return json((await inviteRows(env, v, [await env.DB.prepare('select * from space_invites where id = ?1').bind(i.id).first()]))[0]);
  });
}

/** public.space_invite_preview */
async function previewInvite({ env, actor, request }) {
  const { token } = await readJson(request);
  const v = await viewerOf(env, actor);
  const i = await inviteByToken(env, token);
  const status = inviteStatus(i);
  if (status !== 'active') return json({ status });
  const s = await env.DB.prepare('select * from spaces where id = ?1').bind(i.space_id).first();
  return json({ status, spaceId: s.id, slug: s.slug, name: s.name, tagline: s.tagline, visibility: s.visibility, alreadyMember: await isMember(env, v, s.id),
    kind: s.kind, invitedBy: s.kind === 'lab' ? await nameOf(env, i.created_by) : null });
}

/** public.accept_space_invite */
async function acceptInvite({ env, actor, request }) {
  return run(async () => {
    const { token } = await readJson(request);
    const v = await viewerOf(env, actor);
    if ((await env.DB.prepare('select deleted_at from profiles where id = ?1').bind(v.id).first())?.deleted_at) refuse('This account was deleted.');
    const i = await inviteByToken(env, token);
    const status = inviteStatus(i);
    if (status === 'invalid') refuse('This invite link isn\'t valid. Check that you copied all of it.');
    if (status === 'revoked') refuse('This invite link was turned off. Ask whoever sent it for a new one.');
    if (status === 'expired') refuse('This invite link has expired. Ask whoever sent it for a new one.');
    if (status === 'used_up') refuse('This invite link has been used as many times as it allows. Ask whoever sent it for a new one.');
    const s = await env.DB.prepare('select * from spaces where id = ?1').bind(i.space_id).first();
    if (s.kind === 'lab') refuse('This link can\'t be used to join Indie Film Lab. It opens the application, and Joseph reviews every application.');
    if (s.kind !== 'group') refuse('This invite link can\'t be used.');
    if (s.crew_id) refuse(CREW_ROOM);
    if (await isMember(env, v, s.id)) return json({ spaceId: s.id, slug: s.slug, name: s.name, alreadyMember: true });
    if (v.isAi) refuse('AI accounts don\'t join or moderate Spaces.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('insert into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(s.id, v.id, now),
      env.DB.prepare('update space_invites set use_count = use_count + 1 where id = ?1').bind(i.id),
      env.DB.prepare('insert or ignore into space_invite_uses (invite_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(i.id, v.id, now),
      auditStatement(env, v.id, 'invite', `${await nameOf(env, v.id)} joined ${s.name} through an invite link`, { detail: `Link ending in …${i.token_hint}, made by ${await nameOf(env, i.created_by)}.` }),
      ...notifyStatements(env, i.created_by, 'invite_accepted', v.id, { space: s.id }),
    ]);
    return json({ spaceId: s.id, slug: s.slug, name: s.name, alreadyMember: false });
  });
}

// About and banner pictures -------------------------------------------------------------------------------------

/** setPageAbout for a Space: "edit Spaces" (Super Admin, its moderators, the team), guard_space and audit_space. */
async function spaceAbout({ env, actor, request, params }) {
  return run(async () => {
    const { text } = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    const s = isId(params.id) ? await liveSpace(env, params.id) : null;
    if (!s || !(await canSeeSpace(env, v, s)) || !(v.superAdmin || v.moderates.has(s.id) || v.staff)) refuse('You can\'t change this page.');
    const description = cleanRichText(text);
    if (description !== s.description) {
      raiseProblems(richTextProblems(description, 600, 'Descriptions'));
      await env.DB.batch([
        env.DB.prepare('update spaces set description = ?2 where id = ?1').bind(s.id, description),
        auditStatement(env, v.id, 'space', `Edited About for ${s.name}`, { kind: 'space', target: s.id, before: { description: s.description }, after: { description } }),
      ]);
    }
    return json({ description });
  });
}

async function spaceShowAvatar({ env, actor, request, params }) {
  return run(async () => {
    const { on } = await readJson(request);
    const v = await viewerOf(env, actor);
    const s = isId(params.id) ? await liveSpace(env, params.id) : null;
    if (!s || !(await canSeeSpace(env, v, s)) || !(v.superAdmin || v.moderates.has(s.id) || v.staff)) refuse('You can\'t change this page.');
    const next = on ? 1 : 0;
    if (next !== s.show_avatar) {
      await env.DB.batch([
        env.DB.prepare('update spaces set show_avatar = ?2 where id = ?1').bind(s.id, next),
        auditStatement(env, v.id, 'space', `${on ? 'Turned on' : 'Turned off'} the Space picture on the banner of ${s.name}`, { kind: 'space', target: s.id, before: { show_avatar: s.show_avatar === 1 }, after: { show_avatar: Boolean(on) } }),
      ]);
    }
    return json({ show_avatar: Boolean(on) });
  });
}

/** setMemberShowAvatar: the profile rules (yourself, or the team for other members' pictures) and audit_profile. */
async function memberShowAvatar({ env, actor, request, params }) {
  return run(async () => {
    const { on } = await readJson(request);
    if (!isId(params.id) || !(await canEditProfile(env, actor, params.id))) refuse('You can\'t change this page.');
    const p = await env.DB.prepare('select display_name, show_avatar from profiles where id = ?1').bind(params.id).first();
    const next = on ? 1 : 0;
    if (next !== p.show_avatar) {
      await env.DB.batch([
        env.DB.prepare('update profiles set show_avatar = ?2 where id = ?1').bind(params.id, next),
        auditStatement(env, actor.id, 'member', `${on ? 'Turned on' : 'Turned off'} the profile picture on the banner of ${p.display_name}`, { kind: 'member', target: params.id, before: { show_avatar: p.show_avatar === 1 }, after: { show_avatar: Boolean(on) } }),
      ]);
    }
    return json({ show_avatar: Boolean(on) });
  });
}

// The Spaces page extras -------------------------------------------------------------------------------------

/** private.clean_topics: trimmed, single-spaced, 2 to 30 characters, first spelling of each kept, in order. */
function cleanTopics(words) {
  const seen = new Set(); const out = [];
  for (const w of Array.isArray(words) ? words : []) {
    const t = btrim(String(w ?? '')).replace(/\s+/g, ' ');
    if (chars(t) < 2 || chars(t) > 30 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase()); out.push(t);
  }
  return out;
}
const card = (p) => (p ? { id: p.id, handle: p.handle, display_name: p.display_name, avatar: p.avatar ? JSON.parse(p.avatar) : null } : null);

/** public.space_directory: topics, featured rank, activity, new-post dots and three recent faces per Space. */
async function directory({ env, actor }) {
  const v = await viewerOf(env, actor);
  const spaces = (await env.DB.prepare('select * from spaces where trashed_at is null order by created_at').all()).results;
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  const out = [];
  for (const s of spaces) {
    if (!(await canSeeSpace(env, v, s))) continue;
    const featured = await env.DB.prepare('select rank from space_features where space_id = ?1').bind(s.id).first();
    const active = await env.DB.prepare('select count(*) as n from posts where space_id = ?1 and hidden_at is null and trashed_at is null and created_at > ?2').bind(s.id, since).first();
    const hasNew = v.signedIn && Boolean(await env.DB.prepare(`select 1 from space_members m where m.space_id = ?1 and m.profile_id = ?2 and exists (
      select 1 from posts p where p.space_id = ?1 and p.author_id <> ?2 and p.hidden_at is null and p.trashed_at is null
        and p.created_at > coalesce((select r.last_read_at from space_reads r where r.profile_id = ?2 and r.space_id = ?1), m.joined_at))`).bind(s.id, v.id).first());
    const faces = (await canSeeMembers(env, v, s)) ? (await env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar from space_members m join profiles p on p.id = m.profile_id
      where m.space_id = ?1 and p.deleted_at is null and p.trashed_at is null and (p.is_demo = 0 or ?2 = 1) order by m.joined_at desc limit 3`).bind(s.id, v.demo ? 1 : 0).all()).results.map(card) : [];
    out.push({ id: s.id, topics: JSON.parse(s.topics || '[]'), featuredRank: featured?.rank ?? null, activeScore: active.n, hasNew, faces });
  }
  return json(out);
}

/** public.mark_space_read */
async function markRead({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (isId(params.id) && (await isMember(env, v, params.id))) {
    await env.DB.prepare(`insert into space_reads (profile_id, space_id, last_read_at) values (?1, ?2, ?3)
      on conflict (profile_id, space_id) do update set last_read_at = excluded.last_read_at`).bind(v.id, params.id, nowIso()).run();
  }
  return json({ ok: true });
}

/** public.save_space_topics */
async function saveTopics({ env, actor, request, params }) {
  return run(async () => {
    const { topics } = await readJson(request);
    const v = await viewerOf(env, actor);
    const cleaned = cleanTopics(topics);
    if (!(v.staff || v.moderates.has(params.id))) refuse('Only the team or this Space\'s moderators can set its topics.');
    if (cleaned.length > 5) refuse('A Space can have up to 5 topics.');
    const r = await env.DB.prepare('update spaces set topics = ?2 where id = ?1').bind(params.id, JSON.stringify(cleaned)).run();
    if (!r.meta.changes) refuse('That Space isn\'t here.');
    return json(cleaned);
  });
}

/** public.save_featured_spaces */
async function saveFeatured({ env, actor, request }) {
  return run(async () => {
    const { spaces } = await readJson(request);
    const picked = [...new Set(Array.isArray(spaces) ? spaces.map(String) : [])];
    if (picked.length > 8) refuse('Feature up to 8 Spaces.');
    const ok = await byIds(env, "select id from spaces where kind = 'group' and trashed_at is null and id in ({ids})", picked);
    if (ok.length !== picked.length) refuse('Only Spaces (not the Lounge or the Lab) can be featured.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('delete from space_features'),
      ...picked.map((id, k) => env.DB.prepare('insert into space_features (space_id, rank, picked_by, picked_at) values (?1, ?2, ?3, ?4)').bind(id, k + 1, actor.id, now)),
      auditStatement(env, actor.id, 'space', 'Changed featured Spaces', { detail: `${picked.length} featured` }),
    ]);
    return json({ ok: true });
  });
}

/** private.notify_link: a notice that points to a page. */
const notifyLinkInsert = (env, recipient, kind, actorId, link, detail) => env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, link, detail, created_at)
  select ?1, ?2, ?3, ?4, ?5, ?6 where ?1 is not null and ?1 is not ?3 and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null)`)
  .bind(recipient, kind, actorId, link, detail, nowIso());
const notifyLink = (env, ...args) => [notifyLinkInsert(env, ...args), ...pushForNotificationStatements(env)];

/** public.request_space */
async function requestSpace({ env, actor, request }) {
  return run(async () => {
    const b = await readJson(request, 16 * 1024);
    const v = await viewerOf(env, actor);
    if (v.gone || v.isAi) refuse('Join the Collective to request a Space.');
    const name = btrim(String(b.name ?? '')); const tagline = btrim(String(b.tagline ?? '')); const description = btrim(String(b.description ?? ''));
    if (chars(name) < 3 || chars(name) > 60) refuse('Space names need 3 to 60 characters.');
    if (chars(tagline) < 5 || chars(tagline) > 120) refuse('Taglines need 5 to 120 characters.');
    if (chars(description) < 10 || chars(description) > 1800) refuse('Tell us what the Space is for in 10 characters or more.');
    if (!['public', 'members', 'private'].includes(b.visibility)) refuse('Choose who can join.');
    if (chars(String(b.reason ?? '')) > 1000) refuse('Keep the reason to 1,000 characters.');
    if ((await env.DB.prepare("select count(*) as n from space_requests where requested_by = ?1 and status = 'pending'").bind(v.id).first()).n >= 3) {
      refuse('You have 3 requests waiting already. The team will answer those first.');
    }
    if (await env.DB.prepare('select 1 from spaces where lower(name) = lower(?1) and trashed_at is null').bind(name).first()) refuse('A Space with that name already exists.');
    const id = crypto.randomUUID();
    const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
    await env.DB.batch([
      env.DB.prepare('insert into space_requests (id, requested_by, name, tagline, description, visibility, topics, reason, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(id, v.id, name, tagline, description, b.visibility, JSON.stringify(cleanTopics(b.topics)), btrim(String(b.reason ?? '')), nowIso()),
      ...admins.flatMap((a) => notifyLink(env, a.id, 'space_request', v.id, '/admin/spaces', name)),
    ]);
    return json(id);
  });
}

/** Space requests as the app reads them (REQUEST_SELECT): yours, or every one for the Super Admin. */
async function requests({ env, actor, url }) {
  const all = url.searchParams.get('all') === '1' && actor.role === 'super_admin';
  const rows = (await (all ? env.DB.prepare('select * from space_requests order by created_at desc limit 100')
    : env.DB.prepare('select * from space_requests where requested_by = ?1 order by created_at desc').bind(actor.id)).all()).results;
  const people = new Map((await byIds(env, 'select id, handle, display_name, avatar from profiles where id in ({ids})', rows.map((r) => r.requested_by))).map((p) => [p.id, p]));
  const spaces = new Map((await byIds(env, 'select id, slug from spaces where id in ({ids})', rows.map((r) => r.space_id))).map((s) => [s.id, s]));
  return json(rows.map((r) => ({ id: r.id, name: r.name, tagline: r.tagline, description: r.description, visibility: r.visibility, topics: JSON.parse(r.topics || '[]'),
    reason: r.reason, status: r.status, note: r.note, created_at: r.created_at, requester: card(people.get(r.requested_by)),
    space: r.space_id && spaces.has(r.space_id) ? { slug: spaces.get(r.space_id).slug } : null })));
}

/** private.new_space_slug */
async function newSlug(env, name) {
  let base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  if (!base) base = 'space';
  let candidate = base; let n = 1;
  while (['lab', 'lounge', 'new', 'invites', 'requests'].includes(candidate) || (await env.DB.prepare('select 1 from spaces where lower(slug) = ?1').bind(candidate).first())) {
    n += 1; candidate = `${base}-${n}`;
  }
  return candidate;
}

/** public.review_space_request, with private.make_space for an approval. */
async function reviewRequest({ env, actor, request, params }) {
  return run(async () => {
    const { approve, note = '' } = await readJson(request);
    if (chars(String(note ?? '')) > 500) refuse('Keep the note to 500 characters.');
    const r = isId(params.id) ? await env.DB.prepare('select * from space_requests where id = ?1').bind(params.id).first() : null;
    if (!r) refuse('That request isn\'t here.');
    if (r.status !== 'pending') refuse('That request has been answered already.');
    const now = nowIso();
    const clean = btrim(String(note ?? ''));
    if (!approve) {
      await env.DB.batch([
        env.DB.prepare("update space_requests set status = 'declined', note = ?2, reviewed_by = ?3, reviewed_at = ?4 where id = ?1").bind(r.id, clean, actor.id, now),
        ...notifyLink(env, r.requested_by, 'space_request_answer', actor.id, '/spaces/requests', 'declined'),
        auditStatement(env, actor.id, 'space', 'Declined a Space request', { detail: r.name }),
      ]);
      return json({ status: 'declined' });
    }
    if (!['public', 'members', 'private'].includes(r.visibility)) refuse('Choose who can join.');
    if (await env.DB.prepare('select 1 from spaces where lower(name) = lower(?1) and trashed_at is null').bind(r.name).first()) refuse('A Space with that name already exists.');
    const id = crypto.randomUUID();
    const slug = await newSlug(env, r.name);
    await env.DB.batch([
      env.DB.prepare("insert into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, 'group', ?7, ?8, ?9)")
        .bind(id, slug, btrim(r.name), btrim(r.tagline), btrim(r.description), r.visibility, JSON.stringify(cleanTopics(JSON.parse(r.topics || '[]'))), actor.id, now),
      auditStatement(env, actor.id, 'space', `Created the Space ${btrim(r.name)}`),
      env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(id, r.requested_by, now),
      env.DB.prepare('insert or ignore into space_moderators (space_id, profile_id) values (?1, ?2)').bind(id, r.requested_by),
      env.DB.prepare("update space_requests set status = 'approved', note = ?2, reviewed_by = ?3, reviewed_at = ?4, space_id = ?5 where id = ?1").bind(r.id, clean, actor.id, now, id),
      ...notifyLink(env, r.requested_by, 'space_request_answer', actor.id, `/spaces/${slug}`, 'approved'),
      auditStatement(env, actor.id, 'space', 'Approved a Space request', { kind: 'space', target: id, after: { name: btrim(r.name) } }),
    ]);
    return json({ status: 'approved', spaceId: id, slug });
  });
}

/** public.invite_to_space: a moderator invites one member to their group. */
async function inviteMember({ env, actor, request, params }) {
  return run(async () => {
    const { member: target, note = '' } = await readJson(request);
    const v = await viewerOf(env, actor);
    const s = isId(params.id) ? await liveSpace(env, params.id) : null;
    if (!s) refuse('That Space isn\'t here.');
    if (s.kind !== 'group' || !(v.superAdmin || v.moderates.has(s.id))) refuse('Only this Space\'s moderators can invite people to it.');
    if (s.crew_id) refuse(CREW_ROOM);
    const p = isId(target) ? await env.DB.prepare('select is_ai from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(target).first() : null;
    if (!p || p.is_ai === 1) refuse('Choose a member to invite.');
    if (await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, target).first()) refuse('They\'re in this Space already.');
    if (await env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(v.id, target).first()) refuse('You can\'t invite them.');
    if (chars(String(note ?? '')) > 300) refuse('Keep the note to 300 characters.');
    if (await env.DB.prepare("select 1 from space_member_invites where space_id = ?1 and invitee_id = ?2 and status = 'pending'").bind(s.id, target).first()) {
      refuse('They have an invite to this Space waiting already.');
    }
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('insert into space_member_invites (id, space_id, invitee_id, invited_by, note, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, s.id, target, v.id, btrim(String(note ?? '')), nowIso()),
      ...notifyLink(env, target, 'space_invite', v.id, '/spaces/invites', s.name),
    ]);
    return json(id);
  });
}

/** public.my_space_invites */
async function mySpaceInvites({ env, actor }) {
  const rows = (await env.DB.prepare(`select i.*, s.slug, s.name, s.tagline, s.visibility, s.cover from space_member_invites i join spaces s on s.id = i.space_id
    where i.invitee_id = ?1 and i.status = 'pending' and s.trashed_at is null order by i.created_at desc`).bind(actor.id).all()).results;
  const out = [];
  for (const r of rows) {
    const count = (await env.DB.prepare('select count(*) as n from space_members where space_id = ?1').bind(r.space_id).first()).n;
    const by = await env.DB.prepare('select id, handle, display_name, avatar from profiles where id = ?1 and deleted_at is null').bind(r.invited_by).first();
    out.push({ id: r.id, note: r.note, createdAt: r.created_at, invitedBy: card(by),
      space: { id: r.space_id, slug: r.slug, name: r.name, tagline: r.tagline, visibility: r.visibility, cover: r.cover ? JSON.parse(r.cover) : null, memberCount: count } });
  }
  return json(out);
}

/** listSentSpaceInvites: a group's waiting personal invites ("see invites sent to a Space you run"). */
async function sentInvites({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const s = isId(params.id) ? await env.DB.prepare('select * from spaces where id = ?1').bind(params.id).first() : null;
  if (!s || !canManageInvites(v, s)) return json([]);
  const rows = (await env.DB.prepare("select id, created_at, invitee_id from space_member_invites where space_id = ?1 and status = 'pending' order by created_at").bind(s.id).all()).results;
  const people = new Map((await byIds(env, 'select id, handle, display_name, avatar from profiles where id in ({ids})', rows.map((r) => r.invitee_id))).map((p) => [p.id, p]));
  return json(rows.map((r) => ({ id: r.id, created_at: r.created_at, invitee: card(people.get(r.invitee_id)) })));
}

/** public.respond_space_invite */
async function respondInvite({ env, actor, request, params }) {
  return run(async () => {
    const { accept } = await readJson(request);
    const i = isId(params.id) ? await env.DB.prepare('select * from space_member_invites where id = ?1 and invitee_id = ?2').bind(params.id, actor.id).first() : null;
    if (!i) refuse('That invite isn\'t here.');
    if (i.status !== 'pending') refuse('That invite has been answered already.');
    const s = await liveSpace(env, i.space_id);
    const now = nowIso();
    if (!s) {
      await env.DB.prepare("update space_member_invites set status = 'cancelled', responded_at = ?2 where id = ?1").bind(i.id, now).run();
      refuse('That Space is gone.');
    }
    if (accept && s.crew_id) {
      await env.DB.prepare("update space_member_invites set status = 'cancelled', responded_at = ?2 where id = ?1").bind(i.id, now).run();
      refuse(CREW_ROOM);
    }
    await env.DB.batch([
      env.DB.prepare('update space_member_invites set status = ?2, responded_at = ?3 where id = ?1').bind(i.id, accept ? 'accepted' : 'declined', now),
      ...(accept ? [
        env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(s.id, actor.id, now),
        ...notifyLink(env, i.invited_by, 'invite_accepted', actor.id, `/spaces/${s.slug}`, s.name),
      ] : []),
    ]);
    return json({ status: accept ? 'accepted' : 'declined', slug: s.slug });
  });
}

/** public.cancel_space_invite */
async function cancelInvite({ env, actor, params }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    const i = isId(params.id) ? await env.DB.prepare('select * from space_member_invites where id = ?1').bind(params.id).first() : null;
    const s = i ? await env.DB.prepare('select * from spaces where id = ?1').bind(i.space_id).first() : null;
    if (!i || !(i.invited_by === v.id || (s && canManageInvites(v, s)))) refuse('That invite isn\'t yours to cancel.');
    if (i.status !== 'pending') refuse('That invite has been answered already.');
    await env.DB.prepare("update space_member_invites set status = 'cancelled', responded_at = ?2 where id = ?1").bind(i.id, nowIso()).run();
    return json({ ok: true });
  });
}

// Notifications ------------------------------------------------------------------------------------------------

/** "see your own notifications" and "connection notices follow the module" (private.connection_notice_shows). */
async function noticeRows(env, v, extra = '', tail = '') {
  const connectionsOn = ((await env.DB.prepare("select enabled from community_modules where id = 'connections'").first())?.enabled ?? 0) === 1;
  return (await env.DB.prepare(`select n.* from notifications n left join profiles a on a.id = n.actor_id where n.profile_id = ?1
    and (n.kind not in ('connection_request', 'connection_accepted') or (${connectionsOn ? 1 : 0} = 1 and not (coalesce(a.is_demo, 0) = 1 and ?2 = 0))) ${extra} ${tail}`)
    .bind(v.id, v.demo ? 1 : 0).all()).results;
}

/** getNotifications: the newest 100, each with who, the post and comment it's about (if you can still read them) and the Space. */
async function notifications({ env, actor }) {
  const v = await viewerOf(env, actor);
  const rows = await noticeRows(env, v, '', 'order by n.created_at desc limit 100');
  const cards = await authorCards(env, v, rows.map((r) => r.actor_id));
  const posts = new Map((await byIds(env, 'select p.id, p.body, p.space_id from posts p where p.trashed_at is null and p.id in ({ids})', rows.map((r) => r.post_id))).map((p) => [p.id, p]));
  const comments = new Map((await byIds(env, 'select id, body from comments where trashed_at is null and id in ({ids})', rows.map((r) => r.comment_id))).map((c) => [c.id, c]));
  const spaceIds = [...rows.map((r) => r.space_id), ...[...posts.values()].map((p) => p.space_id)];
  const spaces = new Map((await byIds(env, 'select id, name, slug from spaces where trashed_at is null and id in ({ids})', spaceIds)).map((s) => [s.id, s]));
  return json(rows.map((r) => {
    const p = r.post_id ? posts.get(r.post_id) : null;
    return {
      id: r.id, kind: r.kind, created_at: r.created_at, read_at: r.read_at, reaction: r.reaction, detail: r.detail, comment_id: r.comment_id, link: r.link,
      actor: cards.get(r.actor_id) ?? null,
      post: p ? { id: p.id, body: p.body, space: p.space_id && spaces.has(p.space_id) ? { name: spaces.get(p.space_id).name } : null } : null,
      comment: r.comment_id && comments.has(r.comment_id) ? { body: comments.get(r.comment_id).body } : null,
      space: r.space_id && spaces.has(r.space_id) ? spaces.get(r.space_id) : null,
    };
  }));
}

async function unreadCount({ env, actor }) {
  const v = await viewerOf(env, actor);
  return json({ count: (await noticeRows(env, v, 'and n.read_at is null')).length });
}

/** public.mark_notifications_read */
async function markNoticesRead({ env, actor, request }) {
  const { ids = null } = await readJson(request);
  const now = nowIso();
  const r = Array.isArray(ids)
    ? await env.DB.prepare('update notifications set read_at = ?2 where profile_id = ?1 and read_at is null and id in (select value from json_each(?3))').bind(actor.id, now, JSON.stringify(ids.map(Number))).run()
    : await env.DB.prepare('update notifications set read_at = ?2 where profile_id = ?1 and read_at is null').bind(actor.id, now).run();
  return json({ count: r.meta.changes });
}

/** Delete some of your notifications, or all of them (delete_notifications_messages, off unless its row says on). */
async function deleteNotices({ env, actor, request }) {
  const on = ((await env.DB.prepare("select enabled from community_modules where id = 'delete_notifications_messages'").first())?.enabled ?? 0) === 1
    && (await gateOpen(env, 'delete_notifications_messages'));
  if (!on) return fail('Deleting notifications is switched off right now.');
  const { ids = null } = await readJson(request);
  const r = Array.isArray(ids)
    ? await env.DB.prepare('delete from notifications where profile_id = ?1 and id in (select value from json_each(?2))').bind(actor.id, JSON.stringify(ids.map(Number).filter(Number.isFinite))).run()
    : await env.DB.prepare('delete from notifications where profile_id = ?1').bind(actor.id).run();
  return json({ count: r.meta.changes });
}

export const spaceRoutes = [
  { method: 'GET', path: '/spaces', module: 'spaces', allow: anyone, handler: listSpaces },
  { method: 'GET', path: '/spaces/directory', module: 'spaces', allow: anyone, handler: directory },
  { method: 'POST', path: '/spaces/featured', module: 'spaces', allow: moderator, handler: saveFeatured },
  { method: 'GET', path: '/spaces/by-slug/:slug', module: 'spaces', allow: anyone, handler: spaceBySlug },
  { method: 'POST', path: '/spaces/:id/join', module: 'spaces', allow: member, handler: joinSpace },
  { method: 'POST', path: '/spaces/:id/leave', module: 'spaces', allow: member, handler: leaveSpace },
  { method: 'GET', path: '/spaces/:id/members', module: 'spaces', allow: anyone, handler: spaceMembers },
  { method: 'GET', path: '/spaces/:id/invites', module: 'spaces', allow: member, handler: spaceInvites },
  { method: 'POST', path: '/spaces/:id/invites', module: 'spaces', allow: member, handler: createInvite },
  { method: 'POST', path: '/spaces/:id/about', module: 'spaces', allow: member, handler: spaceAbout },
  { method: 'POST', path: '/spaces/:id/show-avatar', module: 'spaces', allow: member, handler: spaceShowAvatar },
  { method: 'POST', path: '/spaces/:id/read', module: 'spaces', allow: member, handler: markRead },
  { method: 'POST', path: '/spaces/:id/topics', module: 'spaces', allow: member, handler: saveTopics },
  { method: 'POST', path: '/spaces/:id/invite-member', module: 'spaces', allow: member, handler: inviteMember },
  { method: 'GET', path: '/spaces/:id/sent-invites', module: 'spaces', allow: member, handler: sentInvites },
  { method: 'POST', path: '/invites/:id/revoke', module: 'spaces', allow: member, handler: revokeInvite },
  { method: 'POST', path: '/invites/preview', module: 'spaces', allow: anyone, handler: previewInvite },
  { method: 'POST', path: '/invites/accept', module: 'spaces', allow: member, handler: acceptInvite },
  { method: 'POST', path: '/space-requests', module: 'spaces', allow: member, handler: requestSpace },
  { method: 'GET', path: '/space-requests', module: 'spaces', allow: member, handler: requests },
  { method: 'POST', path: '/space-requests/:id/review', module: 'spaces', allow: superAdmin, handler: reviewRequest },
  { method: 'GET', path: '/space-invites/mine', module: 'spaces', allow: member, handler: mySpaceInvites },
  { method: 'POST', path: '/space-invites/:id/respond', module: 'spaces', allow: member, handler: respondInvite },
  { method: 'POST', path: '/space-invites/:id/cancel', module: 'spaces', allow: member, handler: cancelInvite },
  { method: 'POST', path: '/members/:id/show-avatar', module: 'accounts', allow: member, handler: memberShowAvatar },
  { method: 'GET', path: '/notifications', module: 'notifications', allow: member, handler: notifications },
  { method: 'GET', path: '/notifications/unread', module: 'notifications', allow: member, handler: unreadCount },
  { method: 'POST', path: '/notifications/read', module: 'notifications', allow: member, handler: markNoticesRead },
  { method: 'POST', path: '/notifications/delete', module: 'notifications', allow: member, handler: deleteNotices },
];
