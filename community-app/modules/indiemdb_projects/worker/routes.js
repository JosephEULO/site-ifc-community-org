// IndieMDb project pages (indiemdb_projects, INDIEMDB-001, Collective+ module 21). Mounted by `pnpm gen:modules`. A feature
// of the IndieMDb connector: off while the connector (or the IndieMDb site switch above it) is off.
//
//   GET  /m/indiemdb-projects/mine                   the member's projects (to publish) and team credits (to agree to)
//   POST /m/indiemdb-projects/projects/:id/publish   the owner publishes or unpublishes; the team can take one down
//   POST /m/indiemdb-projects/projects/:id/credit    a team member says yes or no to being named on IndieMDb
//   GET  /m/indiemdb-projects/projects/:id           what IndieMDb shows: published, visible projects only
//   GET  /m/indiemdb-projects/people/:handle         the published projects that name a member
//   GET  /m/indiemdb-projects/link/:id               the "View on IndieMDb" address for a published project, or null
//
// Only published projects appear, and only while the owner's level still includes this. Only team members who said yes
// are named; nobody is named by default. Deleted, trashed, demo, AI and hibernated members are never named, and a member's
// handle comes only when their profile is open to everyone, and a link to their own page only when they also published
// one (module 15). Projects in a private or by-application Room can't be published or shown. The team's take-downs are audited.
import { anyone, auditStatement, json, kitModuleOn, member, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'indiemdb_projects';
const CONNECTOR = 'indiemdb_connector';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[A-Za-z0-9_.-]{1,40}$/;

const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const notFound = () => json({ error: 'not_found', errors: ['That isn’t on IndieMDb.'] }, 404);
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isTeam = (actor) => Boolean(actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin'));

function indiemdbOrigin(env) {
  try {
    const u = new URL(String(env.INDIEMDB_ORIGIN ?? ''));
    return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash && !u.username ? u.origin : null;
  } catch { return null; }
}

const ACTIVE = (a) => `${a}.deleted_at is null and ${a}.trashed_at is null and ${a}.is_ai = 0
  and (${a}.is_demo = 0 or coalesce((select enabled from community_modules where id = 'demo_content'), 0) = 1)
  and (coalesce((select enabled from community_modules where id = 'account_hibernation'), 0) = 0
       or not exists (select 1 from member_activity h where h.profile_id = ${a}.id and h.hibernated_at is not null))`;
const OPEN = (a) => `exists (select 1 from account_settings s where s.profile_id = ${a}.id and s.profile_visible_to = 'everyone')`;

/** Which of these members have their own IndieMDb page (module 15's table, read only while it is on), to link them. */
async function withPages(env, ids) {
  if (!ids.length || !(await kitModuleOn(env, 'indiemdb_profile'))) return new Set();
  try {
    const { results } = await env.DB.prepare(`select profile_id from indiemdb_profile_publish where published = 1 and profile_id in (${ids.map((_, i) => '?' + (i + 1)).join(',')})`).bind(...ids).all();
    return new Set(results.map((r) => r.profile_id));
  } catch { return new Set(); } // its table isn't there yet
}
// A project IndieMDb may show: a live project (not trashed, hidden or under review), the Projects switch on, and not inside
// a private or by-application Room or a trashed one (those Rooms' members never agreed to the open web).
const VISIBLE_PROJECT = (p) => `${p}.kind = 'project' and ${p}.trashed_at is null and ${p}.hidden_at is null
  and coalesce((select enabled from community_modules where id = 'projects'), 1) = 1
  and (${p}.space_id is null or not exists (select 1 from spaces sp where sp.id = ${p}.space_id
       and (sp.trashed_at is not null or sp.visibility in ('private', 'application'))))
  and (${p}.is_demo = 0 or coalesce((select enabled from community_modules where id = 'demo_content'), 0) = 1)
  and not exists (select 1 from project_reports r where r.project_id = ${p}.id and r.status = 'open')`;

const blockedBetween = async (env, a, b) => Boolean(a && b && a !== b && (await env.DB.prepare(
  'select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first()));
const allOn = async (env) => (await kitModuleOn(env, ID)) && (await kitModuleOn(env, CONNECTOR));
const asMember = (p) => ({ signedIn: true, id: p.id, role: p.platform_role });

/** The switch for a signed-in member, keeping a level refusal to report as "view": [refusal or null, access]. */
async function gate(env, actor) {
  const off = await requireLevel(env, actor, ID);
  if (off && off.status !== 403) return [off, null];
  // requireLevel checks this feature and the connector; the IndieMDb site switch above the connector is checked here.
  if (!isTeam(actor) && !(await allOn(env))) return [OFF(), null];
  return [null, off ? 'view' : 'full'];
}

async function mine({ env, actor }) {
  const [off, access] = await gate(env, actor);
  if (off) return off;
  const owned = (await env.DB.prepare(`select p.id, p.title, coalesce(x.published, 0) as published, (${VISIBLE_PROJECT('p')}) as allowed from projects p
    left join indiemdb_projects_published x on x.project_id = p.id
    where p.owner_id = ?1 and p.kind = 'project' and p.trashed_at is null order by p.updated_at desc limit 50`).bind(actor.id).all()).results;
  const team = owned.length ? (await env.DB.prepare(`select m.project_id, a.handle, a.display_name, m.role, c.answer from project_members m
    join profiles a on a.id = m.profile_id left join indiemdb_projects_credits c on c.project_id = m.project_id and c.profile_id = m.profile_id
    where m.project_id in (${owned.map((_, i) => '?' + (i + 1)).join(',')}) and m.profile_id <> ?${owned.length + 1} and ${ACTIVE('a')}
    order by a.display_name`).bind(...owned.map((p) => p.id), actor.id).all()).results : [];
  const credited = (await env.DB.prepare(`select p.id, p.title, m.role, c.answer, coalesce(x.published, 0) as published, o.display_name as owner_name
    from project_members m join projects p on p.id = m.project_id left join profiles o on o.id = p.owner_id
    left join indiemdb_projects_credits c on c.project_id = m.project_id and c.profile_id = m.profile_id
    left join indiemdb_projects_published x on x.project_id = p.id
    where m.profile_id = ?1 and (p.owner_id is null or p.owner_id <> ?1) and ${VISIBLE_PROJECT('p')} order by p.updated_at desc limit 50`).bind(actor.id).all()).results;
  return json({
    access,
    owned: owned.map((p) => ({ id: p.id, title: p.title, published: p.published === 1, allowed: p.allowed === 1,
      team: team.filter((t) => t.project_id === p.id).map((t) => ({ handle: t.handle, name: t.display_name, role: t.role, answer: t.answer ?? null })) })),
    credited: credited.map((c) => ({ id: c.id, title: c.title, role: c.role, owner_name: c.owner_name ?? null, published: c.published === 1, answer: c.answer ?? null })),
  });
}

async function publish({ env, actor, params, request }) {
  const [off, access] = await gate(env, actor);
  if (off) return off;
  if (!UUID_RE.test(params.id ?? '')) return notFound();
  const body = await readJson(request, 1024);
  if (typeof body?.published !== 'boolean') return refused('Say whether to publish it.');
  const p = await env.DB.prepare(`select p.id, p.title, p.owner_id, coalesce(x.published, 0) as published from projects p
    left join indiemdb_projects_published x on x.project_id = p.id where p.id = ?1 and p.kind = 'project' and p.trashed_at is null`).bind(params.id).first();
  if (!p) return notFound();
  const owner = p.owner_id === actor.id;
  const now = nowIso();
  if (body.published) {
    if (!owner) return refused('Only the project’s owner can publish it on IndieMDb.', 403);
    if (access !== 'full') return json({ error: 'level_needed', errors: ['Your membership level doesn’t include this yet.'] }, 403);
    const visible = await env.DB.prepare(`select 1 from projects p where p.id = ?1 and ${VISIBLE_PROJECT('p')}`).bind(p.id).first();
    if (!visible) return refused('This project can’t go on IndieMDb while it’s hidden, under review or in a private Room.', 409);
    await env.DB.prepare(`insert into indiemdb_projects_published (project_id, published, published_by, published_at, updated_at) values (?1, 1, ?2, ?3, ?3)
      on conflict (project_id) do update set published = 1, published_by = excluded.published_by,
      published_at = coalesce(case when indiemdb_projects_published.published = 1 then indiemdb_projects_published.published_at end, excluded.published_at),
      updated_at = excluded.updated_at`).bind(p.id, actor.id, now).run();
    return json({ published: true });
  }
  if (!owner && !isTeam(actor)) return refused('Only the project’s owner can take it off IndieMDb.', 403);
  const stmts = [env.DB.prepare(`insert into indiemdb_projects_published (project_id, published, updated_at) values (?1, 0, ?2)
    on conflict (project_id) do update set published = 0, published_at = null, updated_at = excluded.updated_at`).bind(p.id, now)];
  if (!owner && p.published === 1) {
    stmts.push(auditStatement(env, actor.id, 'indiemdb', `Took the project “${p.title}” off IndieMDb`, { kind: 'project', target: p.id, before: { published: true }, after: { published: false } }));
  }
  await env.DB.batch(stmts);
  return json({ published: false });
}

async function answerCredit({ env, actor, params, request }) {
  const [off] = await gate(env, actor);
  if (off) return off;
  if (!UUID_RE.test(params.id ?? '')) return notFound();
  const body = await readJson(request, 1024);
  if (body?.answer !== 'yes' && body?.answer !== 'no') return refused('Answer yes or no.');
  const onTeam = await env.DB.prepare('select 1 from project_members m join projects p on p.id = m.project_id where m.project_id = ?1 and m.profile_id = ?2 and p.trashed_at is null')
    .bind(params.id, actor.id).first();
  if (!onTeam) return refused('Only the project’s team can answer that.', 403);
  await env.DB.prepare(`insert into indiemdb_projects_credits (project_id, profile_id, answer, answered_at) values (?1, ?2, ?3, ?4)
    on conflict (project_id, profile_id) do update set answer = excluded.answer, answered_at = excluded.answered_at`).bind(params.id, actor.id, body.answer, nowIso()).run();
  return json({ answer: body.answer });
}

export async function publicProjectPage(env, actor, id) {
  if (!UUID_RE.test(id ?? '')) return null;
  const p = await env.DB.prepare(`select p.id, p.title, p.summary, p.description, p.stage_key, p.genre, p.format, p.location, p.owner_id, x.published_at
    from projects p join indiemdb_projects_published x on x.project_id = p.id and x.published = 1
    where p.id = ?1 and ${VISIBLE_PROJECT('p')}`).bind(id).first();
  if (!p?.owner_id) return null;
  const owner = await env.DB.prepare(`select a.id, a.handle, a.display_name, a.platform_role, (${OPEN('a')}) as open from profiles a where a.id = ?1 and ${ACTIVE('a')}`).bind(p.owner_id).first();
  if (!owner) return null;
  if (await requireLevel(env, asMember(owner), ID)) return null; // the owner's level no longer includes it: not shown, choice kept
  if (actor?.signedIn && (await blockedBetween(env, actor.id, owner.id))) return null;
  const { results } = await env.DB.prepare(`select a.id, a.handle, a.display_name, m.role, (${OPEN('a')}) as open from project_members m
    join profiles a on a.id = m.profile_id
    join indiemdb_projects_credits c on c.project_id = m.project_id and c.profile_id = m.profile_id and c.answer = 'yes'
    where m.project_id = ?1 and m.profile_id <> ?2 and ${ACTIVE('a')} order by m.joined_at`).bind(p.id, owner.id).all();
  const blocked = new Set();
  if (actor?.signedIn) for (const r of results) if (await blockedBetween(env, actor.id, r.id)) blocked.add(r.id);
  const origin = indiemdbOrigin(env);
  const pages = await withPages(env, [owner.id, ...results.map((r) => r.id)]);
  // Named by their choice; linked to their own IndieMDb page only when their profile is open and they published one.
  const person = (r) => {
    const linked = r.open === 1 && pages.has(r.id);
    return { name: r.display_name, handle: r.open === 1 ? r.handle : null, url: linked && origin ? `${origin}/people/${encodeURIComponent(r.handle)}` : null };
  };
  return {
    id: p.id, title: p.title, summary: p.summary, description: p.description, stage: p.stage_key, genre: p.genre, format: p.format, location: p.location,
    published_at: p.published_at,
    owner: person(owner),
    credits: results.filter((r) => !blocked.has(r.id)).map((r) => ({ ...person(r), role: r.role })),
  };
}

async function projectsOf(env, actor, handle) {
  if (!HANDLE_RE.test(handle ?? '')) return null;
  const who = await env.DB.prepare(`select a.id from profiles a where a.handle = ?1 collate nocase and ${ACTIVE('a')} and ${OPEN('a')}`).bind(handle).first();
  if (!who || (actor?.signedIn && (await blockedBetween(env, actor.id, who.id)))) return null;
  const { results } = await env.DB.prepare(`select p.id from projects p join indiemdb_projects_published x on x.project_id = p.id and x.published = 1
    where ${VISIBLE_PROJECT('p')} and (p.owner_id = ?1 or exists (select 1 from project_members m join indiemdb_projects_credits c
      on c.project_id = m.project_id and c.profile_id = m.profile_id and c.answer = 'yes' where m.project_id = p.id and m.profile_id = ?1))
    order by x.published_at desc limit 50`).bind(who.id).all();
  const out = [];
  for (const r of results) {
    const page = await publicProjectPage(env, actor, r.id);
    if (page) out.push({ id: page.id, title: page.title, role: page.owner.handle?.toLowerCase() === handle.toLowerCase() ? 'owner' : page.credits.find((c) => c.handle?.toLowerCase() === handle.toLowerCase())?.role ?? '' });
  }
  return out;
}

export const routes = [
  {
    method: 'GET', path: '/m/indiemdb-projects/link/:id', module: ID, allow: anyone,
    handler: async ({ env, actor, params }) => {
      if (!(await allOn(env))) return OFF();
      const origin = indiemdbOrigin(env);
      const page = origin ? await publicProjectPage(env, actor, params.id) : null;
      return json({ url: page ? `${origin}/projects/${page.id}` : null });
    },
  },
  { method: 'GET', path: '/m/indiemdb-projects/mine', module: ID, allow: member, handler: mine },
  { method: 'POST', path: '/m/indiemdb-projects/projects/:id/publish', module: ID, allow: member, handler: publish },
  { method: 'POST', path: '/m/indiemdb-projects/projects/:id/credit', module: ID, allow: member, handler: answerCredit },
  {
    method: 'GET', path: '/m/indiemdb-projects/projects/:id', module: ID, allow: anyone,
    handler: async ({ env, actor, params }) => {
      if (!(await allOn(env))) return OFF();
      const project = await publicProjectPage(env, actor, params.id);
      return project ? json({ project }) : notFound();
    },
  },
  {
    method: 'GET', path: '/m/indiemdb-projects/people/:handle', module: ID, allow: anyone,
    handler: async ({ env, actor, params }) => {
      if (!(await allOn(env))) return OFF();
      const projects = await projectsOf(env, actor, params.handle);
      return projects ? json({ projects }) : notFound();
    },
  },
];
