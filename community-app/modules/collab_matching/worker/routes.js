// collab_matching (Beginners welcome, Collective+ module 07): data-service routes. Mounted automatically by
// `pnpm gen:modules` (cloudflare/data/src/moduleRoutes.generated.js). Every route names this module and an access rule;
// the switch, and its parent Projects, are checked before a handler runs (moduleGate.js: a kit switch with no row reads
// OFF, so with no row every route answers 404 module_off). The data service is used only through its public door.
//
// What it adds to Projects (it is a feature of Projects, not a new system):
//   - an owner marks a project "Beginners welcome", with the roles they would teach and a short note;
//   - Collective+ Emerging members (the level in force for this module) see those projects, filtered by role and place,
//     and a "Projects that welcome you" list ranked by the roles and place on their own profile;
//   - "I'd like to help" is checked here, then sent through the site's own join path (POST /projects/:id/join-requests:
//     its Projects rules, its join request and the owner's notification and push), so the owner accepts it where every
//     request is answered (POST /join-requests/:id/answer) and the member can withdraw it there too. This module only
//     remembers that the request came from here (POST …/help/sent).
// Members below the level see the list as a preview (access 'view') and can't send. Hidden, trashed, deleted, demo and
// hibernated people never appear, nor projects that are hidden, trashed, reported, closed, in a private Room or a
// challenge; blocks either way hide both sides; an owner whose "Who can message me" is Nobody can't be sent offers.
import { json, readJson, nowIso, member, requireLevel, levelAccess, auditStatement } from '../../../cloudflare/data/src/public.js';
import { cleanRoleIds, rankProjects, samePlace, DAILY_HELP_LIMIT, MAX_LEARN_ROLES } from './match.js';

