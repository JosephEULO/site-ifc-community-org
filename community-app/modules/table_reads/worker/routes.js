// Table reads (table_reads; TALENT-001; docs/collective-plus/modules/12-table-reads). Mounted by `pnpm gen:modules`.
// Every route names this module and its access rule; the switch and its parent (events) are checked before the handler
// runs (moduleGate.js: a missing row reads OFF) and again by requireLevel. Uses the data service only through its public
// door.
//
// A table read is an event its host (the event's creator) marks as one. It isn't a new event system: the date, place,
// online link and RSVPs stay the event's. For now only events outside a Room can be table reads, so every reader can see
// the event itself.
//
//   GET    /m/table-reads                          upcoming table reads
//   GET    /m/table-reads/:id                      one table read (:id is the event's id)
//   PUT    /m/table-reads/:id                      the host makes or changes it: { script_title, about, sides, sides_link, roles }
//   DELETE /m/table-reads/:id                      the host (or the team) turns it back into a plain event
//   POST   /m/table-reads/:id/roles/:role/signup   a member asks to read a role, or withdraws: { note } / { withdraw: true }
//   POST   /m/table-reads/:id/roles/:role/confirm  the host confirms or declines a reader: { member, decision }
//
// Sides (the pages to read) go only to the host and confirmed readers. Hidden, removed, deleted, AI and hibernated members
// never appear; members who blocked each other don't see each other's table reads. A team member acting on someone
// else's table read is one Audit log line.
import { auditStatement, json, member, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'table_reads';
const BASE = '/m/table-reads';
const MAX_ROLES = 40;
const DECISIONS = ['confirm', 'decline', 'reset'];

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const NOT_HERE = () => refused('This table read isn’t available.', 404);
const isTeam = (a) => Boolean(a?.signedIn && !a.viewAs && (a.role === 'moderator' || a.role === 'super_admin'));
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{4,64}$/.test(s);
const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanLong = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, max) : '');
const switchOn = async (env, id) => (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled === 1;

/** SQL (" and ...") keeping the profile aliased `a` out of sight of this viewer; `viewer` is the bind number of their id. */
export async function hiddenFilter(env, actor, a, viewer) {
  if (isTeam(actor)) return ` and ${a}.deleted_at is null and ?${viewer} is not null`; // the viewer's bind is still used
  const parts = [` and ${a}.deleted_at is null and ${a}.trashed_at is null and coalesce(${a}.is_ai, 0) = 0`];
  if (!(await switchOn(env, 'demo_content'))) parts.push(` and coalesce(${a}.is_demo, 0) = 0`);
  if (await switchOn(env, 'account_hibernation')) {
    parts.push(` and not exists (select 1 from member_activity hib where hib.profile_id = ${a}.id and hib.hibernated_at is not null)`);
  }
  parts.push(` and not exists (select 1 from member_status ms where ms.profile_id = ${a}.id and ms.state = 'hibernated')`);
  parts.push(` and not exists (select 1 from member_blocks bl where (bl.blocker_id = ?${viewer} and bl.blocked_id = ${a}.id) or (bl.blocker_id = ${a}.id and bl.blocked_id = ?${viewer}))`);
  return parts.join('');
}

/** An event that can be a table read for this viewer: not trashed, approved, not cancelled, outside a Room. */
async function eventFor(env, actor, id) {
  if (!isId(id)) return null;
  const demo = await switchOn(env, 'demo_content');
  return env.DB.prepare(`select e.id, e.title, e.starts_at, e.ends_at, e.location, e.online, e.status, e.created_by from events e
    where e.id = ?1 and e.trashed_at is null and e.approval = 'approved' and e.space_id is null and (coalesce(e.is_demo, 0) = 0 or ?2 = 1)`).bind(id, demo ? 1 : 0).first();
}

/** The table read and its host, when this viewer may see it (the host is in sight, no block between them). */
async function readFor(env, actor, id) {
  const e = await eventFor(env, actor, id);
  if (!e) return null;
  const tr = await env.DB.prepare('select * from table_reads where event_id = ?1').bind(e.id).first();
  if (!tr) return { event: e, read: null, host: null };
  const filter = await hiddenFilter(env, actor, 'p', 2);
  const host = tr.host_id ? await env.DB.prepare(`select p.id, p.handle, p.display_name from profiles p where p.id = ?1${filter}`).bind(tr.host_id, actor.id).first() : null;
  if (!host && !isTeam(actor)) return null;
  return { event: e, read: tr, host };
}

const isHost = (actor, tr) => Boolean(tr && actor.signedIn && !actor.viewAs && tr.host_id === actor.id);

/** GET /: upcoming table reads (from yesterday on), soonest first, with how many seats are still open. */
async function list({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const demo = await switchOn(env, 'demo_content');
  const filter = await hiddenFilter(env, actor, 'p', 1);
  const since = new Date(Date.now() - 86400e3).toISOString();
  const { results } = await env.DB.prepare(`select e.id, e.title, e.starts_at, e.online, e.location, t.script_title, p.display_name as host_name, p.handle as host_handle,
      (select count(*) from table_read_roles r where r.event_id = e.id) as roles,
      (select coalesce(sum(r.seats), 0) from table_read_roles r where r.event_id = e.id) as seats,
      (select count(*) from table_read_signups s join table_read_roles r on r.id = s.role_id where r.event_id = e.id and s.status = 'confirmed') as filled
    from table_reads t join events e on e.id = t.event_id join profiles p on p.id = t.host_id
    where e.trashed_at is null and e.approval = 'approved' and e.status <> 'cancelled' and e.space_id is null and e.starts_at >= ?2
      and (coalesce(e.is_demo, 0) = 0 or ?3 = 1)${filter}
    order by e.starts_at limit 100`).bind(actor.id, since, demo ? 1 : 0).all();
  // The viewer's own upcoming events outside a Room that aren't table reads yet: the ones they can turn into one.
  const mine = actor.viewAs ? [] : (await env.DB.prepare(`select e.id, e.title, e.starts_at from events e
    where e.created_by = ?1 and e.trashed_at is null and e.approval = 'approved' and e.status <> 'cancelled' and e.space_id is null and e.starts_at >= ?2
      and not exists (select 1 from table_reads t where t.event_id = e.id)
    order by e.starts_at limit 20`).bind(actor.id, nowIso()).all()).results;
  return json({ reads: results.map((r) => ({ ...r, online: r.online === 1, open: Math.max(0, r.seats - r.filled) })), my_events: mine });
}

/** GET /:id: the table read. Sides only for the host and confirmed readers; the asks only for the host and the team. */
async function one({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const found = await readFor(env, actor, params.id);
  if (!found) return NOT_HERE();
  const { event: e, read: tr, host } = found;
  const mayMake = !tr && e.created_by === actor.id && !actor.viewAs;
  if (!tr) return mayMake ? json({ event: eventOut(e), read: null, can_edit: true }) : NOT_HERE();
  const filter = await hiddenFilter(env, actor, 'p', 2);
  const roles = (await env.DB.prepare('select id, position, name, about, seats from table_read_roles where event_id = ?1 order by position, id').bind(e.id).all()).results;
  const signups = (await env.DB.prepare(`select s.role_id, s.status, s.note, s.created_at, p.id, p.handle, p.display_name
    from table_read_signups s join table_read_roles r on r.id = s.role_id join profiles p on p.id = s.profile_id
    where r.event_id = ?1${filter} order by s.created_at`).bind(e.id, actor.id).all()).results;
  const host_ = isHost(actor, tr);
  const seesAsks = host_ || isTeam(actor);
  const confirmedMe = signups.some((s) => s.id === actor.id && s.status === 'confirmed');
  const person = (s) => ({ id: s.id, handle: s.handle, display_name: s.display_name });
  return json({
    event: eventOut(e),
    read: {
      script_title: tr.script_title, about: tr.about,
      host: host ? { id: host.id, handle: host.handle, display_name: host.display_name } : null,
      sides: host_ || confirmedMe ? tr.sides : null,
      sides_link: host_ || confirmedMe ? tr.sides_link : null,
      sides_shared: Boolean(tr.sides || tr.sides_link),
    },
    roles: roles.map((r) => {
      const mine = signups.find((s) => s.role_id === r.id && s.id === actor.id);
      return {
        id: r.id, name: r.name, about: r.about, seats: r.seats,
        readers: signups.filter((s) => s.role_id === r.id && s.status === 'confirmed').map(person),
        mine: mine ? mine.status : null,
        asks: seesAsks ? signups.filter((s) => s.role_id === r.id && s.status === 'asked').map((s) => ({ ...person(s), note: s.note })) : undefined,
      };
    }),
    can_edit: host_,
    reading: confirmedMe,
  });
}
const eventOut = (e) => ({ id: e.id, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, location: e.location, online: e.online === 1, status: e.status });

/** Checks the roles the host sent: [{ id?, name, about, seats }]. */
function cleanRoles(input) {
  if (!Array.isArray(input) || input.length === 0) return { problems: ['List at least one character to read.'] };
  if (input.length > MAX_ROLES) return { problems: [`Up to ${MAX_ROLES} characters.`] };
  const problems = new Set();
  const roles = input.map((r, i) => {
    const name = clean(r?.name, 60);
    const seats = r?.seats === undefined || r?.seats === null ? 1 : r.seats;
    if (!name) problems.add('Give every character a name.');
    if (!Number.isInteger(seats) || seats < 1 || seats > 10) problems.add('A character can have 1 to 10 readers.');
    return { id: isId(r?.id) ? r.id : null, name, about: clean(r?.about, 300), seats, position: (i + 1) * 10 };
  });
  const names = roles.map((r) => r.name.toLowerCase());
  if (new Set(names).size !== names.length) problems.add('Each character needs its own name.');
  return problems.size ? { problems: [...problems] } : { roles };
}

/** PUT /:id: the event's creator makes it a table read, or changes it. Roles kept by id keep their sign-ups. */
async function save({ env, actor, request, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('You’re viewing the site as someone else. Stop viewing as to host.', 403);
  const found = await readFor(env, actor, params.id);
  if (!found) return NOT_HERE();
  const { event: e, read: tr } = found;
  if (e.created_by !== actor.id || (tr && tr.host_id !== actor.id)) return refused('Only the event’s host can set up its table read.', 403);
  if (e.status === 'cancelled') return refused('This event is cancelled.');
  const b = await readJson(request);
  const problems = [];
  const script = clean(b?.script_title, 120);
  if (!script) problems.push('Name the script.');
  const link = b?.sides_link === undefined || b?.sides_link === null || b?.sides_link === '' ? null : String(b.sides_link).trim();
  if (link !== null && (!/^https:\/\/[^\s<>"']+$/.test(link) || link.length > 300)) problems.push('Links to sides start with https://.');
  const roles = cleanRoles(b?.roles);
  if (roles.problems) problems.push(...roles.problems);
  if (problems.length) return json({ error: 'refused', errors: [...new Set(problems)] }, 400);
  const now = nowIso();
  const old = (await env.DB.prepare('select id from table_read_roles where event_id = ?1').bind(e.id).all()).results.map((r) => r.id);
  const keep = new Set(roles.roles.filter((r) => r.id && old.includes(r.id)).map((r) => r.id));
  const confirmedCount = async (roleId) => (await env.DB.prepare("select count(*) as n from table_read_signups where role_id = ?1 and status = 'confirmed'").bind(roleId).first()).n;
  for (const r of roles.roles) {
    if (r.id && keep.has(r.id) && (await confirmedCount(r.id)) > r.seats) return refused(`${r.name} already has more confirmed readers than that. Decline one first.`);
  }
  const out = [
    env.DB.prepare(`insert into table_reads (event_id, host_id, script_title, about, sides, sides_link, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
      on conflict (event_id) do update set script_title = ?3, about = ?4, sides = ?5, sides_link = ?6, updated_at = ?7`)
      .bind(e.id, actor.id, script, cleanLong(b?.about, 1000), cleanLong(b?.sides, 20000), link, now),
    ...old.filter((id) => !keep.has(id)).map((id) => env.DB.prepare('delete from table_read_roles where id = ?1').bind(id)),
    ...roles.roles.map((r) => (r.id && keep.has(r.id)
      ? env.DB.prepare('update table_read_roles set name = ?2, about = ?3, seats = ?4, position = ?5 where id = ?1').bind(r.id, r.name, r.about, r.seats, r.position)
      : env.DB.prepare('insert into table_read_roles (id, event_id, position, name, about, seats) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(crypto.randomUUID(), e.id, r.position, r.name, r.about, r.seats))),
  ];
  await env.DB.batch(out);
  return one({ env, actor, params });
}

/** DELETE /:id: back to a plain event. The host, or the team (one Audit log line); its roles and sign-ups go with it. */
async function remove({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const found = await readFor(env, actor, params.id);
  if (!found?.read) return NOT_HERE();
  const host_ = isHost(actor, found.read);
  if (!host_ && !isTeam(actor)) return refused('Only the host can do that.', 403);
  const out = [env.DB.prepare('delete from table_reads where event_id = ?1').bind(found.event.id)];
  if (!host_) {
    out.push(auditStatement(env, actor.id, 'events', 'Table read removed from an event', {
      kind: 'event', target: found.event.id, action: 'table_read_remove', before: { script_title: found.read.script_title, host_id: found.read.host_id },
    }));
  }
  await env.DB.batch(out);
  return json({ ok: true });
}

const roleOf = (env, eventId, roleId) => (isId(roleId)
  ? env.DB.prepare('select id, name, seats from table_read_roles where id = ?1 and event_id = ?2').bind(roleId, eventId).first() : null);

/** POST /:id/roles/:role/signup: ask to read a role, or withdraw. A declined ask stays declined. */
async function signup({ env, actor, request, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('You’re viewing the site as someone else. Stop viewing as to sign up.', 403);
  const found = await readFor(env, actor, params.id);
  if (!found?.read || !found.host) return NOT_HERE();
  if (found.read.host_id === actor.id) return refused('You’re the host. Confirm readers instead.');
  if (found.event.status === 'cancelled') return refused('This event is cancelled.');
  if (found.event.starts_at < nowIso()) return refused('This table read has started, so sign-ups are closed.');
  const role = await roleOf(env, found.event.id, params.role);
  if (!role) return refused('That character isn’t in this table read.', 404);
  const b = await readJson(request);
  const was = await env.DB.prepare('select status from table_read_signups where role_id = ?1 and profile_id = ?2').bind(role.id, actor.id).first();
  if (b?.withdraw) {
    if (was && was.status !== 'declined') await env.DB.prepare('delete from table_read_signups where role_id = ?1 and profile_id = ?2').bind(role.id, actor.id).run();
    return one({ env, actor, params });
  }
  if (was?.status === 'declined') return refused('The host has already answered for this character.');
  if (was) return one({ env, actor, params });
  const mine = await env.DB.prepare(`select count(*) as n from table_read_signups s join table_read_roles r on r.id = s.role_id
    where r.event_id = ?1 and s.profile_id = ?2 and s.status <> 'declined'`).bind(found.event.id, actor.id).first();
  if (mine.n >= 3) return refused('You can ask for up to 3 characters in one table read.');
  await env.DB.prepare('insert into table_read_signups (role_id, profile_id, status, note, created_at) values (?1, ?2, \'asked\', ?3, ?4)')
    .bind(role.id, actor.id, clean(b?.note, 300), nowIso()).run();
  return one({ env, actor, params });
}

/** POST /:id/roles/:role/confirm { member, decision }: the host (or the team, audited) confirms, declines or resets an ask. */
async function decide({ env, actor, request, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const found = await readFor(env, actor, params.id);
  if (!found?.read) return NOT_HERE();
  const host_ = isHost(actor, found.read);
  if (!host_ && !isTeam(actor)) return refused('Only the host can confirm readers.', 403);
  const role = await roleOf(env, found.event.id, params.role);
  if (!role) return refused('That character isn’t in this table read.', 404);
  const b = await readJson(request);
  if (!DECISIONS.includes(b?.decision)) return refused('Confirm, decline or reset.');
  const ask = isId(b?.member) ? await env.DB.prepare('select status from table_read_signups where role_id = ?1 and profile_id = ?2').bind(role.id, b.member).first() : null;
  if (!ask) return refused('That member hasn’t asked for this character.', 404);
  const status = b.decision === 'confirm' ? 'confirmed' : b.decision === 'decline' ? 'declined' : 'asked';
  if (status === 'confirmed' && ask.status !== 'confirmed') {
    const n = (await env.DB.prepare("select count(*) as n from table_read_signups where role_id = ?1 and status = 'confirmed'").bind(role.id).first()).n;
    if (n >= role.seats) return refused(role.seats === 1 ? `${role.name} already has a reader. Allow more readers for this character first.` : `${role.name} already has ${role.seats} readers.`);
  }
  const out = [env.DB.prepare('update table_read_signups set status = ?3, decided_at = ?4 where role_id = ?1 and profile_id = ?2').bind(role.id, b.member, status, nowIso())];
  if (!host_) {
    out.push(auditStatement(env, actor.id, 'events', `Table read reader ${b.decision === 'reset' ? 'reset' : status}`, {
      kind: 'event', target: found.event.id, action: 'table_read_decide', detail: { role: role.id, member: b.member }, before: { status: ask.status }, after: { status },
    }));
  }
  await env.DB.batch(out);
  return one({ env, actor, params });
}

export const routes = [
  { method: 'GET', path: BASE, module: ID, allow: member, handler: list },
  { method: 'GET', path: `${BASE}/:id`, module: ID, allow: member, handler: one },
  { method: 'PUT', path: `${BASE}/:id`, module: ID, allow: member, handler: save },
  { method: 'DELETE', path: `${BASE}/:id`, module: ID, allow: member, handler: remove },
  { method: 'POST', path: `${BASE}/:id/roles/:role/signup`, module: ID, allow: member, handler: signup },
  { method: 'POST', path: `${BASE}/:id/roles/:role/confirm`, module: ID, allow: member, handler: decide },
];
