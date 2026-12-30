// The Collective Kindness Code, the community Code of Conduct (switch code_of_conduct; migrations/0053_code_of_conduct.sql). While it's on, every
// signed-in member (new and existing) who hasn't agreed to the current version is sent to read it and agree before using
// the community; the app does the sending (src/features/conduct). Each agreement is one row (member, version, when), kept
// for good: a new version means a new row, and the old ones stay. The text lives in src/legal/code-of-conduct.md, whose
// "Version:" line must equal CONDUCT_VERSION_V2 below, and src/legal/code-of-conduct-v1.md's must equal CONDUCT_VERSION_V1
// (test/code-of-conduct.test.mjs checks both). The switch starts off; a missing row also reads as off. Agreeing to
// Version 1 is a member's own action, not an admin one, so it writes no audit line.
//
// Version 2 (KC-002; migrations/0081_kindness_code_v2.sql): the switch kindness_code_v2, off to start and folded under
// code_of_conduct (a missing row reads as off, so nothing changes before the migration runs). While it's off the current
// version is 1, exactly as before. While it's on the current version is 2: a member whose agreements are all older is asked
// once more, at their next sign-in, and /conduct/status says which version they agreed to before (previous_version), so the
// card can say the Code was updated. Agreeing to Version 2 writes the row (version and time) and one audit line (area
// members, action conduct_v2_agreed; ids and versions only). Teens and other groups get nothing special.
//
// GET /admin/welcome-funnel gives the Super Admin counts only, never names: agreements per version, and how far members
// have come through the welcome steps (signed up, agreed to the current Code, has every required part of a profile
// (profileRequired.js), finished the tour).
import { member, superAdmin } from '../policies.js';
import { auditStatement } from '../audit.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { PROFILE_COMPLETE_SQL } from './profileRequired.js';

/** Version 1, the text in src/legal/code-of-conduct-v1.md: current while kindness_code_v2 is off. Never changes. */
export const CONDUCT_VERSION_V1 = '1';
/** Version 2, the text in src/legal/code-of-conduct.md: current while kindness_code_v2 is on. */
export const CONDUCT_VERSION_V2 = '2';
/** The audit action written when a member agrees to Version 2. */
export const V2_AGREED_ACTION = 'conduct_v2_agreed';

/** Whether Version 2 is switched on: its own row says so (a missing row reads as off) and code_of_conduct, its gate, is open. */
export async function conductV2On(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'kindness_code_v2'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'kindness_code_v2'));
}

/** The version members agree to now: 2 while kindness_code_v2 is on, else 1. */
export async function currentConductVersion(env) {
  return (await conductV2On(env)) ? CONDUCT_VERSION_V2 : CONDUCT_VERSION_V1;
}

/** The switch: on only when its row says so (it starts off; a missing row reads as off). */
export async function conductOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'code_of_conduct'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'code_of_conduct'));
}

/** When this member agreed to this version, or null. */
export async function agreedTo(env, profileId, version) {
  const row = await env.DB.prepare('select agreed_at from conduct_agreements where profile_id = ?1 and version = ?2').bind(profileId, version).first();
  return row?.agreed_at ?? null;
}

/** The newest version other than this one that the member agreed to, or null (never agreed to another). */
async function previousVersion(env, profileId, version) {
  const row = await env.DB.prepare('select version from conduct_agreements where profile_id = ?1 and version <> ?2 order by agreed_at desc, version desc limit 1')
    .bind(profileId, version).first();
  return row?.version ?? null;
}

/**
 * GET /conduct/status (signed in): { on, version, agreed, agreed_at, previous_version }. While the switch is off, on is
 * false and nobody needs to agree. previous_version is the newest other version this member agreed to (null if none): a
 * member who must agree while it is set is being asked again because the Code changed. (AI accounts can't sign in, so
 * they never reach it.)
 */
async function status({ env, actor }) {
  const on = await conductOn(env);
  const version = await currentConductVersion(env);
  if (!on) return json({ on: false, version, agreed: true, agreed_at: null, previous_version: null });
  const at = await agreedTo(env, actor.id, version);
  return json({ on: true, version, agreed: Boolean(at), agreed_at: at, previous_version: at ? null : await previousVersion(env, actor.id, version) });
}

