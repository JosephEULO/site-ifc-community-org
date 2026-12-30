// Casting alerts (casting_alerts; CAST-001; docs/collective-plus/modules/09-casting-alerts). Mounted by `pnpm gen:modules`.
// Every route names this module and its access rule; the switch (and its parent, Casting calls) is checked before the
// handler runs (moduleGate.js: a missing row reads OFF) and again by requireLevel. Uses the data service only through its door.
//   GET    /m/casting-alerts/alert      the member's alert (or the empty one) and the choices it can use
//   PUT    /m/casting-alerts/alert      save it: kinds of role and production, a place, remote, union, paid only, push, paused
//   DELETE /m/casting-alerts/alert      stop alerts (the alert is removed; what was sent stays in Notifications)
//   GET    /m/casting-alerts/recent     the member's last 30 alerts, with their calls (only calls they can still open)
//   POST   /m/casting-alerts/run        the Super Admin runs the job now, as the cron would (one Audit log line)
// The job itself (worker/jobs.js) runs every 10 minutes.
import { auditStatement, json, member, nowIso, readJson, requireLevel, superAdmin } from '../../../cloudflare/data/src/public.js';
import { cleanRule, ruleOut, PRODUCTION_TYPES, ROLE_KINDS, UNION_CHOICES, PLACE_MAX } from './match.js';
import { runAlerts, DAILY_CAP } from './jobs.js';

const ID = 'casting_alerts';
const refused = (errors, status = 400) => json({ error: 'refused', errors: Array.isArray(errors) ? errors : [errors] }, status);
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
const NEEDS_UPDATE = 'Casting alerts need their database update first (migration 0250).';
const CHOICES = { role_kinds: ROLE_KINDS, production_types: PRODUCTION_TYPES, union_status: UNION_CHOICES, place_max: PLACE_MAX, daily_cap: DAILY_CAP };
const EMPTY = { role_kinds: [], production_types: [], place: '', include_remote: true, union_status: 'any', paid_only: false, push: true, paused: false, created_at: null, updated_at: null };

async function alertOf(env, id) {
  try { return await env.DB.prepare('select * from casting_alert_rules where profile_id = ?1').bind(id).first(); }
  catch (e) { if (noTable(e)) return null; throw e; }
}

async function getAlert({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const row = await alertOf(env, actor.id);
  return json({ alert: row ? ruleOut(row) : null, empty: EMPTY, choices: CHOICES });
}

async function saveAlert({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const { rule, problems } = cleanRule(await readJson(request));
  if (problems) return refused(problems);
  const now = nowIso();
  try {
    await env.DB.prepare(`insert into casting_alert_rules (profile_id, role_kinds, production_types, place, include_remote, union_status, paid_only, push, paused, created_at, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
        on conflict (profile_id) do update set role_kinds = ?2, production_types = ?3, place = ?4, include_remote = ?5, union_status = ?6, paid_only = ?7,
          push = ?8, paused = ?9, updated_at = ?10`)
      .bind(actor.id, JSON.stringify(rule.role_kinds), JSON.stringify(rule.production_types), rule.place, rule.include_remote ? 1 : 0, rule.union_status,
        rule.paid_only ? 1 : 0, rule.push ? 1 : 0, rule.paused ? 1 : 0, now).run();
  } catch (e) { if (noTable(e)) return refused(NEEDS_UPDATE, 409); throw e; }
  return json({ alert: ruleOut(await alertOf(env, actor.id)) });
}

async function stopAlert({ env, actor }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  try { await env.DB.prepare('delete from casting_alert_rules where profile_id = ?1').bind(actor.id).run(); }
  catch (e) { if (noTable(e)) return refused(NEEDS_UPDATE, 409); throw e; }
  return json(true);
}

async function recent({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  let rows = [];
  try {
    rows = (await env.DB.prepare(`select s.call_id, s.notified_at, c.title, c.location, c.remote, c.paid, c.apply_by, c.status
        from casting_alerts_sent s join casting_calls c on c.id = s.call_id
        where s.profile_id = ?1 and c.is_demo = 0
          and not exists (select 1 from profiles px where px.id = c.created_by and (px.trashed_at is not null or px.deleted_at is not null))
          and not exists (select 1 from member_blocks b where (b.blocker_id = ?1 and b.blocked_id = c.created_by) or (b.blocker_id = c.created_by and b.blocked_id = ?1))
        order by s.notified_at desc limit 30`).bind(actor.id).all()).results;
  } catch (e) { if (!noTable(e)) throw e; }
  return json(rows.map((r) => ({
    call_id: r.call_id, title: r.title, location: r.location, remote: r.remote === 1, paid: r.paid === 1, closes_on: r.apply_by ?? null,
    open: r.status === 'open', alerted_at: r.notified_at,
  })));
}

async function runByHand({ env, actor }) {
  const result = await runAlerts(env, new Date());
  await env.DB.batch([auditStatement(env, actor.id, 'content', 'Ran the casting alerts by hand', { kind: 'casting_alerts', detail: `Sent ${result.sent ?? 0}` })]);
  return json(result);
}

export const routes = [
  { method: 'GET', path: '/m/casting-alerts/alert', module: ID, allow: member, handler: getAlert },
  { method: 'PUT', path: '/m/casting-alerts/alert', module: ID, allow: member, handler: saveAlert },
  { method: 'DELETE', path: '/m/casting-alerts/alert', module: ID, allow: member, handler: stopAlert },
  { method: 'GET', path: '/m/casting-alerts/recent', module: ID, allow: member, handler: recent },
  { method: 'POST', path: '/m/casting-alerts/run', module: ID, allow: superAdmin, handler: runByHand },
];
