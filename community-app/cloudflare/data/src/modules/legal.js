// Legal policies on the data service: the record of who accepted which Terms, Privacy Policy and Deletion policy
// version, when and where. Each route stands in for the Supabase function or row rule named next to it
// (20261120090000_legal_policies.sql, file 73, and 20261120100000_policy_acceptances_keep_on_delete.sql, file 74),
// with the same refusal words. The record is append-only: there is no route that changes or removes an acceptance, and
// 0008_policy_acceptances.sql's triggers refuse it in the database too. Nothing here writes an audit line or a
// notification (Supabase's function and table have none).
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { Problems, btrim, chars } from '../rules/profile.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };

const POLICIES = ['terms', 'privacy', 'deletion'];
const SOURCES = ['join', 'join_google', 'join_facebook', 'lab_application'];
const DAY = 86400e3;
const ROW = 'id, profile_id, policy, policy_version, accepted_at, source, recorded_at';

/** The record_policy_acceptance switch check: coalesce(enabled, false), so a missing row means off (not moduleOn's on). */
const policiesOn = async (env) => ((await env.DB.prepare("select enabled from community_modules where id = 'legal_policies'").first())?.enabled ?? 0) === 1;

/** A text argument as PostgREST hands it to a text parameter: missing or null stays null, anything else is its text. */
const asText = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));

/**
 * The accepted_at argument, cast to timestamptz: anything that isn't a time is refused in Postgres's words. Then
 * record_policy_acceptance's rule: a time from the last 30 days (up to 5 minutes ahead, for a slow clock) is kept, no
 * later than now; anything else, or none, becomes now.
 */
function whenAccepted(raw, now) {
  if (raw === undefined || raw === null) return new Date(now).toISOString();
  const t = typeof raw === 'string' && raw.trim() ? Date.parse(raw) : NaN;
  if (Number.isNaN(t)) refuse(`invalid input syntax for type timestamp with time zone: "${asText(raw)}"`);
  return new Date(t >= now - 30 * DAY && t <= now + 5 * 60e3 ? Math.min(t, now) : now).toISOString();
}

/**
 * public.record_policy_acceptance(policy, policy_version, accepted_at, source default 'join'): one acceptance for the
 * signed-in member, while the policies are published. The insert's own rules come next, in the order Postgres checks
 * them (not-null columns, then the check constraints by name), with Postgres's words, since Supabase answered with those.
 */
async function recordAcceptance({ env, request, actor }) {
  return run(async () => {
    if (!actor.signedIn) return fail('Sign in first.', 401);
    const raw = await readJson(request);
    const b = raw && typeof raw === 'object' ? raw : {};
    const now = Date.now();
    // The arguments are cast before the function body runs, so a bad time is refused before the switch is read.
    const acceptedAt = whenAccepted(b.accepted_at, now);
    if (!(await policiesOn(env))) refuse('The policies aren\'t published yet.');
    const policy = asText(b.policy);
    const rawVersion = asText(b.policy_version);
    const version = rawVersion === null ? null : btrim(rawVersion);
    const source = b.source === undefined ? 'join' : asText(b.source);
    const notNull = (col) => refuse(`null value in column "${col}" of relation "policy_acceptances" violates not-null constraint`);
    const check = (name) => refuse(`new row for relation "policy_acceptances" violates check constraint "policy_acceptances_${name}_check"`);
    if (policy === null) notNull('policy');
    if (version === null) notNull('policy_version');
    if (source === null) notNull('source');
    if (!POLICIES.includes(policy)) check('policy');
    if (chars(version) < 1 || chars(version) > 40) check('policy_version');
    if (!SOURCES.includes(source)) check('source');
    await env.DB.batch([
      env.DB.prepare(`insert into policy_acceptances (profile_id, policy, policy_version, accepted_at, source, recorded_at)
        values (?1, ?2, ?3, ?4, ?5, ?6)`).bind(actor.id, policy, version, acceptedAt, source, nowIso()),
    ]);
    return json(null); // a void function: supabase-js gave data null
  });
}

/**
 * The policy_acceptances row rule "members see their own acceptances; the Super Admin sees all" (select), newest first.
 * Visitors get nothing (file 74 revoked their access). The Super Admin may narrow it to one member with ?member=<id>.
 */
async function listAcceptances({ env, url, actor }) {
  const superAdmin = actor.role === 'super_admin';
  const who = superAdmin ? url.searchParams.get('member') : actor.id;
  const rows = who
    ? (await env.DB.prepare(`select ${ROW} from policy_acceptances where profile_id = ?1 order by accepted_at desc, id desc limit 1000`).bind(who).all()).results
    : (await env.DB.prepare(`select ${ROW} from policy_acceptances order by accepted_at desc, id desc limit 1000`).all()).results;
  return json(rows);
}

export const legalRoutes = [
  { method: 'POST', path: '/legal/acceptances', module: 'legal_policies', allow: anyone, handler: recordAcceptance },
  { method: 'GET', path: '/legal/acceptances', module: 'legal_policies', allow: member, handler: listAcceptances },
];
