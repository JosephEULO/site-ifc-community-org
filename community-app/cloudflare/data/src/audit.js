// The audit log, as private.write_audit and private.write_audit_about wrote it on Supabase.
// D1's audit_log keeps the Supabase columns (summary, target, before and after) next to the Worker's own
// (action, detail as JSON), so moved rows and new rows read the same in Admin.
/**
 * SA-001 (owner, Dec 22, 2026): every change the Super Admin (or the team) makes to someone else's content is logged.
 * The audit line when the actor isn't one of the owners (an id or a list of ids), else null: filter nulls out of the batch.
 */
export function othersContentAudit(env, actorId, owners, area, summary, opts = {}) {
  return [].concat(owners).includes(actorId) ? null : auditStatement(env, actorId, area, summary, opts);
}

export function auditStatement(env, actorId, area, summary, { detail = null, kind = null, target = null, before = null, after = null, action = 'edit' } = {}) {
  const at = new Date().toISOString();
  return env.DB.prepare(
    `insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id, before, after)
     values (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?9, ?10)`,
  ).bind(actorId, area, action, JSON.stringify(detail ?? {}), at, summary, kind, target,
    before === null ? null : JSON.stringify(before), after === null ? null : JSON.stringify(after));
}
