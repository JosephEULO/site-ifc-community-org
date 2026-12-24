// Beta points ledger (owner, Dec 2026; migrations/0059_beta_points.sql; docs/beta/BETA-PROGRAM.md). Switch beta_points,
// a feature of beta_builder_scorecard (it needs that on), off to start. While it is off the scorecard keeps its earlier
// rules. On, builder.js records Beta points with the rules in betaRules.js, and this file adds what those rules need
// from the database: the testing phases, the bug bash weekends, each member's streak, and the multiplier for an action.
//
// The Super Admin sees the phases and bug bashes, moves a phase's dates (they slip when serious bugs stay open) and
// announces or cancels a bug bash. Every change is in the Audit log.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { gateOpen } from '../modules.js';
import { btrim } from '../rules/profile.js';
import { BETA_POINTS, BOOSTS, BOOSTABLE, COMMUNITY_REASONS, TO_TEST_DAILY_CAP, bestBoost, phaseOn, streakHolds } from './betaRules.js';

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const isInstant = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !Number.isNaN(Date.parse(s));
/** A bug bash runs at most this long (a long weekend). */
export const BUG_BASH_MAX_HOURS = 96;

/** One literal read of the switch, so the module-catalog test can see it is read. Needs beta_builder_scorecard on too. */
export const betaPointsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'beta_points'").first())?.enabled === 1
  && (await gateOpen(env, 'beta_points'));

/** SQL that leaves community points (recognition only) out of a sum over builder_points aliased as `alias`. */
export const betaOnlySql = (alias = '') => ` and ${alias ? `${alias}.` : ''}reason not in (${COMMUNITY_REASONS.map((r) => `'${r}'`).join(', ')})`;

export async function phases(env) {
  return (await env.DB.prepare('select id, position, device, starts_on, ends_on, updated_at from beta_phases order by position').all()).results;
}

async function inBugBash(env, at) {
  return Boolean(await env.DB.prepare('select 1 from beta_bug_bashes where cancelled_at is null and starts_at <= ?1 and ends_at > ?1').bind(at).first());
}

/** The days in a phase (up to `day`) on which the member has live testing entries: bug reports, To test items, checked fixes. */
async function testingDays(env, profileId, phase, day) {
  const { results } = await env.DB.prepare(`select distinct earned_on as d from builder_points where profile_id = ?1 and reversed_at is null
    and source_kind in ('bug', 'to_test', 'fix') and earned_on >= ?2 and earned_on <= ?3`).bind(profileId, phase.starts_on, day).all();
  return new Set(results.map((r) => r.d));
}

/**
 * The multiplier for one action by a member at a moment (ISO time): which phase it was in, and the best of this phase's
 * device, a bug bash, the release candidate and their streak. Answers { boost, factor, phase_id }.
 */
export async function boostFor(env, { profileId, reason, device, at }) {
  const day = at.slice(0, 10);
  const phase = phaseOn(await phases(env), day);
  if (!BOOSTABLE.includes(reason)) return { boost: null, factor: 1, phase_id: phase?.id ?? null };
  const streak = phase ? streakHolds(phase, day, await testingDays(env, profileId, phase, day)) : false;
  const best = bestBoost({ reason, phase, device, inBugBash: await inBugBash(env, at), streak });
  return { ...best, phase_id: phase?.id ?? null };
}

/** To test points already counted for a member on a day (UTC), for the daily cap. */
export async function toTestUsed(env, profileId, day) {
  return (await env.DB.prepare(`select coalesce(sum(points), 0) as n from builder_points where profile_id = ?1 and reversed_at is null
    and reason in ('to_test_done', 'to_test_untested') and earned_on = ?2`).bind(profileId, day).first()).n;
}

/** What a member's scorecard shows about the multipliers right now. */
export async function boostNow(env, profileId, at = nowIso()) {
  const day = at.slice(0, 10);
  const phase = phaseOn(await phases(env), day);
  const bash = await inBugBash(env, at);
  const streak = phase ? streakHolds(phase, day, await testingDays(env, profileId, phase, day)) : false;
  return { phase: phase ? { id: phase.id, device: phase.device, starts_on: phase.starts_on, ends_on: phase.ends_on } : null, bug_bash: bash, streak };
}

// Super Admin routes ------------------------------------------------------------------------------------------------

/** GET /admin/beta (Super Admin): the rules, the phases, the current phase, and recent and coming bug bashes. */
async function overview({ env }) {
  const all = await phases(env);
  const { results: bashes } = await env.DB.prepare(`select id, label, starts_at, ends_at, created_at, cancelled_at from beta_bug_bashes
    where ends_at >= ?1 or created_at >= ?1 order by starts_at limit 50`).bind(new Date(Date.now() - 30 * 86400000).toISOString()).all();
  return json({
    on: await betaPointsOn(env), points: BETA_POINTS, boosts: BOOSTS, to_test_daily_cap: TO_TEST_DAILY_CAP,
    phases: all, current_phase: phaseOn(all, nowIso().slice(0, 10))?.id ?? null, bug_bashes: bashes,
  });
}

