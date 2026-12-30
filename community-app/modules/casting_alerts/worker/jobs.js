// Casting alerts' job (casting_alerts; CAST-001), every 10 minutes (senders.js kit-jobs-10m). Does nothing while the switch
// (or Casting calls) is off. For each casting call posted in the last WINDOW_DAYS that is open and can be seen by members,
// each member whose alert matches gets one notification (with its push unless they turned push off):
//   * only calls posted after the member saved their alert; a call alerts a member once, however often it is edited;
//   * only calls the member may open by the listing's own rules (canSeeCallAs: reported projects wait, and so on);
//   * never the poster, never across a block either way, never a deleted, trashed, hibernated, AI or demo account;
//   * only members whose level includes Casting alerts (the level in force, as on every route);
//   * at most DAILY_CAP alerts a member in 24 hours; the rest wait for the next run while their call is still fresh.
// No email: alert emails are a later step, after the owner approves their words. Counts only in the answer.
import { canSeeCallAs, kitModuleOn, kitRule, levelAccess, notifyStatement, notifyStatements, nowIso } from '../../../cloudflare/data/src/public.js';
import { matches } from './match.js';

const ID = 'casting_alerts';
export const WINDOW_DAYS = 3;
export const DAILY_CAP = 10;
export const RUN_MAX_CALLS = 50;
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
const titleOf = (s) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return [...t].length > 80 ? `${[...t].slice(0, 79).join('')}…` : t; };

/** Calls members can see: open, not past closing, not demo, poster still here, any project and its Space readable. */
const CALLS = `select c.id, c.title, c.created_by, c.created_at, c.roles, c.union_status, c.production_type, c.paid, c.location, c.remote
  from casting_calls c
  where c.created_at > ?1 and c.status = 'open' and (c.apply_by is null or c.apply_by >= ?2) and c.is_demo = 0
    and exists (select 1 from profiles px where px.id = c.created_by and px.deleted_at is null and px.trashed_at is null)
    and (c.project_id is null or exists (select 1 from projects p where p.id = c.project_id and p.trashed_at is null and p.hidden_at is null and p.is_demo = 0
      and (p.space_id is null or exists (select 1 from spaces s where s.id = p.space_id and s.trashed_at is null and s.visibility <> 'private'))))
  order by c.created_at limit ?3`;

/** Members with an alert who could get one about a call by this poster. */
const MEMBERS = `select r.*, m.platform_role from casting_alert_rules r join profiles m on m.id = r.profile_id
  where r.paused = 0 and r.created_at < ?2 and m.id <> ?1 and m.deleted_at is null and m.trashed_at is null and m.is_ai = 0 and coalesce(m.is_demo, 0) = 0
    and not exists (select 1 from member_activity ma where ma.profile_id = m.id and ma.hibernated_at is not null)
    and not exists (select 1 from member_blocks b where (b.blocker_id = m.id and b.blocked_id = ?1) or (b.blocker_id = ?1 and b.blocked_id = m.id))
    and not exists (select 1 from casting_alerts_sent s where s.profile_id = m.id and s.call_id = ?3)`;

export async function runAlerts(env, at = new Date()) {
  if (!(await kitModuleOn(env, ID))) return { off: true };
  const since = new Date(at.getTime() - WINDOW_DAYS * 86400e3).toISOString();
  const dayAgo = new Date(at.getTime() - 86400e3).toISOString();
  const today = at.toISOString().slice(0, 10);
  let calls;
  try { calls = (await env.DB.prepare(CALLS).bind(since, today, RUN_MAX_CALLS).all()).results; }
  catch (e) { if (noTable(e)) return { ready: false }; throw e; }
  const rule = await kitRule(env, ID);
  const levelOk = new Map();
  const sentToday = new Map();
  let sent = 0;
  let capped = 0;
  for (const call of calls) {
    let members;
    try { members = (await env.DB.prepare(MEMBERS).bind(call.created_by, call.created_at, call.id).all()).results; }
    catch (e) { if (noTable(e)) return { ready: false }; throw e; }
    for (const m of members) {
      if (!matches(m, call)) continue;
      if (!levelOk.has(m.profile_id)) {
        levelOk.set(m.profile_id, (await levelAccess(env, { signedIn: true, id: m.profile_id, role: m.platform_role }, rule)) === 'full');
      }
      if (!levelOk.get(m.profile_id)) continue;
      // The listing's own read rules for this member (a project waiting on a report, the Projects switch, private Spaces…).
      if (!(await canSeeCallAs(env, { signedIn: true, id: m.profile_id, role: m.platform_role }, call.id))) continue;
      if (!sentToday.has(m.profile_id)) {
        sentToday.set(m.profile_id, (await env.DB.prepare('select count(*) as n from casting_alerts_sent where profile_id = ?1 and notified_at > ?2').bind(m.profile_id, dayAgo).first()).n);
      }
      if (sentToday.get(m.profile_id) >= DAILY_CAP) { capped += 1; continue; }
      const now = nowIso();
      const notice = { link: `/casting/${call.id}`, detail: titleOf(call.title) };
      // The sent row first: only the run that writes it sends the notice, so two runs at once never alert twice.
      const claimed = await env.DB.prepare('insert or ignore into casting_alerts_sent (profile_id, call_id, notified_at) values (?1, ?2, ?3)').bind(m.profile_id, call.id, now).run();
      if (!claimed.meta?.changes) continue;
      await env.DB.batch(m.push === 1 ? notifyStatements(env, m.profile_id, 'casting_alert', call.created_by, notice) : [notifyStatement(env, m.profile_id, 'casting_alert', call.created_by, notice)]);
      sentToday.set(m.profile_id, sentToday.get(m.profile_id) + 1);
      sent += 1;
    }
  }
  return { calls: calls.length, sent, capped };
}

export const jobs = { every10Minutes: (env, at) => runAlerts(env, at) };
