// Account hibernation (owner, Dec 2026: "Inactive accounts will be hibernated, made invisible to the community";
// migrations/0058_account_hibernation.sql). Switch account_hibernation, off to start; a missing row reads as off.
//
// A member with no activity for INACTIVE_DAYS is hibernated: hidden from the directory, people search, profile pages and
// Top Builders for everyone but staff and themselves. Nothing is deleted. Before it happens they are told, by a
// notification and an email, WARN_DAYS_BEFORE days ahead; nobody is hibernated without that warning first. Coming back
// while the switch is on (any signed-in request, so signing in again) wakes the account at once (touchActivity, from
// actor.js). While it is off nothing is recorded and nobody is woken: a member hibernated before it was turned off stays
// so until their first signed-in request after it is turned on again (hidden only while it is on, so nobody sees it).
//
// Activity is the last day the member used the app signed in (member_activity.last_active_at, written at most once a
// day per session from actor.js, only while the switch is on). A member with no row yet counts from their newest
// session or their join date, whichever is later. Inactivity is counted from no earlier than the switch's latest
// turn-on time, and only a warning given since then counts (switch-on grace: turning it on never warns active members).
//
// Staff (moderators and the Super Admin), AI and demo accounts are never hibernated. The Super Admin sees counts, and
// can exempt a member (never hibernated while exempt) or wake one; both are in the audit log.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { btrim } from '../rules/profile.js';

/** Days without activity before an account is hibernated (owner to confirm; placeholder). */
export const INACTIVE_DAYS = 60;
/** How many days before hibernation the member is warned. */
export const WARN_DAYS_BEFORE = 7;
/** At most this many accounts are warned, and this many hibernated, per daily run. */
const PER_RUN = 500;
const DAY_MS = 86400000;
const STAFF = "('moderator', 'super_admin')";

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const isStaff = (actor) => actor?.role === 'moderator' || actor?.role === 'super_admin';

/** The switch: on only when its row says so (a missing row reads as off). */
export const hibernationOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'account_hibernation'").first())?.enabled === 1;

/** SQL that is true when the profile aliased `a` is not hibernated. */
export const awakeSql = (a) => `not exists (select 1 from member_activity hib where hib.profile_id = ${a}.id and hib.hibernated_at is not null)`;

/**
 * For a list or page other members see: the SQL to add (" and ...") when this viewer must not see hibernated members,
 * or '' when they may (the switch is off, or the viewer is staff).
 */
export async function hideHibernatedSql(env, actor, a) {
  if (isStaff(actor) || !(await hibernationOn(env))) return '';
  return ` and ${awakeSql(a)}`;
}

/** Whether this profile is hidden from this viewer (not themselves, not staff, switch on, hibernated). */
export async function hiddenFrom(env, actor, profileId) {
  if (!profileId || actor?.id === profileId || isStaff(actor) || !(await hibernationOn(env))) return false;
  return Boolean(await env.DB.prepare('select 1 from member_activity where profile_id = ?1 and hibernated_at is not null').bind(profileId).first());
}

/**
 * Records that a member was active today, and wakes them if they were hibernated. Called from actor.js at most once a
 * day per session, and only while the switch is on. Never throws: activity is a side note to signing in, never a reason
 * for a request to fail.
 */
export async function touchActivity(env, profileId, at = nowIso()) {
  try {
    const was = await env.DB.prepare('select hibernated_at from member_activity where profile_id = ?1').bind(profileId).first();
    const statements = [env.DB.prepare(`insert into member_activity (profile_id, last_active_at, updated_at) values (?1, ?2, ?2)
      on conflict (profile_id) do update set last_active_at = excluded.last_active_at, warned_at = null, hibernated_at = null, updated_at = excluded.updated_at`).bind(profileId, at)];
    if (was?.hibernated_at) {
      statements.push(auditStatement(env, profileId, 'members', 'Account woke on sign-in', { kind: 'hibernation', target: profileId, action: 'hibernation_woke',
        before: { hibernated_at: was.hibernated_at }, after: { hibernated_at: null } }));
    }
    await env.DB.batch(statements);
  } catch (e) {
    console.error('member activity:', e?.message ?? e);
  }
}

/** When each member last counts as active: their activity row, else their newest session or join date. */
const LAST_ACTIVE = `coalesce(a.last_active_at, max(coalesce((select max(s.created_at) from sessions s where s.profile_id = p.id), p.created_at), p.created_at))`;
/** Members who can be hibernated: real, not deleted or trashed, not staff, not exempt. */
const CANDIDATES = `from profiles p left join member_activity a on a.profile_id = p.id
  where p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and p.is_demo = 0 and p.platform_role not in ${STAFF}
    and coalesce(a.exempt, 0) = 0`;

