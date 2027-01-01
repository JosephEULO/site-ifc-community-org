// The Members page extras ("directory"), member connections and member location: ported one for one from
// 20261116140000_members_directory.sql, 20261117730000_role_group_counts.sql, 20261117120000_connections_module.sql and
// 20261117710000_member_places.sql. Each route names the Supabase table read or function it stands in for, keeps its
// checks in the same order with the same words, and answers in the shape the function or table read returned, so the
// app's row mapping is shared with the Supabase twins.
//
// Writes are open to anyone at the router and check who is asking themselves, because each Supabase function had its
// own words for a visitor ("Sign in to save members.") and the app shows those words.
import { anyone, member, staffMayEditProfile } from '../policies.js';
import { autoPlace } from './chapters.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { moduleOn } from '../modules.js';
import { demoOn, locationFor } from '../profiles.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { placeDisplay, placeProblem, leftChars } from '../rules/places.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();

/** private.can_moderate and private.is_super_admin (private.my_role is the profile's platform_role). */
const canModerate = (actor) => actor.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin');
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** private.is_active_member: the account is here, not deleted and not in the trash. */
async function isActiveMember(env, actor) {
  if (!actor.signedIn) return false;
  return Boolean(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(actor.id).first());
}

/** A member the team may act on (save_member_spotlight, set_member_verified): here, not deleted, not an AI guide. */
const teamTarget = async (env, id) => (isId(id)
  ? env.DB.prepare('select id, display_name from profiles where id = ?1 and deleted_at is null and is_ai = 0').bind(id).first()
  : null);

// Directory ---------------------------------------------------------------------------------------------------

/** The member_bookmarks read ("members see their own saved members"), newest first. */
async function savedMembers({ env, actor }) {
  if (!actor.signedIn) return json([]);
  const rows = (await env.DB.prepare('select member_id from member_bookmarks where owner_id = ?1 order by created_at desc').bind(actor.id).all()).results;
  return json(rows);
}