const ID = 'collab_matching';
const BASE = '/m/collab-matching';
const DAY = 86400e3;
/** module.json's level ({ "min": "emerging", "below": "view" }), used when the owner has set none in Admin › Modules. */
const DEFAULT_RULE = { kind: 'min', tier: 'storyteller', below: 'view' };

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s, fallback) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? fallback; } catch { return fallback; } };
const chars = (s) => [...String(s ?? '')].length;
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const trim = (s) => (typeof s === 'string' ? s.trim() : '');
const isStaff = (a) => Boolean(a?.signedIn && !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin'));
const isSuperAdmin = (a) => Boolean(a?.signedIn && !a.viewAs && a.role === 'super_admin');

async function ruleOf(env, id, fallback = null) {
  const row = await env.DB.prepare('select rule from module_access where module_id = ?1').bind(id).first();
  return parse(row?.rule, null) ?? fallback;
}

/** 'full', 'view' or 'locked' for this module, by the level in force (the switch was already checked). */
const accessHere = async (env, actor) => levelAccess(env, actor, await ruleOf(env, ID, DEFAULT_RULE));

/** Whether Projects itself is locked for this person by its own level setting (as projects.js moduleAccessFor). */
async function projectsLocked(env, actor) {
  const rule = await ruleOf(env, 'projects');
  return rule ? (await levelAccess(env, actor, rule)) === 'locked' : false;
}

const hibernationOn = async (env) =>
  (await env.DB.prepare("select enabled from community_modules where id = 'account_hibernation'").first())?.enabled === 1;

/**
 * SQL over projects `p` and their owner `o` (?1 is the reader's id): an open project (not a challenge) that anyone in the
 * community may know about, whose owner is a real, present member the reader hasn't blocked and isn't blocked by.
 */
function visibleSql(hibernation) {
  return `p.kind = 'project' and p.status = 'open' and p.trashed_at is null and p.hidden_at is null and p.is_demo = 0
    and not exists (select 1 from project_reports r where r.project_id = p.id and r.status = 'open')
    and (p.space_id is null or exists (select 1 from spaces s where s.id = p.space_id and s.trashed_at is null and s.visibility <> 'private'))
    and o.deleted_at is null and o.trashed_at is null and o.is_demo = 0 and coalesce(o.is_ai, 0) = 0
    and not exists (select 1 from member_blocks x where (x.blocker_id = ?1 and x.blocked_id = o.id) or (x.blocker_id = o.id and x.blocked_id = ?1))
    ${hibernation ? 'and not exists (select 1 from member_activity h where h.profile_id = o.id and h.hibernated_at is not null)' : ''}`;
}

/** Role ids -> labels, for the roles that exist. */
async function roleLabels(env, ids) {
  const list = [...new Set(ids)].slice(0, 90);
  if (!list.length) return new Map();
  const { results } = await env.DB.prepare(`select id, label from roles where id in (${list.map((_, i) => '?' + (i + 1)).join(',')})`).bind(...list).all();
  return new Map(results.map((r) => [r.id, r.label]));
}

/** Every Beginners welcome project the reader may see, newest marked first, with the reader's own standing on each. */
async function welcomeProjects(env, actor) {
  if (await projectsLocked(env, actor)) return [];
  const { results } = await env.DB.prepare(`select p.id, p.title, p.summary, p.stage_key, p.location, p.genre, p.format, p.owner_id,
      o.handle, o.display_name, o.avatar, c.learn_roles, c.note, c.created_at as marked_at,
      exists (select 1 from project_members m where m.project_id = p.id and m.profile_id = ?1) as on_team,
      exists (select 1 from project_requests q where q.project_id = p.id and q.requester_id = ?1 and q.status = 'pending') as asked
    from collab_matching_projects c join projects p on p.id = c.project_id join profiles o on o.id = p.owner_id
    where ${visibleSql(await hibernationOn(env))}
    order by c.created_at desc limit 200`).bind(actor.id).all();
  const rows = results.map((r) => ({ ...r, learnRoles: cleanRoleIds(parse(r.learn_roles, [])) }));
  const labels = await roleLabels(env, rows.flatMap((r) => r.learnRoles));
  return rows.map((r) => ({
    id: r.id, title: r.title, summary: r.summary, stageKey: r.stage_key, location: r.location, genre: r.genre, format: r.format,
    note: r.note, markedAt: r.marked_at,
    learnRoles: r.learnRoles.filter((id) => labels.has(id)).map((id) => ({ id, label: labels.get(id) })),
    owner: { id: r.owner_id, handle: r.handle, displayName: r.display_name, avatar: parse(r.avatar, null) },
    mine: r.owner_id === actor.id, onTeam: r.on_team === 1, asked: r.asked === 1,
  }));
}

/** The roles and place a member chose to show on their profile (no place while "Show my location" is off). */
async function sharedProfile(env, id) {
  const [roles, p, s] = await Promise.all([
    env.DB.prepare('select role_id from profile_roles where profile_id = ?1 order by rank').bind(id).all(),
    env.DB.prepare('select location from profiles where id = ?1').bind(id).first(),
    env.DB.prepare('select show_location from account_settings where profile_id = ?1').bind(id).first(),
  ]);
  return { memberRoles: roles.results.map((r) => r.role_id), place: s && s.show_location === 0 ? '' : trim(p?.location) };
}

/** GET /projects?role=<role id>&near=<place>: the Beginners welcome list, for the Projects filter. */
async function listProjects({ env, actor, url }) {
  const access = await accessHere(env, actor);
  if (access === 'locked') return requireLevel(env, actor, ID);
  const role = trim(url.searchParams.get('role'));
  const near = trim(url.searchParams.get('near')).slice(0, 80);
  let projects = await welcomeProjects(env, actor);
  if (role) projects = projects.filter((p) => !p.learnRoles.length || p.learnRoles.some((r) => r.id === role));
  if (near) projects = projects.filter((p) => samePlace(near, p.location));
  return json({ access, projects: projects.slice(0, 60) });
}

/** GET /for-me: "Projects that welcome you", ranked by the roles and place on the member's profile. */
async function forMe({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const me = await sharedProfile(env, actor.id);
  const open = (await welcomeProjects(env, actor)).filter((p) => !p.mine && !p.onTeam && !p.asked)
    .map((p) => ({ ...p, learnRoleIds: p.learnRoles.map((r) => r.id) }));
  const ranked = rankProjects(me, open.map((p) => ({ ...p, learnRoles: p.learnRoleIds }))).slice(0, 12);
  const byId = new Map(open.map((p) => [p.id, p]));
  return json({
    usedRoles: me.memberRoles.length > 0, usedPlace: Boolean(me.place),
    projects: ranked.map((r) => {
      const { learnRoleIds, ...p } = byId.get(r.id);
      return { ...p, why: { roles: r.why.roleMatches, anyRole: r.why.anyRole, near: r.why.near, newThisWeek: r.why.fresh } };
    }),
  });
}

async function ownProject(env, actor, id) {
  if (!isId(id)) return null;
  const p = await env.DB.prepare('select id, owner_id, kind, trashed_at from projects where id = ?1').bind(id).first();
  if (!p || p.trashed_at || p.kind !== 'project') return null;
  return { ...p, canEdit: Boolean(actor.signedIn && !actor.viewAs && actor.id === p.owner_id) || isSuperAdmin(actor) };
}

/** GET /projects/:id/welcome: whether a project welcomes beginners, and whether the reader may change that. */
async function getWelcome({ env, actor, params }) {
  const p = await ownProject(env, actor, params.id);
  if (!p) return refused("That project isn't there.", 404);
  if (!p.canEdit && !isStaff(actor)) {
    const seen = (await welcomeProjects(env, actor)).find((x) => x.id === p.id);
    return json({ welcome: Boolean(seen), learnRoles: seen?.learnRoles ?? [], note: seen?.note ?? '', canEdit: false });
  }
  const c = await env.DB.prepare('select learn_roles, note from collab_matching_projects where project_id = ?1').bind(p.id).first();
  const ids = cleanRoleIds(parse(c?.learn_roles, []));
  const labels = await roleLabels(env, ids);
  return json({ welcome: Boolean(c), learnRoles: ids.filter((i) => labels.has(i)).map((i) => ({ id: i, label: labels.get(i) })), note: c?.note ?? '', canEdit: p.canEdit });
}

/** POST /projects/:id/welcome { on, learnRoles, note }: the owner (or the Super Admin) marks or unmarks a project. */
async function setWelcome({ env, actor, params, request }) {
  const p = await ownProject(env, actor, params.id);
  if (!p) return refused("That project isn't there.", 404);
  if (!p.canEdit) return refused('Only the project’s owner can change this.', 403);
  const body = await readJson(request);
  const on = body.on === true;
  const before = await env.DB.prepare('select learn_roles, note from collab_matching_projects where project_id = ?1').bind(p.id).first();
  const out = [];
  let after = null;
  if (on) {
    const asked = Array.isArray(body.learnRoles) ? body.learnRoles : [];
    if (asked.length > MAX_LEARN_ROLES) return refused(`Pick up to ${MAX_LEARN_ROLES} roles.`);
    const ids = cleanRoleIds(asked);
    const labels = ids.length
      ? new Map((await env.DB.prepare(`select id from roles where active = 1 and id in (${ids.map((_, i) => '?' + (i + 1)).join(',')})`).bind(...ids).all()).results.map((r) => [r.id, true]))
      : new Map();
    if (ids.some((i) => !labels.has(i))) return refused('One of those roles isn’t on the list.');
    const note = trim(body.note);
    if (chars(note) > 280) return refused('Keep the note to 280 characters.');
    after = { learnRoles: ids, note };
    out.push(env.DB.prepare(`insert into collab_matching_projects (project_id, learn_roles, note, marked_by, created_at, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?5)
        on conflict (project_id) do update set learn_roles = excluded.learn_roles, note = excluded.note, marked_by = excluded.marked_by, updated_at = excluded.updated_at`)
      .bind(p.id, JSON.stringify(ids), note, actor.id, nowIso()));
  } else {
    // Unmarking keeps every offer already sent: they are join requests the owner can still answer.
    out.push(env.DB.prepare('delete from collab_matching_projects where project_id = ?1').bind(p.id));
  }
  if (actor.id !== p.owner_id) {
    out.push(auditStatement(env, actor.id, 'project', `${on ? 'Marked' : 'Unmarked'} a member's project as Beginners welcome`, {
      kind: 'project', target: p.id,
      before: before ? { learnRoles: parse(before.learn_roles, []), note: before.note } : null, after,
    }));
  }
  await env.DB.batch(out);
  return json({ welcome: on });
}

/**
 * POST /projects/:id/help { roleId?, role }: the checks before "I'd like to help". It writes nothing: the app then sends the
 * offer through the site's own join path (POST /projects/:id/join-requests, which applies the Projects rules, writes the
 * request and notifies the owner with their push), and records it here with POST /projects/:id/help/sent. Answers
 * { role }: the role's name to send with the request.
 */
async function checkHelp({ env, actor, params, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('Viewing the site as a level is look-only.', 403);
  if (!isId(params.id)) return refused("That project isn't there.", 404);
  const projectsRule = await ruleOf(env, 'projects');
  if (projectsRule && (await levelAccess(env, actor, projectsRule)) !== 'full') return refused('Joining projects starts at Collective+ Emerging.', 403);
  const project = (await welcomeProjects(env, actor)).find((x) => x.id === params.id);
  if (!project) return refused("That project isn't taking beginners right now.", 404);
  if (project.mine) return refused('This is your own project.');
  if (project.onTeam) return refused("You're already on this team.");
  if (project.asked) return refused('You already asked to join. The owner will answer.');
  const since = new Date(Date.now() - DAY).toISOString();
  const [mineToday, who] = await Promise.all([
    env.DB.prepare('select count(*) as n from collab_matching_interest where requester_id = ?1 and created_at > ?2').bind(actor.id, since).first(),
    env.DB.prepare('select who_can_message from account_settings where profile_id = ?1').bind(project.owner.id).first(),
  ]);
  if (mineToday.n >= DAILY_HELP_LIMIT) return refused(`You've offered to help on ${DAILY_HELP_LIMIT} projects today. Try again tomorrow.`, 429);
  if (who?.who_can_message === 'nobody') return refused("This project's owner isn't taking messages right now.", 403);

  const body = await readJson(request);
  const roleId = trim(body.roleId) || null;
  let role = trim(body.role);
  if (roleId) {
    const r = project.learnRoles.find((x) => x.id === roleId)
      ?? (await env.DB.prepare('select id, label from roles where id = ?1 and active = 1').bind(roleId).first());
    if (!r) return refused('That role isn’t on the list.');
    role = r.label;
  }
  if (chars(role) < 2) return refused("Say which role you'd like to take on.");
  return json({ role: left(role, 80) });
}

/**
 * POST /projects/:id/help/sent { requestId, roleId? }: remembers that a join request the member just sent through the site's
 * own join path came from Beginners welcome, so the owner's page and the daily limit can count it.
 */
async function recordHelp({ env, actor, params, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const body = await readJson(request);
  const requestId = trim(body.requestId);
  if (!isId(params.id) || !isId(requestId)) return refused("That request isn't there.", 404);
  const since = new Date(Date.now() - 10 * 60e3).toISOString();
  const q = await env.DB.prepare(`select q.id from project_requests q join collab_matching_projects c on c.project_id = q.project_id
    where q.id = ?1 and q.project_id = ?2 and q.requester_id = ?3 and q.status = 'pending' and q.created_at > ?4
      and not exists (select 1 from collab_matching_interest i where i.request_id = q.id)`).bind(requestId, params.id, actor.id, since).first();
  if (!q) return refused("That request isn't there.", 404);
  const roleId = trim(body.roleId) || null;
  await env.DB.prepare('insert into collab_matching_interest (id, project_id, requester_id, role_id, request_id, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(crypto.randomUUID(), params.id, actor.id, roleId && roleId.length <= 80 ? roleId : null, requestId, nowIso()).run();
  return json({ requestId });
}

/** GET /projects/:id/helpers: for the owner, who offered from Beginners welcome and where each request stands. */
async function helpers({ env, actor, params }) {
  const p = await ownProject(env, actor, params.id);
  if (!p) return refused("That project isn't there.", 404);
  if (!p.canEdit && !isStaff(actor)) return refused('Only the project’s owner can see this.', 403);
  const hib = await hibernationOn(env);
  const { results } = await env.DB.prepare(`select i.request_id, i.role_id, i.created_at, q.status, q.role, q.message,
      pr.id as pid, pr.handle, pr.display_name, pr.avatar
    from collab_matching_interest i
    join project_requests q on q.id = i.request_id
    join profiles pr on pr.id = i.requester_id
    where i.project_id = ?1 and pr.deleted_at is null and pr.trashed_at is null and pr.is_demo = 0
      and not exists (select 1 from member_blocks x where (x.blocker_id = ?2 and x.blocked_id = pr.id) or (x.blocker_id = pr.id and x.blocked_id = ?2))
      ${hib ? 'and not exists (select 1 from member_activity h where h.profile_id = pr.id and h.hibernated_at is not null)' : ''}
    order by i.created_at desc limit 100`).bind(p.id, p.owner_id).all();
  return json(results.map((r) => ({
    requestId: r.request_id, status: r.status, role: r.role, message: r.message, sentAt: r.created_at,
    member: { id: r.pid, handle: r.handle, displayName: r.display_name, avatar: parse(r.avatar, null) },
  })));
}

/** GET /mine: the reader's own open projects, each with whether it welcomes beginners and how many offers are open. */
async function mine({ env, actor }) {
  if (actor.viewAs) return json([]);
  const { results } = await env.DB.prepare(`select p.id, p.title, p.location, (c.project_id is not null) as welcome,
      (select count(*) from collab_matching_interest i join project_requests q on q.id = i.request_id
        where i.project_id = p.id and q.status = 'pending') as waiting
    from projects p left join collab_matching_projects c on c.project_id = p.id
    where p.owner_id = ?1 and p.kind = 'project' and p.status = 'open' and p.trashed_at is null
    order by p.updated_at desc limit 50`).bind(actor.id).all();
  return json(results.map((r) => ({ id: r.id, title: r.title, location: r.location, welcome: r.welcome === 1, waiting: r.waiting })));
}

/** GET /roles: the role list an owner picks from. */
async function roles({ env }) {
  const { results } = await env.DB.prepare('select id, label from roles where active = 1 and custom = 0 order by label limit 600').all();
  return json(results);
}

export const routes = [
  { method: 'GET', path: `${BASE}/projects`, module: ID, allow: member, handler: listProjects },
  { method: 'GET', path: `${BASE}/for-me`, module: ID, allow: member, handler: forMe },
  { method: 'GET', path: `${BASE}/roles`, module: ID, allow: member, handler: roles },
  { method: 'GET', path: `${BASE}/mine`, module: ID, allow: member, handler: mine },
  { method: 'GET', path: `${BASE}/projects/:id/welcome`, module: ID, allow: member, handler: getWelcome },
  { method: 'POST', path: `${BASE}/projects/:id/welcome`, module: ID, allow: member, handler: setWelcome },
  { method: 'POST', path: `${BASE}/projects/:id/help`, module: ID, allow: member, handler: checkHelp },
  { method: 'POST', path: `${BASE}/projects/:id/help/sent`, module: ID, allow: member, handler: recordHelp },
  { method: 'GET', path: `${BASE}/projects/:id/helpers`, module: ID, allow: member, handler: helpers },
];
