// Member activity timeline (member_activity_timeline; ECO-001). Mounted by `pnpm gen:modules`. Every route names this
// module and its access rule; the switch is checked before the handler runs (moduleGate.js, a missing row reads OFF) and
// requireLevel checks it again with the member level in force. Uses the data service only through its public door.
//
// A member's timeline lists what they have already done in the open on the site, newest first: when they joined, their
// posts outside Rooms (shown to everyone or to members), the projects they started or joined and the events they host,
// all outside Rooms and only from areas switched on. Nothing private is ever on it: no Room posts, messages, votes, saves,
// blocks or anything hidden, in the bin, demo or waiting on a moderator's look at a report. Each member chooses who sees
// theirs: only them (the start, and what no choice means) or members.
// A block either way, a deleted or hibernated member, or a member who keeps theirs to themselves all read as not here.
// This is not the Admin member activity page (ACT-001), which is for the team.
import { json, member, readJson, nowIso, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'member_activity_timeline';
export const SHOWN = ['only_me', 'members'];
export const PAGE = 25;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const NOT_HERE = () => refused('This timeline isn’t shown.', 404);

/** Not deleted, not a demo person or AI guide, not hibernated. */
const present = (alias) => `${alias}.deleted_at is null and ${alias}.trashed_at is null and ${alias}.is_demo = 0 and ${alias}.is_ai = 0
  and not exists (select 1 from member_activity hib where hib.profile_id = ${alias}.id and hib.hibernated_at is not null)`;

/** "at|key" cursor for the item after which the next page starts, or null. */
export function readCursor(raw) {
  if (typeof raw !== 'string' || raw.length > 120) return null;
  const i = raw.indexOf('|');
  if (i < 1) return null;
  const at = raw.slice(0, i);
  const k = raw.slice(i + 1);
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(at) || !/^[a-z_]+:[\w-]{1,64}$/.test(k)) return null;
  return { at, k };
}

/** A site area's switch (Projects, Challenges, Events): a missing row means on, as moduleOn reads it (none has a gate). */
const areaOn = (id) => `coalesce((select enabled from community_modules where id = '${id}'), 1) = 1`;
/** A project the Projects pages would show anyone: not binned, hidden, demo or waiting on a moderator's look at a report. */
const openProject = (p) => `${p}.space_id is null and ${p}.trashed_at is null and ${p}.hidden_at is null and ${p}.is_demo = 0
      and not exists (select 1 from project_reports r where r.project_id = ${p}.id and r.status = 'open')
      and case when ${p}.kind = 'challenge' then ${areaOn('challenges')} else ${areaOn('projects')} end`;

/**
 * Everything public a member did, as one list: kind, id, title, at, and k (kind:id, the tie-break). ?1 is the member.
 * Only what any signed-in member could already find on the site, only outside Rooms, and only from areas switched on.
 */
const ITEMS = `
  select 'joined' as kind, p.id as id, '' as title, p.created_at as at, 'joined:' || p.id as k from profiles p where p.id = ?1
  union all
  select 'post', po.id, coalesce(nullif(trim(po.title), ''), substr(trim(po.body), 1, 120)), po.created_at, 'post:' || po.id
    from posts po where po.author_id = ?1 and po.space_id is null and po.visibility in ('public', 'members')
      and po.trashed_at is null and po.hidden_at is null
  union all
  select case when pr.kind = 'challenge' then 'challenge' else 'project' end, pr.id, pr.title, pr.created_at,
      'project:' || pr.id
    from projects pr where pr.owner_id = ?1 and ${openProject('pr')}
  union all
  select case when pr.kind = 'challenge' then 'challenge_joined' else 'project_joined' end, pr.id, pr.title, pm.joined_at,
      'project_joined:' || pr.id
    from project_members pm join projects pr on pr.id = pm.project_id
    where pm.profile_id = ?1 and (pr.owner_id is null or pr.owner_id <> ?1) and ${openProject('pr')}
  union all
  select 'event', e.id, e.title, e.created_at, 'event:' || e.id
    from events e where e.created_by = ?1 and e.space_id is null and e.trashed_at is null and e.is_demo = 0
      and e.approval = 'approved' and e.status <> 'cancelled' and ${areaOn('events')}`;

/** One page of a member's timeline, newest first. */
async function page(env, profileId, rawCursor) {
  const cursor = readCursor(rawCursor);
  const where = cursor ? 'where (t.at < ?2 or (t.at = ?2 and t.k < ?3))' : '';
  const binds = cursor ? [profileId, cursor.at, cursor.k] : [profileId];
  const { results } = await env.DB.prepare(`select * from (${ITEMS}) t ${where} order by t.at desc, t.k desc limit ${PAGE + 1}`)
    .bind(...binds).all();
  const more = results.length > PAGE;
  const items = results.slice(0, PAGE).map((r) => ({ kind: r.kind, id: r.kind === 'joined' ? null : r.id, title: r.title ?? '', at: r.at }));
  const last = results[PAGE - 1];
  return { items, next: more ? `${last.at}|${last.k}` : null };
}

const shownFor = async (env, id) => (await env.DB.prepare('select shown from member_activity_timeline_prefs where profile_id = ?1').bind(id).first())?.shown ?? 'only_me';

/** GET /m/member-activity-timeline/me?before= (signed in): my own timeline and who I show it to. */
async function mine({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const me = await env.DB.prepare('select handle, display_name from profiles where id = ?1').bind(actor.id).first();
  return json({ shown: await shownFor(env, actor.id), person: { handle: me?.handle ?? null, display_name: me?.display_name ?? '' }, ...(await page(env, actor.id, new URL(request.url).searchParams.get('before'))) });
}

/** PUT /m/member-activity-timeline/me { shown: only_me|members } (signed in): who sees my timeline. */
async function choose({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const b = await readJson(request);
  if (!SHOWN.includes(b.shown)) return refused('Choose who sees your timeline: only you, or members.');
  await env.DB.prepare(`insert into member_activity_timeline_prefs (profile_id, shown, updated_at) values (?1, ?2, ?3)
    on conflict (profile_id) do update set shown = excluded.shown, updated_at = excluded.updated_at`).bind(actor.id, b.shown, nowIso()).run();
  return json({ shown: b.shown });
}

/** GET /m/member-activity-timeline/u/:handle?before= (signed in): another member's timeline, if they show it to members. */
async function theirs({ env, actor, params, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const handle = typeof params.handle === 'string' ? params.handle.trim() : '';
  if (!/^[\w.-]{1,40}$/.test(handle)) return NOT_HERE();
  const p = await env.DB.prepare(`select p.id, p.handle, p.display_name from profiles p where p.handle = ?1 and ${present('p')}`).bind(handle).first();
  if (!p) return NOT_HERE();
  const own = p.id === actor.id;
  if (!own) {
    if ((await shownFor(env, p.id)) !== 'members') return NOT_HERE();
    const blocked = await env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)')
      .bind(actor.id, p.id).first();
    if (blocked) return NOT_HERE();
  }
  return json({ own, person: { handle: p.handle, display_name: p.display_name }, ...(await page(env, p.id, new URL(request.url).searchParams.get('before'))) });
}

export const routes = [
  { method: 'GET', path: '/m/member-activity-timeline/me', module: ID, allow: member, handler: mine },
  { method: 'PUT', path: '/m/member-activity-timeline/me', module: ID, allow: member, handler: choose },
  { method: 'GET', path: '/m/member-activity-timeline/u/:handle', module: ID, allow: member, handler: theirs },
];