/**
 * POST /conduct/agree { version } (signed in): records that the member read and agreed to this version. The version they
 * read must be the current one, so nobody agrees to text they didn't see. Agreeing twice keeps the first time.
 */
async function agree({ env, actor, request }) {
  if (actor.viewAs) return json({ error: 'refused', errors: ['Exit View as first.'] }, 403);
  if (!(await conductOn(env))) return json({ error: 'refused', errors: ['The Kindness Code isn’t switched on.'] }, 400);
  const version = await currentConductVersion(env);
  const b = await readJson(request);
  if (String(b?.version ?? '') !== version) return json({ error: 'refused', errors: ['The Kindness Code has changed. Read the new version first.'] }, 409);
  const previous = version === CONDUCT_VERSION_V2 ? await previousVersion(env, actor.id, version) : null;
  const added = await env.DB.prepare('insert or ignore into conduct_agreements (profile_id, version, agreed_at) values (?1, ?2, ?3)').bind(actor.id, version, nowIso()).run();
  // One audit line per member for Version 2, written only by the request that added the row (agreeing twice adds nothing).
  if (version === CONDUCT_VERSION_V2 && added.meta?.changes) {
    await auditStatement(env, actor.id, 'members', previous ? `Agreed to Kindness Code version ${version} (was ${previous})` : `Agreed to Kindness Code version ${version}`, {
      action: V2_AGREED_ACTION, kind: 'member', target: actor.id, detail: { version, previous_version: previous },
    }).run();
  }
  return json({ version, agreed_at: await agreedTo(env, actor.id, version) });
}

/** Optional steps other modules add to the funnel later (profile_required, guided_tour): null when not counted. */
async function countOrNull(env, sql, ...binds) {
  try { return (await env.DB.prepare(sql).bind(...binds).first())?.n ?? 0; } catch { return null; }
}

/**
 * GET /admin/welcome-funnel (Super Admin): counts only. People are real members: not AI, not deleted. Only while
 * code_of_conduct is on (404 module_off while off, like a switched-off module): with it off nothing reads
 * conduct_agreements, so the Admin Welcome tab can never fail on a database without migration 0053. Each count reads as
 * null (or by_version empty) if its table isn't there yet, never a 500.
 */
async function funnel({ env }) {
  if (!(await conductOn(env))) return json({ error: 'module_off', errors: ['The Kindness Code is switched off right now.'] }, 404);
  const version = await currentConductVersion(env);
  const people = "from profiles p where p.deleted_at is null and coalesce(p.is_ai, 0) = 0";
  let byVersion = [];
  try {
    byVersion = (await env.DB.prepare(`select a.version, count(*) as n from conduct_agreements a join profiles p on p.id = a.profile_id
      where p.deleted_at is null and coalesce(p.is_ai, 0) = 0 group by a.version order by a.version`).all()).results;
  } catch { byVersion = []; }
  const [signedUp, agreed, profile, tour] = await Promise.all([
    countOrNull(env, `select count(*) as n ${people}`),
    countOrNull(env, `select count(*) as n ${people} and exists (select 1 from conduct_agreements a where a.profile_id = p.id and a.version = ?1)`, version),
    countOrNull(env, `select count(*) as n ${people} and ${PROFILE_COMPLETE_SQL}`),
    // The guided tour arrives with its own module; until its table exists the step reads as not counted.
    countOrNull(env, `select count(*) as n ${people} and exists (select 1 from member_tour t where t.profile_id = p.id and t.finished_at is not null)`),
  ]);
  return json({
    on: true,
    version,
    by_version: byVersion.map((r) => ({ version: r.version, count: r.n })),
    funnel: { signed_up: signedUp ?? 0, agreed_current: agreed, completed_profile: profile, finished_tour: tour },
  });
}

export const conductRoutes = [
  { method: 'GET', path: '/conduct/status', module: 'code_of_conduct', allow: member, handler: status },
  { method: 'POST', path: '/conduct/agree', module: 'code_of_conduct', allow: member, handler: agree },
  { method: 'GET', path: '/admin/welcome-funnel', module: 'code_of_conduct', allow: superAdmin, handler: funnel },
];