/**
 * The daily job (cron '0 9 * * *', job account-hibernation). Warns members who will be hibernated in WARN_DAYS_BEFORE
 * days (a notification and an email, once), then hibernates members who were warned at least WARN_DAYS_BEFORE days ago
 * and are still inactive for INACTIVE_DAYS. Nothing while the switch is off. Answers counts only.
 */
export async function runHibernation(env, at = new Date()) {
  if (!(await hibernationOn(env))) return { status: 200, body: { on: false, warned: 0, hibernated: 0 } };
  const now = at.toISOString();
  // Grace from switch-on: inactivity counts only from the later of the member's last activity and the time the switch
  // was last turned on (its row's updated_at, written by Admin › Modules). While the switch was off nothing recorded
  // activity, so without this the first run would warn (and email) members who are active. A row turned on without a
  // time (by hand in the database) gets one now and this run warns nobody.
  const sw = await env.DB.prepare("select updated_at from community_modules where id = 'account_hibernation'").first();
  if (!sw?.updated_at) {
    await env.DB.prepare("update community_modules set updated_at = ?1 where id = 'account_hibernation' and updated_at is null").bind(now).run();
    return { status: 200, body: { on: true, warned: 0, hibernated: 0, grace: true } };
  }
  // A warning from before the latest turn-on doesn't count: it is given afresh, and only a fresh one leads to hibernation.
  const since = sw.updated_at;
  const warnBefore = new Date(at.getTime() - (INACTIVE_DAYS - WARN_DAYS_BEFORE) * DAY_MS).toISOString();
  const sleepBefore = new Date(at.getTime() - INACTIVE_DAYS * DAY_MS).toISOString();
  const warnedBy = new Date(at.getTime() - WARN_DAYS_BEFORE * DAY_MS).toISOString();
  const { results: toWarn } = await env.DB.prepare(`select p.id, ${LAST_ACTIVE} as last ${CANDIDATES}
      and (a.warned_at is null or a.warned_at < ?2) and a.hibernated_at is null and max(${LAST_ACTIVE}, ?2) < ?1 limit ${PER_RUN}`).bind(warnBefore, since).all();
  const on = new Date(at.getTime() + WARN_DAYS_BEFORE * DAY_MS).toISOString();
  for (const m of toWarn) {
    await env.DB.batch([
      env.DB.prepare(`insert into member_activity (profile_id, last_active_at, warned_at, updated_at) values (?1, ?2, ?3, ?3)
        on conflict (profile_id) do update set warned_at = excluded.warned_at, updated_at = excluded.updated_at`).bind(m.id, m.last, now),
      ...notifyStatements(env, m.id, 'hibernation_warning', null, { detail: String(WARN_DAYS_BEFORE), link: '/' }),
      queueEmail(env, m.id, { days: WARN_DAYS_BEFORE, on }),
    ]);
  }
  const { results: toSleep } = await env.DB.prepare(`select p.id ${CANDIDATES}
      and a.warned_at is not null and a.warned_at >= ?3 and a.warned_at <= ?1 and a.hibernated_at is null and max(${LAST_ACTIVE}, ?3) < ?2 limit ${PER_RUN}`).bind(warnedBy, sleepBefore, since).all();
  if (toSleep.length) {
    await env.DB.batch(toSleep.map((m) => env.DB.prepare('update member_activity set hibernated_at = ?2, updated_at = ?2 where profile_id = ?1 and hibernated_at is null').bind(m.id, now)));
  }
  return { status: 200, body: { on: true, warned: toWarn.length, hibernated: toSleep.length } };
}