/** public.toggle_member_bookmark: true when the member is now saved, false when unsaved. */
async function toggleBookmark({ env, actor, request }) {
  return run(async () => {
    const { member: target } = await readJson(request);
    if (!(await isActiveMember(env, actor))) refuse('Sign in to save members.');
    if (target === actor.id) refuse('You can\'t save yourself.');
    if (!isId(target) || !(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null').bind(target).first())) refuse('That member isn\'t here.');
    const gone = await env.DB.prepare('delete from member_bookmarks where owner_id = ?1 and member_id = ?2').bind(actor.id, target).run();
    if (gone.meta.changes > 0) return json(false);
    const n = await env.DB.prepare('select count(*) as n from member_bookmarks where owner_id = ?1').bind(actor.id).first();
    if (n.n >= 500) refuse('You can save up to 500 members.');
    await env.DB.prepare('insert into member_bookmarks (owner_id, member_id, created_at) values (?1, ?2, ?3)').bind(actor.id, target, nowIso()).run();
    return json(true);
  });
}

/** The member_spotlights read ("members see the spotlight"): signed-in people only, in the order they were added. */
async function spotlight({ env, actor }) {
  if (!actor.signedIn) return json([]);
  return json((await env.DB.prepare('select member_id, blurb from member_spotlights order by created_at, member_id').all()).results);
}

/** public.save_member_spotlight */
async function saveSpotlight({ env, actor, request }) {
  return run(async () => {
    const { member: target, blurb } = await readJson(request);
    if (!canModerate(actor)) refuse('Only the team can choose the spotlight.');
    const who = await teamTarget(env, target);
    if (!who) refuse('That member isn\'t here.');
    const line = btrim(blurb ?? '');
    if (chars(line) > 200) refuse('Keep the line under 200 characters.');
    await env.DB.batch([
      env.DB.prepare(`insert into member_spotlights (member_id, blurb, added_by, created_at) values (?1, ?2, ?3, ?4)
        on conflict (member_id) do update set blurb = excluded.blurb`).bind(who.id, line, actor.id, nowIso()),
      auditStatement(env, actor.id, 'site', `Put ${who.display_name} in the Member Spotlight`, { kind: 'member', target: who.id }),
    ]);
    return json(null);
  });
}

/** public.remove_member_spotlight */
async function removeSpotlight({ env, actor, request }) {
  return run(async () => {
    const { member: target } = await readJson(request);
    if (!canModerate(actor)) refuse('Only the team can choose the spotlight.');
    const gone = await env.DB.prepare('delete from member_spotlights where member_id = ?1').bind(String(target ?? '')).run();
    if (gone.meta.changes > 0) await auditStatement(env, actor.id, 'site', 'Took a member out of the Member Spotlight', { kind: 'member', target: String(target) }).run();
    return json(null);
  });
}

/** public.set_member_verified */
async function setVerified({ env, actor, request }) {
  return run(async () => {
    const { member: target, verified } = await readJson(request);
    if (!canModerate(actor)) refuse('Only the team can verify members.');
    const who = await teamTarget(env, target);
    if (!who) refuse('That member isn\'t here.');
    await env.DB.batch([
      verified
        ? env.DB.prepare('insert into member_verifications (member_id, verified_by, verified_at) values (?1, ?2, ?3) on conflict (member_id) do nothing').bind(who.id, actor.id, nowIso())
        : env.DB.prepare('delete from member_verifications where member_id = ?1').bind(who.id),
      auditStatement(env, actor.id, 'site', `${verified ? 'Verified ' : 'Removed the verified check from '}${who.display_name}`, { kind: 'member', target: who.id }),
    ]);
    return json(null);
  });
}

const AVAILABILITY = ['available', 'open', 'unavailable'];

/** public.save_my_availability */
async function saveAvailability({ env, actor, request }) {
  return run(async () => {
    const { availability = null } = await readJson(request);
    if (!(await isActiveMember(env, actor))) refuse('Sign in to set your availability.');
    if (availability !== null && !AVAILABILITY.includes(availability)) refuse('Choose Available for work, Open to collaborate or Not available.');
    await env.DB.prepare('update profiles set availability = ?2 where id = ?1').bind(actor.id, availability).run();
    return json(null);
  });
}

/**
 * Your own availability (the profiles read of one column, with the profile rules: "trashed members are hidden" lets you
 * see yourself, "demo rows only while demo content is on" does not). Answers { availability } or null, like maybeSingle.
 */
async function myAvailability({ env, actor }) {
  if (!actor.signedIn) return json(null);
  const row = await env.DB.prepare('select availability, is_demo from profiles where id = ?1').bind(actor.id).first();
  if (!row || (row.is_demo === 1 && !(await demoOn(env)))) return json(null);
  return json({ availability: row.availability });
}

/** public.save_directory_settings (the Super Admin's stats threshold). */
async function saveDirectorySettings({ env, actor, request }) {
  return run(async () => {
    const { stats_min: statsMin = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can change this.');
    if (statsMin === null || !Number.isInteger(statsMin) || statsMin < 0 || statsMin > 1000000) refuse('Choose a number from 0 up.');
    // Supabase's single row always exists (its migration made it); here it is made on first save.
    await env.DB.prepare(`insert into directory_settings (id, stats_min, updated_at) values (1, ?1, ?2)
      on conflict (id) do update set stats_min = excluded.stats_min, updated_at = excluded.updated_at`).bind(statsMin, nowIso()).run();
    return json(null);
  });
}

/** private.demo_counts: demo people count in stats only while demo content is on and the Super Admin said so. */
async function demoCounts(env) {
  if (!(await demoOn(env))) return false;
  const s = await env.DB.prepare('select count_in_stats from demo_settings where id = 1').first();
  return s?.count_in_stats === 1;
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
/** Postgres jsonb_array_elements_text: strings as they are, other values as their JSON text. */
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

/** public.role_group_counts: people per group of roles on Discover's category panels, each person once per group. */
async function roleGroupCounts({ env, request }) {
  return run(async () => {
    const { groups = null } = await readJson(request, 64 * 1024);
    if (typeOf(groups) !== 'object') refuse('Send the groups as an object of role lists.');
    if (Object.keys(groups).length > 40) refuse('Ask for 40 groups at most.');
    const counts = await demoCounts(env);
    const out = {};
    for (const [k, list] of Object.entries(groups)) {
      if (!Array.isArray(list) || list.length > 80) refuse('Each group is a list of at most 80 roles.');
      const row = await env.DB.prepare(`select count(distinct pr.profile_id) as n from profile_roles pr join profiles p on p.id = pr.profile_id
        where pr.role_id in (select value from json_each(?1)) and p.deleted_at is null and p.trashed_at is null
          and (p.is_ai = 0 or p.is_demo = 1) and (p.is_demo = 0 or ?2 = 1)`).bind(JSON.stringify(list.map(asText)), counts ? 1 : 0).first();
      out[k] = row.n;
    }
    return json(out);
  });
}

// Connections -------------------------------------------------------------------------------------------------

/** private.connections_on: off unless its row says on (a missing row means off, unlike other modules). */
export async function connectionsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'connections'").first();
  return row ? row.enabled === 1 : false;
}

/** private.connection_shows as SQL over connections c: both people here (demo people only while demo content is on), no block. ?2 is demo on. */
export const CONNECTION_SHOWS = `not exists (select 1 from profiles p where p.id in (c.requester_id, c.addressee_id)
    and (p.deleted_at is not null or p.trashed_at is not null or (p.is_demo = 1 and ?2 = 0)))
  and not exists (select 1 from member_blocks x where (x.blocker_id = c.requester_id and x.blocked_id = c.addressee_id)
    or (x.blocker_id = c.addressee_id and x.blocked_id = c.requester_id))`;

const SHOWS = CONNECTION_SHOWS;

/** The connections read rule ("only the two people in a connection see it"), as SQL. ?1 is the reader. */
const VISIBLE = `?1 in (c.requester_id, c.addressee_id) and ${SHOWS}
  and (c.status in ('pending', 'accepted') or (c.status = 'declined' and c.requester_id = ?1))`;

/** Rows of connections the reader may see, filtered further by `extra` (SQL using ?3 onwards). */
async function visibleConnections(env, actor, columns, extra = '', binds = [], tail = '') {
  if (!actor.signedIn || !(await connectionsOn(env))) return [];
  const sql = `select ${columns} from connections c where ${VISIBLE} ${extra ? 'and ' + extra : ''} ${tail}`;
  return (await env.DB.prepare(sql).bind(actor.id, (await demoOn(env)) ? 1 : 0, ...binds).all()).results;
}

/** private.blocked_between */
export const blockedBetween = async (env, a, b) => Boolean(await env.DB.prepare(
  'select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first());

const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** private.notify_link, through notifyStatements (never to yourself, never to a deleted account). */
const notifyLink = (env, recipient, kind, actorId, link) => [...notifyStatements(env, recipient, kind, actorId, { link })];

/** Whether the connections module is on, for the app's module switch (adminStore). */
async function connectionsModule({ env }) {
  return json({ on: await connectionsOn(env) });
}

/** The connections table read the app's getConnectionStates makes (id, requester_id, addressee_id, status). */
async function connectionRows({ env, actor }) {
  return json(await visibleConnections(env, actor, 'c.id, c.requester_id, c.addressee_id, c.status', '', [], 'order by c.created_at, c.id'));
}

/** pendingConnectionCount: requests waiting for you, under the same read rule. */
async function pendingCount({ env, actor }) {
  const rows = await visibleConnections(env, actor, 'count(*) as n', "c.addressee_id = ?1 and c.status = 'pending'");
  return json({ count: rows[0]?.n ?? 0 });
}

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);
const latest = (a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0);

/** public.my_connections: your connections, requests received and requests sent, each newest first. */
async function myConnections({ env, actor }) {
  const rows = await visibleConnections(env, actor,
    `c.id, c.status, c.created_at, c.responded_at, c.requester_id = ?1 as sent,
     case when c.requester_id = ?1 then c.addressee_id else c.requester_id end as other`);
  const out = { connections: [], received: [], sent: [] };
  for (const c of rows) {
    const p = await env.DB.prepare('select id, handle, display_name, avatar, location, is_ai, ai_tag, is_demo, deleted_at, trashed_at from profiles where id = ?1').bind(c.other).first();
    if (!p) continue;
    const roles = (await env.DB.prepare('select role_id from profile_roles where profile_id = ?1 order by rank').bind(p.id).all()).results.map((r) => r.role_id);
    const card = {
      id: p.id, handle: p.handle, displayName: p.display_name, avatar: parse(p.avatar),
      // Stricter than Supabase's my_connections, which showed the location even when its owner had hidden it (as memberCard).
      location: await locationFor(env, actor, p), isDemo: p.is_demo === 1, roles,
      // For the "AI" label beside the name (GUIDES-002).
      ...(p.is_ai === 1 ? { isAi: true, aiTag: p.ai_tag === 1 } : {}),
    };
    if (c.status === 'accepted') out.connections.push({ requestId: c.id, member: card, at: c.responded_at ?? c.created_at });
    else if (c.status === 'pending' && !c.sent) out.received.push({ requestId: c.id, member: card, at: c.created_at });
    else if (c.sent) out.sent.push({ requestId: c.id, member: card, at: c.created_at });
  }
  for (const list of Object.values(out)) list.sort(latest);
  return json(out);
}

/** public.send_connection_request: 'sent' or 'connected', with its limits. `again` is the one retry after a race. */
async function sendRequest(env, actor, target, again = false) {
  const me = actor.id;
  if (!(await isActiveMember(env, actor))) refuse('Sign in to connect with members.');
  if (!(await connectionsOn(env))) refuse('Connections are switched off right now.');
  if (target === null || target === undefined || target === me) refuse('You can\'t connect with yourself.');
  const t = isId(target) ? await env.DB.prepare('select id, display_name, deleted_at, trashed_at, is_demo, is_ai from profiles where id = ?1').bind(target).first() : null;
  const demo = await demoOn(env);
  if (!t || t.deleted_at || t.trashed_at || (t.is_demo === 1 && !demo)) refuse('That member isn\'t here.');
  if (t.is_ai === 1 && t.is_demo !== 1) refuse('Guides don\'t take connection requests.');
  if (await blockedBetween(env, me, t.id)) refuse('You can\'t connect with this member.');
  const key = pairKey(me, t.id);
  const now = nowIso();

  const r = await env.DB.prepare('select * from connections where pair_key = ?1').bind(key).first();
  if (r) {
    if (r.status === 'accepted') return 'connected';
    if (r.status === 'pending' && r.requester_id === me) return 'sent';
    if (r.status === 'pending') {
      // They asked you first: asking back accepts.
      await env.DB.batch([
        env.DB.prepare("update connections set status = 'accepted', responded_at = ?2 where id = ?1").bind(r.id, now),
        ...notifyLink(env, r.requester_id, 'connection_accepted', me, '/connections'),
      ]);
      return 'connected';
    }
    // Declined you less than 30 days ago: it still shows to you as waiting; nothing is sent.
    if (r.requester_id === me && r.declined_at && r.declined_at > ago(30)) {
      await env.DB.prepare("update connections set status = 'declined' where id = ?1 and status <> 'declined'").bind(r.id).run();
      return 'sent';
    }
  }

  const waiting = await env.DB.prepare("select count(*) as n from connections where requester_id = ?1 and status in ('pending', 'declined')").bind(me).first();
  if (waiting.n >= 100) refuse('You have 100 requests waiting. Withdraw some under Connections, Sent, before you send more.');
  const today = await env.DB.prepare('select count(*) as n from connection_sends where requester_id = ?1 and created_at > ?2').bind(me, ago(1)).first();
  if (today.n >= 50) refuse('That\'s a lot of requests for one day. Try again tomorrow.');
  const toThem = await env.DB.prepare('select count(*) as n from connection_sends where requester_id = ?1 and addressee_id = ?2 and created_at > ?3').bind(me, t.id, ago(30)).first();
  if (toThem.n >= 3) refuse(`You've asked ${t.display_name} a few times lately. Try again in a few weeks.`);
  const send = env.DB.prepare('insert into connection_sends (requester_id, addressee_id, created_at) values (?1, ?2, ?3)').bind(me, t.id, now);

  if (t.is_demo === 1) {
    await env.DB.batch([
      send,
      env.DB.prepare(`insert into connections (requester_id, addressee_id, pair_key, status, created_at, responded_at) values (?1, ?2, ?3, 'accepted', ?4, ?4)
        on conflict (pair_key) do update set requester_id = excluded.requester_id, addressee_id = excluded.addressee_id,
          status = 'accepted', responded_at = excluded.responded_at, declined_at = null`).bind(me, t.id, key, now),
      ...notifyLink(env, me, 'connection_accepted', t.id, '/connections'),
    ]);
    return 'connected';
  }

  // One notice per person asking, per 30 days: a request withdrawn and sent again stays quiet.
  const quiet = Boolean(r && r.requester_id === me && r.last_notice_at && r.last_notice_at > ago(30));
  const notice = quiet ? [] : notifyLink(env, t.id, 'connection_request', me, '/connections/received');
  if (r) {
    await env.DB.batch([
      send,
      env.DB.prepare(`update connections set requester_id = ?2, addressee_id = ?3, status = 'pending', created_at = ?4, responded_at = null,
        declined_at = null, last_notice_at = ?5 where id = ?1`).bind(r.id, me, t.id, now, quiet ? r.last_notice_at : now),
      ...notice,
    ]);
    return 'sent';
  }
  const [, made] = await env.DB.batch([
    send,
    env.DB.prepare(`insert into connections (id, requester_id, addressee_id, pair_key, status, created_at, last_notice_at)
      values (?1, ?2, ?3, ?4, 'pending', ?5, ?5) on conflict (pair_key) do nothing`).bind(crypto.randomUUID(), me, t.id, key, now),
  ]);
  if (made.meta.changes === 0) {
    // Both asked at the same moment: go again, now that the other row is there.
    if (!again) return sendRequest(env, actor, target, true);
    return 'sent';
  }
  if (notice.length) await env.DB.batch(notice);
  return 'sent';
}

async function sendConnectionRequest({ env, actor, request }) {
  return run(async () => {
    const { member: target = null } = await readJson(request);
    return json(await sendRequest(env, actor, target));
  });
}

/** public.answer_connection_request: 'connected' or 'none'. */
async function answerConnectionRequest({ env, actor, request }) {
  return run(async () => {
    const { request: id = null, accept = false } = await readJson(request);
    if (!(await isActiveMember(env, actor))) refuse('Sign in to answer requests.');
    if (!(await connectionsOn(env))) refuse('Connections are switched off right now.');
    const r = isId(id) ? await env.DB.prepare(`select c.* from connections c where c.id = ?1 and c.addressee_id = ?3 and c.status = 'pending' and ${SHOWS}`)
      .bind(id, (await demoOn(env)) ? 1 : 0, actor.id).first() : null;
    if (!r) refuse('That request isn\'t waiting any more.');
    const now = nowIso();
    if (accept === true) {
      await env.DB.batch([
        env.DB.prepare("update connections set status = 'accepted', responded_at = ?2 where id = ?1").bind(r.id, now),
        ...notifyLink(env, r.requester_id, 'connection_accepted', actor.id, '/connections'),
      ]);
      return json('connected');
    }
    await env.DB.batch([
      env.DB.prepare("update connections set status = 'declined', responded_at = ?2, declined_at = ?2 where id = ?1").bind(r.id, now),
      // The request's notice has nothing left to answer.
      env.DB.prepare("delete from notifications where profile_id = ?1 and kind = 'connection_request' and actor_id = ?2").bind(actor.id, r.requester_id),
    ]);
    return json('none');
  });
}

/** public.remove_connection: ends a connection, or withdraws a request you sent. True when something changed. */
async function removeConnection({ env, actor, request }) {
  return run(async () => {
    const { member: target = null } = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to manage your connections.');
    const me = actor.id;
    const r = typeof target === 'string' ? await env.DB.prepare('select * from connections where pair_key = ?1').bind(pairKey(me, target)).first() : null;
    if (!r) return json(false);
    if (r.status === 'accepted') {
      await env.DB.prepare('delete from connections where id = ?1').bind(r.id).run();
      return json(true);
    }
    if (r.requester_id === me && (r.status === 'pending' || r.status === 'declined')) {
      // Kept on record (with any decline), so asking again soon sends no new notice.
      await env.DB.batch([
        env.DB.prepare("update connections set status = 'withdrawn', responded_at = ?2 where id = ?1").bind(r.id, nowIso()),
        env.DB.prepare("delete from notifications where profile_id = ?1 and kind = 'connection_request' and actor_id = ?2").bind(target, me),
      ]);
      return json(true);
    }
    return json(false);
  });
}

// Member location ---------------------------------------------------------------------------------------------

/** public.member_place: your own place, or anyone's for the team; null otherwise. */
async function memberPlace({ env, actor, params }) {
  if (!actor.signedIn || (params.id !== actor.id && !canModerate(actor))) return json(null);
  const x = await env.DB.prepare('select country_code, region, city, from_list from member_places where profile_id = ?1').bind(params.id).first();
  return json(x ? { countryCode: x.country_code, region: x.region, city: x.city, fromList: x.from_list === 1 } : null);
}

/** private.can_edit_profile */
const canEditProfile = async (env, actor, target) => target.id === actor.id
  || (!target.deleted_at && target.is_ai !== 1 && (await staffMayEditProfile(env, actor.role, target.id, target.platform_role)));

/** public.save_member_place: saves the place and the profile's location line, which it returns. */
async function saveMemberPlace({ env, actor, request, params }) {
  return run(async () => {
    const { country, region, city, from_list: fromList = true } = await readJson(request);
    if (!actor.signedIn) refuse('Sign in first.');
    const me = actor.id;
    const c = btrim(country ?? '').toUpperCase();
    const r = btrim(region ?? '');
    const t = btrim(city ?? '');
    const who = isId(params.id) ? await env.DB.prepare('select id, display_name, location, platform_role, is_ai, deleted_at from profiles where id = ?1 and deleted_at is null').bind(params.id).first() : null;
    if (!who) refuse('Profile not found.');
    if (who.id !== me && !(await canEditProfile(env, actor, who))) refuse('You can only change your own location.');
    if (who.is_ai === 1) refuse('AI guides don\'t have a location.');
    const problem = placeProblem(c, r, t);
    if (problem) refuse(problem);
    const line = leftChars(placeDisplay(c, r, t), 60);
    const old = await env.DB.prepare('select country_code, region, city from member_places where profile_id = ?1').bind(who.id).first();
    const now = nowIso();
    const out = [
      env.DB.prepare(`insert into member_places (profile_id, country_code, region, city, from_list, updated_at, updated_by) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        on conflict (profile_id) do update set country_code = excluded.country_code, region = excluded.region, city = excluded.city,
          from_list = excluded.from_list, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(who.id, c, r, t, fromList === false ? 0 : 1, now, me),
      env.DB.prepare('update profiles set location = ?2 where id = ?1 and location is not ?2').bind(who.id, line),
    ];
    if (who.id !== me && (!old || old.country_code !== c || old.region !== r || old.city !== t)) {
      out.push(auditStatement(env, me, 'member', `Edited ${who.display_name}'s profile`, {
        kind: 'member', target: who.id, detail: 'Corrected the location',
        before: old ? { country: old.country_code, region: old.region, city: old.city } : null, after: { country: c, region: r, city: t },
      }));
    }
    await env.DB.batch(out);
    // Chapter auto-join (switch chapter_auto_join): a member setting their own place is placed in the most local chapter.
    if (who.id === me) await autoPlace(env, who.id);
    return json(line);
  });
}

/** public.my_place_needed: whether to ask where you're based. */
async function placeNeeded({ env, actor }) {
  if (!actor.signedIn || !(await moduleOn(env, 'member_location'))) return json(false);
  const row = await env.DB.prepare(`select 1 from profiles p where p.id = ?1 and p.deleted_at is null and p.is_ai = 0
    and not exists (select 1 from member_places x where x.profile_id = p.id)`).bind(actor.id).first();
  return json(Boolean(row));
}

/** public.location_stats: Admin's "Where members are", people only (no demo or AI accounts); null for everyone but the team. */
async function locationStats({ env, actor }) {
  if (!canModerate(actor)) return json(null);
  const rows = (await env.DB.prepare(`select x.country_code, x.region, x.city, count(*) as n from member_places x join profiles p on p.id = x.profile_id
    where p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and p.is_demo = 0
    group by x.country_code, x.region, x.city order by x.country_code, x.region, x.city`).all()).results;
  return json(rows.map((s) => ({ countryCode: s.country_code, region: s.region, city: s.city, members: s.n })));
}

export const peopleRoutes = [
  { method: 'GET', path: '/directory/saved', module: 'members', allow: anyone, handler: savedMembers },
  { method: 'POST', path: '/directory/saved/toggle', module: 'members', allow: anyone, handler: toggleBookmark },
  { method: 'GET', path: '/directory/spotlight', module: 'members', allow: anyone, handler: spotlight },
  { method: 'POST', path: '/directory/spotlight', module: 'members', allow: anyone, handler: saveSpotlight },
  { method: 'POST', path: '/directory/spotlight/remove', module: 'members', allow: anyone, handler: removeSpotlight },
  { method: 'POST', path: '/directory/verified', module: 'members', allow: anyone, handler: setVerified },
  { method: 'GET', path: '/directory/availability', module: 'members', allow: anyone, handler: myAvailability },
  { method: 'POST', path: '/directory/availability', module: 'members', allow: anyone, handler: saveAvailability },
  { method: 'POST', path: '/directory/settings', module: 'members', allow: anyone, handler: saveDirectorySettings },
  { method: 'POST', path: '/directory/role-group-counts', module: 'members', allow: member, handler: roleGroupCounts },
  { method: 'GET', path: '/connections/on', module: 'connections', allow: anyone, handler: connectionsModule },
  { method: 'GET', path: '/connections', module: 'connections', allow: anyone, handler: connectionRows },
  { method: 'GET', path: '/connections/pending-count', module: 'connections', allow: anyone, handler: pendingCount },
  { method: 'GET', path: '/connections/mine', module: 'connections', allow: anyone, handler: myConnections },
  { method: 'POST', path: '/connections/request', module: 'connections', allow: anyone, handler: sendConnectionRequest },
  { method: 'POST', path: '/connections/answer', module: 'connections', allow: anyone, handler: answerConnectionRequest },
  { method: 'POST', path: '/connections/remove', module: 'connections', allow: anyone, handler: removeConnection },
  { method: 'GET', path: '/places/needed', module: 'member_location', allow: anyone, handler: placeNeeded },
  { method: 'GET', path: '/places/stats', module: 'member_location', allow: anyone, handler: locationStats },
  { method: 'GET', path: '/places/:id', module: 'member_location', allow: anyone, handler: memberPlace },
  { method: 'POST', path: '/places/:id', module: 'member_location', allow: anyone, handler: saveMemberPlace },
];
