// The audit log, as private.write_audit and private.write_audit_about wrote it on Supabase.
// D1's audit_log keeps the Supabase columns (summary, target, before and after) next to the Worker's own
// (action, detail as JSON), so moved rows and new rows read the same in Admin.
export function auditStatement(env, actorId, area, summary, { detail = null, kind = null, target = null, before = null, after = null, action = 'edit' } = {}) {
  const at = new Date().toISOString();
  return env.DB.prepare(
    `insert into audit_log (actor_id, area, action, detail, created_at, at, summary, target_kind, target_id, before, after)
     values (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?9, ?10)`,
  ).bind(actorId, area, action, JSON.stringify(detail ?? {}), at, summary, kind, target,
    before === null ? null : JSON.stringify(before), after === null ? null : JSON.stringify(after));
}