/** The warning email (senders.js renders hibernation_warning in the member's language). */
const queueEmail = (env, recipient, data) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select 'hibernation_warning', p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?2), ?3
  from profiles p where p.id = ?1 and p.deleted_at is null and p.is_ai = 0`).bind(recipient, JSON.stringify(data), nowIso());

// Super Admin --------------------------------------------------------------------------------------------------------

/** GET /admin/hibernation (Super Admin): the rules, counts, and the hibernated, warned and exempt members (names only). */
async function board({ env }) {
  const one = async (sql) => (await env.DB.prepare(sql).first()).n;
  const list = async (where) => (await env.DB.prepare(`select a.profile_id, p.display_name, p.handle, a.last_active_at, a.warned_at, a.hibernated_at
      from member_activity a join profiles p on p.id = a.profile_id where p.deleted_at is null and ${where} order by p.display_name collate nocase limit 200`).all()).results
    .map((r) => ({ profile_id: r.profile_id, name: r.display_name, handle: r.handle, last_active_at: r.last_active_at, warned_at: r.warned_at, hibernated_at: r.hibernated_at }));
  return json({
    on: await hibernationOn(env), inactive_days: INACTIVE_DAYS, warn_days: WARN_DAYS_BEFORE,
    counts: {
      hibernated: await one('select count(*) as n from member_activity where hibernated_at is not null'),
      warned: await one('select count(*) as n from member_activity where warned_at is not null and hibernated_at is null'),
      exempt: await one('select count(*) as n from member_activity where exempt = 1'),
    },
    hibernated: await list('a.hibernated_at is not null'),
    warned: await list('a.warned_at is not null and a.hibernated_at is null'),
    exempt: await list('a.exempt = 1'),
  });
}

async function memberRow(env, id) {
  return isId(id) ? env.DB.prepare('select id, platform_role, is_ai, is_demo, deleted_at from profiles where id = ?1').bind(id).first() : null;
}

/** POST /admin/hibernation/:id/wake (Super Admin): wakes a hibernated member now. Audited. */
async function wake({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const p = await memberRow(env, params.id);
  if (!p || p.deleted_at) return refused('Choose a member.', 404);
  const a = await env.DB.prepare('select hibernated_at, warned_at from member_activity where profile_id = ?1').bind(p.id).first();
  if (!a?.hibernated_at && !a?.warned_at) return refused('That member isn’t hibernated.');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update member_activity set hibernated_at = null, warned_at = null, last_active_at = ?2, updated_at = ?2 where profile_id = ?1').bind(p.id, at),
    auditStatement(env, actor.id, 'members', 'Account woken by the Super Admin', { kind: 'hibernation', target: p.id, action: 'hibernation_wake',
      before: { hibernated_at: a.hibernated_at, warned_at: a.warned_at }, after: { hibernated_at: null, warned_at: null } }),
  ]);
  return json({ id: p.id, hibernated: false });
}

/** POST /admin/hibernation/:id/exempt { exempt, reason } (Super Admin): never hibernate this member (and wake them), or stop exempting. A reason is required. Audited. */
async function exempt({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  if (typeof b.exempt !== 'boolean') return refused('Say whether to exempt this member.');
  const reason = btrim(typeof b.reason === 'string' ? b.reason : '').slice(0, 300);
  if (!reason) return refused('Say why.');
  const p = await memberRow(env, params.id);
  if (!p || p.deleted_at || p.is_ai === 1 || p.is_demo === 1) return refused('Choose a member.', 404);
  const before = await env.DB.prepare('select exempt, hibernated_at, warned_at from member_activity where profile_id = ?1').bind(p.id).first();
  const at = nowIso();
  await env.DB.batch([
    b.exempt
      ? env.DB.prepare(`insert into member_activity (profile_id, last_active_at, exempt, exempt_by, exempt_reason, updated_at) values (?1, ?2, 1, ?3, ?4, ?2)
          on conflict (profile_id) do update set exempt = 1, exempt_by = excluded.exempt_by, exempt_reason = excluded.exempt_reason, warned_at = null, hibernated_at = null, updated_at = excluded.updated_at`)
        .bind(p.id, at, actor.id, reason)
      : env.DB.prepare('update member_activity set exempt = 0, exempt_by = null, exempt_reason = null, updated_at = ?2 where profile_id = ?1').bind(p.id, at),
    auditStatement(env, actor.id, 'members', b.exempt ? 'Exempted from hibernation' : 'No longer exempt from hibernation', { kind: 'hibernation', target: p.id,
      action: b.exempt ? 'hibernation_exempt' : 'hibernation_unexempt', before: { exempt: before?.exempt === 1, hibernated: Boolean(before?.hibernated_at) },
      after: { exempt: b.exempt, hibernated: b.exempt ? false : Boolean(before?.hibernated_at), reason } }),
  ]);
  return json({ id: p.id, exempt: b.exempt });
}

export const hibernationRoutes = [
  { method: 'GET', path: '/admin/hibernation', module: 'account_hibernation', allow: superAdmin, handler: board },
  { method: 'POST', path: '/admin/hibernation/:id/wake', module: 'account_hibernation', allow: superAdmin, handler: wake },
  { method: 'POST', path: '/admin/hibernation/:id/exempt', module: 'account_hibernation', allow: superAdmin, handler: exempt },
];