/**
 * PUT /admin/beta/phases/:id { starts_on, ends_on } (Super Admin): moves a phase. Phases stay in order without
 * overlapping: a phase starts after the one before it ends and ends before the next one starts. Audited.
 */
async function movePhase({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  const all = await phases(env);
  const i = all.findIndex((p) => p.id === params.id);
  if (i < 0) return refused('That phase isn’t here.', 404);
  if (!isDay(b.starts_on) || !isDay(b.ends_on)) return refused('Give the first and last day as dates.');
  if (b.starts_on > b.ends_on) return refused('A phase can’t end before it starts.');
  if (i > 0 && b.starts_on <= all[i - 1].ends_on) return refused('It has to start after the phase before it ends. Move that one first.');
  if (i < all.length - 1 && b.ends_on >= all[i + 1].starts_on) return refused('It has to end before the next phase starts. Move that one first.');
  const was = all[i];
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update beta_phases set starts_on = ?2, ends_on = ?3, updated_by = ?4, updated_at = ?5 where id = ?1').bind(was.id, b.starts_on, b.ends_on, actor.id, at),
    auditStatement(env, actor.id, 'members', `Pilot phase ${was.id.replace(/_/g, ' ')} moved`, { kind: 'beta_phase', target: was.id, action: 'beta_phase_move',
      before: { starts_on: was.starts_on, ends_on: was.ends_on }, after: { starts_on: b.starts_on, ends_on: b.ends_on } }),
  ]);
  return json({ id: was.id, starts_on: b.starts_on, ends_on: b.ends_on });
}

/** POST /admin/beta/bug-bashes { starts_at, ends_at, label? } (Super Admin): announces a bug bash, up to 96 hours long. Audited. */
async function addBugBash({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  if (!isInstant(b.starts_at) || !isInstant(b.ends_at)) return refused('Give the start and end as a date and time.');
  const starts = new Date(b.starts_at).toISOString();
  const ends = new Date(b.ends_at).toISOString();
  if (starts >= ends) return refused('A bug bash can’t end before it starts.');
  if (Date.parse(ends) - Date.parse(starts) > BUG_BASH_MAX_HOURS * 3600000) return refused('A bug bash can run for up to four days.');
  if (ends <= nowIso()) return refused('That time has already passed.');
  const label = btrim(typeof b.label === 'string' ? b.label : '').slice(0, 80);
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into beta_bug_bashes (id, label, starts_at, ends_at, created_by, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, label, starts, ends, actor.id, at),
    auditStatement(env, actor.id, 'members', 'Bug bash announced', { kind: 'beta_bug_bash', target: id, action: 'beta_bug_bash_add', after: { label, starts_at: starts, ends_at: ends } }),
  ]);
  return json({ id, label, starts_at: starts, ends_at: ends });
}

/** POST /admin/beta/bug-bashes/:id/cancel (Super Admin): calls a bug bash off. Points already earned in it stay. Audited. */
async function cancelBugBash({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const bash = isId(params.id) ? await env.DB.prepare('select * from beta_bug_bashes where id = ?1').bind(params.id).first() : null;
  if (!bash) return refused('That bug bash isn’t here.', 404);
  if (bash.cancelled_at) return refused('That bug bash was already cancelled.');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update beta_bug_bashes set cancelled_at = ?2, cancelled_by = ?3 where id = ?1').bind(bash.id, at, actor.id),
    auditStatement(env, actor.id, 'members', 'Bug bash cancelled', { kind: 'beta_bug_bash', target: bash.id, action: 'beta_bug_bash_cancel',
      before: { label: bash.label, starts_at: bash.starts_at, ends_at: bash.ends_at }, after: { cancelled: true } }),
  ]);
  return json({ id: bash.id, cancelled: true });
}

export const betaPointsRoutes = [
  { method: 'GET', path: '/admin/beta', module: 'beta_points', allow: superAdmin, handler: overview },
  { method: 'PUT', path: '/admin/beta/phases/:id', module: 'beta_points', allow: superAdmin, handler: movePhase },
  { method: 'POST', path: '/admin/beta/bug-bashes', module: 'beta_points', allow: superAdmin, handler: addBugBash },
  { method: 'POST', path: '/admin/beta/bug-bashes/:id/cancel', module: 'beta_points', allow: superAdmin, handler: cancelBugBash },
];
