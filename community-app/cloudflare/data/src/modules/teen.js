// Teen (13-17) membership, module 01: the policy core (switch teen_membership; migrations/0070_teen_membership.sql;
// plan: docs/teen-membership/modules/01-teen-policy-core/). The beta stays 18+: this switch starts off, a missing row reads
// as off, and while it is off nothing here is reachable for members and every account is an adult.
//
// What it holds: each account's age band (member_age; no row means adult), the one shared rule (rules/teen.js), and the
// interlock that keeps teen_membership off until the safety modules, a lawyer-reviewed place rule and the safeguarding
// checklist exist, and keeps those on while teen accounts exist. Birth dates are never returned by any route.
import { member, superAdmin } from '../policies.js';
import { json } from '../http.js';
import { normalizeBand, isTeenBand, teenRule, TEEN_PREREQUISITES } from '../rules/teen.js';

export { teenRule, isTeenBand, TEEN_PREREQUISITES };

/** The switch: on only when its row says so (it starts off; a missing row reads as off). */
export async function teenMembershipOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'teen_membership'").first();
  return row?.enabled === 1;
}

/** Whether the member_age table exists yet (the Worker can be newer than the database). */
async function hasAgeTable(env) {
  return Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'member_age'").first());
}

/**
 * One account's age band. No row (every account today) means 'adult'; an unknown stored value reads as 'teen' (fail
 * closed). Before the migration has run there can be no teen accounts, so the answer is 'adult'.
 */
export async function ageBandOf(env, profileId) {
  if (!profileId || !(await hasAgeTable(env))) return 'adult';
  const row = await env.DB.prepare('select age_band from member_age where profile_id = ?1').bind(profileId).first();
  return normalizeBand(row ? row.age_band : undefined);
}

/** How many accounts get teen limits right now (0 before the migration). */
export async function teenAccountCount(env) {
  if (!(await hasAgeTable(env))) return 0;
  return (await env.DB.prepare("select count(*) as n from member_age where age_band <> 'adult'").first()).n;
}

/**
 * What stops teen_membership from being turned on. Each entry is a plain sentence for the Super Admin. Later teen
 * modules make these pass: the switches (02-12), a Reviewed place rule (module 04) and the safeguarding checklist (12).
 */
export async function teenLaunchBlockers(env) {
  const out = [];
  const { results } = await env.DB.prepare(`select id, enabled from community_modules where id in (${TEEN_PREREQUISITES.map((_, i) => '?' + (i + 1)).join(',')})`)
    .bind(...TEEN_PREREQUISITES).all();
  const on = new Set(results.filter((r) => r.enabled === 1).map((r) => r.id));
  for (const id of TEEN_PREREQUISITES) if (!on.has(id)) out.push(`Turn on ${id} first.`);
  const table = async (name) => Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = ?1").bind(name).first());
  const reviewed = (await table('teen_place_rules'))
    ? (await env.DB.prepare("select count(*) as n from teen_place_rules where review_status = 'reviewed' and allow_teens <> 'block'").first()).n : 0;
  if (!reviewed) out.push('A lawyer must mark at least one place rule Reviewed that lets teens join (Teen membership › Place rules).');
  const checklistDone = (await table('teen_launch_checklist'))
    ? (await env.DB.prepare("select count(*) as n from teen_launch_checklist where done_at is null").first()).n === 0
      && (await env.DB.prepare('select count(*) as n from teen_launch_checklist').first()).n > 0
    : false;
  if (!checklistDone) out.push('Finish the safeguarding launch checklist (insurance, escalation policy, lead and deputy, training).');
  return out;
}

/**
 * The interlock, asked by Admin › Modules before it saves a switch. Null to go ahead, or the sentence to refuse with.
 * Turning teen_membership on needs every blocker cleared. While any teen account exists, teen_membership and its
 * prerequisites may not be turned off (a switch must never loosen a teen's limits).
 */
export async function teenSwitchRefusal(env, id, next) {
  if (id === 'teen_membership' && next) {
    const blockers = await teenLaunchBlockers(env);
    return blockers.length ? `Teen membership can't be turned on yet:\n${blockers.join('\n')}` : null;
  }
  if (!next && (id === 'teen_membership' || TEEN_PREREQUISITES.includes(id)) && (await teenAccountCount(env)) > 0) {
    return `${id} can't be turned off while teen accounts exist.`;
  }
  return null;
}

const offResponse = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);

/** GET /teen/me: my age band and what is limited. Never the birth date. 404 while the switch is off. */
async function teenMe({ env, actor }) {
  if (!(await teenMembershipOn(env))) return offResponse();
  const band = await ageBandOf(env, actor.id);
  const teen = isTeenBand(band);
  return json({
    band,
    teen,
    limits: teen ? ['no_adult_messages', 'private_profile', 'no_paid_work', 'safe_events_only', 'no_marketing'] : [],
  });
}

/** GET /admin/teen/overview (Super Admin): counts only, and what still blocks launch. Open while off, for setup. */
async function teenOverview({ env }) {
  const counts = { pending: 0, teens: 0, agingOut: 0 };
  if (await hasAgeTable(env)) {
    const { results } = await env.DB.prepare("select age_band, count(*) as n from member_age where age_band <> 'adult' group by age_band").all();
    for (const r of results) {
      if (r.age_band === 'teen_pending') counts.pending += r.n;
      else if (r.age_band === 'teen_aging_out') counts.agingOut += r.n;
      else counts.teens += r.n;
    }
  }
  return json({ on: await teenMembershipOn(env), counts, blockers: await teenLaunchBlockers(env) });
}

export const teenRoutes = [
  { method: 'GET', path: '/teen/me', module: 'teen_membership', allow: member, handler: teenMe },
  { method: 'GET', path: '/admin/teen/overview', module: 'teen_membership', allow: superAdmin, handler: teenOverview },
];
