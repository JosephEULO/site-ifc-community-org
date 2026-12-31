// Free months of Collective+ as a testing reward: the rewards engine (owner, Dec 2026; docs/beta/BETA-PROGRAM.md build
// step 2; migrations/0090_beta_rewards.sql). Switch beta_rewards, a feature of beta_points (it needs that on, and
// beta_points needs beta_builder_scorecard), off to start. A missing row reads as off, and while it is off nothing here
// reads the new tables.
//
// Pilot points reach steps (STEP_POINTS in betaRules.js, the same steps Pilot HQ › My scorecard shows): 12 for Founding
// Members, 6 for Pilot Members, then up to 4 bonus steps every 100 points past the last one, and one more for testing in
// every phase. Each step is one free month of the Collective+
// option the member chose (builder_prefs.reward_path), recorded as a pending builder_rewards row. The caps always hold:
// 18 months in all for Founding Members, 12 for Pilot Members.
//
// The Super Admin approves or declines each one (POST /admin/builder/rewards/:id, builder.js). Approved months start right
// away (owner: "Start on approval"): Talent or Creator is a collective_plus_extras row (source 'reward', with an end);
// Emerging extends the member's tier_grants row, which holds one row per member. A reward never shortens a longer grant
// (a Founding grant or any other): it starts where the member's current grant of that kind ends, and a grant with no end
// already covers it. What was written is kept in beta_reward_grants, so the Super Admin can reverse it; every approval and
// reversal is in the Audit log.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { gateOpen } from '../modules.js';
import { btrim } from '../rules/profile.js';
import { betaPointsOn } from './betaPoints.js';
import { pilotStageOf } from './foundingMember.js';
import { BASE_STEPS as RULE_STEPS, MONTH_CAPS, standing } from './betaRules.js';

/** The most free months in all, effort bonus included (owner, Dec 2026): betaRules.js, one source with Pilot HQ. */
export const REWARD_CAPS = MONTH_CAPS;
/** The base steps before the bonus steps. */
export const BASE_STEPS = RULE_STEPS;
/** The four testing phases: testing in all of them is worth one more month. */
const PHASES = ['desktop', 'mobile', 'tablet', 'release_candidate'];
/** The level ids the Collective+ options become. talent_creator is both extras. */
export const PATH_TIERS = Object.freeze({ emerging: ['storyteller'], talent: ['talent'], creator: ['filmmaker'], talent_creator: ['talent', 'filmmaker'] });
const LADDER = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** One literal read of the switch, so the module-catalog test can see it is read. Needs beta_points (and its gate) on too. */
export const betaRewardsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'beta_rewards'").first())?.enabled === 1
  && (await gateOpen(env, 'beta_rewards')) && (await betaPointsOn(env));

/** An ISO time n calendar months later (UTC). The 31st of a short month lands on its last day. */
export function addMonths(iso, n) {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/** The later of two ISO times (null counts as none). */
const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

/** The steps a track has reached at a points total, and the next one. Plain data in, plain data out. */
export function stepsFor(steps, points) {
  const reached = steps.filter((s) => s.points <= points);
  const next = steps.find((s) => s.points > points) ?? null;
  return { reached, next };
}

/** The level id a step is recorded under: step_N for the base steps, bonus_K for the bonus steps (K from 1). */
export const levelOfStep = (track, s) => (s.kind === 'bonus' ? `bonus_${s.step - BASE_STEPS[track]}` : `step_${s.step}`);

/**
 * Founding Members (joined before 2027, or granted by hand) are on the founding track; everyone else on pilot
 * (pilotStageOf, the same rule Pilot HQ uses). Read whether or not the Founding Member badge is switched on.
 */
export async function trackOf(env, profileId) {
  return (await pilotStageOf(env, profileId)) === 'founding' ? 'founding' : 'pilot';
}

/** A track's steps (base, then bonus), from betaRules.js: one source for the engine, My scorecard and /beta. */
export function stepsOf(track) {
  return standing(track, 0).steps.map(({ step, kind, points, months }) => ({ step, kind, points, months }));
}

/** Months a member has earned so far: pending or approved (declined and reversed ones don't count). */
export async function monthsHeld(env, profileId) {
  return (await env.DB.prepare("select coalesce(sum(months), 0) as n from builder_rewards where profile_id = ?1 and kind = 'free_time' and status in ('pending', 'approved')")
    .bind(profileId).first()).n;
}

/** Whether the member has live testing entries in all four phases (the "every phase" month). */
async function testedEveryPhase(env, profileId) {
  const { results } = await env.DB.prepare(`select distinct phase_id from builder_points where profile_id = ?1 and reversed_at is null
    and source_kind in ('bug', 'to_test', 'fix') and phase_id is not null`).bind(profileId).all();
  const seen = new Set(results.map((r) => r.phase_id));
  return PHASES.every((p) => seen.has(p));
}

/**
 * After Beta points change (builder.js, only while beta_rewards is on): records a pending month for every step the total
 * now reaches that the member doesn't have yet, and the "every phase" month, never past the cap. A step is given once,
 * even if points are taken back later (like every badge); a step whose month was reversed is not given again.
 */
export async function giveSteps(env, profileId, total) {
  const track = await trackOf(env, profileId);
  const { reached } = stepsFor(stepsOf(track), total);
  const { results: had } = await env.DB.prepare("select level from builder_rewards where profile_id = ?1 and kind = 'free_time'").bind(profileId).all();
  const has = new Set(had.map((r) => r.level));
  const due = reached.map((s) => ({ level: levelOfStep(track, s), months: s.months })).filter((s) => !has.has(s.level));
  if (!has.has('every_phase') && (await testedEveryPhase(env, profileId))) due.push({ level: 'every_phase', months: 1 });
  if (!due.length) return 0;
  let used = await monthsHeld(env, profileId);
  const path = (await env.DB.prepare('select reward_path from builder_prefs where profile_id = ?1').bind(profileId).first())?.reward_path ?? null;
  const at = nowIso();
  const statements = [];
  let given = 0;
  for (const s of due) {
    const months = Math.min(s.months, Math.max(0, REWARD_CAPS[track] - used));
    if (months <= 0) break;
    used += months;
    given += months;
    statements.push(env.DB.prepare(`insert or ignore into builder_rewards (id, profile_id, level, kind, detail, path, months, status, created_at, track)
      values (?1, ?2, ?3, 'free_time', '', ?4, ?5, 'pending', ?6, ?7)`).bind(crypto.randomUUID(), profileId, s.level, path, months, at, track));
  }
  if (statements.length) {
    statements.push(...notifyStatements(env, profileId, 'builder_reward', null, { detail: 'step', link: '/settings#builder' }));
    await env.DB.batch(statements);
  }
  return given;
}

/** What GET /builder/me adds while beta_rewards is on: the member's track, step, next step and months. */
export async function stepView(env, profileId, total) {
  const track = await trackOf(env, profileId);
  const steps = stepsOf(track);
  const { reached, next } = stepsFor(steps, total);
  const current = reached.length ? reached[reached.length - 1] : null;
  return {
    track, cap: REWARD_CAPS[track], base_steps: BASE_STEPS[track], months: await monthsHeld(env, profileId),
    step: current ? current.step : 0, step_kind: current?.kind ?? null,
    next_step: next ? next.step : null, next_kind: next?.kind ?? null, next_points: next?.points ?? null, to_next: next ? next.points - total : 0,
    steps: steps.map((s) => ({ step: s.step, kind: s.kind, points: s.points, months: s.months, reached: s.points <= total })),
    every_phase: await testedEveryPhase(env, profileId),
  };
}

// Tester of the Phase (docs/beta/BETA-PROGRAM.md "Effort bonus": +1 month, named by the team in any phase) -------------

/** The decision note on a Tester of the Phase month declined because its name was taken back. */
const TAKEN_BACK = 'Tester of the Phase name taken back';

/**
 * The Tester of the Phase month for a member the team named (the Pilot desk, modules/beta_admin): one pending month,
 * given once however many phases name them, inside the cap, and waiting for the Super Admin's approval like every
 * other month. Nothing is written while beta_rewards is off: { given: 0, waiting: 'rewards_off' }, and the Pilot desk
 * offers it again once rewards are on. { given: 0, had: true } when the member already has it, except a month declined
 * only because the name was taken back, which goes back to pending when they are named again.
 */
export async function giveTesterOfPhase(env, profileId, actorId, at = nowIso()) {
  if (!(await betaRewardsOn(env))) return { given: 0, waiting: 'rewards_off' };
  const had = await env.DB.prepare("select id, status, decision_note from builder_rewards where profile_id = ?1 and kind = 'free_time' and level = 'tester_of_phase'").bind(profileId).first();
  // A month declined only because the name was taken back can be given again when the member is named again.
  const again = had && had.status === 'declined' && had.decision_note === TAKEN_BACK;
  if (had && !again) return { given: 0, had: true, status: had.status };
  const track = await trackOf(env, profileId);
  const months = Math.min(1, Math.max(0, REWARD_CAPS[track] - (await monthsHeld(env, profileId))));
  if (months <= 0) return { given: 0, waiting: 'cap' };
  const path = (await env.DB.prepare('select reward_path from builder_prefs where profile_id = ?1').bind(profileId).first())?.reward_path ?? null;
  const id = again ? had.id : crypto.randomUUID();
  await env.DB.batch([
    again
      ? env.DB.prepare(`update builder_rewards set status = 'pending', path = ?2, months = ?3, track = ?4, decided_by = null, decided_at = null,
          decision_note = null, created_at = ?5 where id = ?1 and status = 'declined'`).bind(id, path, months, track, at)
      : env.DB.prepare(`insert or ignore into builder_rewards (id, profile_id, level, kind, detail, path, months, status, created_at, track)
          values (?1, ?2, 'tester_of_phase', 'free_time', '', ?3, ?4, 'pending', ?5, ?6)`).bind(id, profileId, path, months, at, track),
    ...notifyStatements(env, profileId, 'builder_reward', actorId, { detail: 'step', link: '/settings#builder' }),
  ]);
  return { given: months, id };
}

/**
 * When the team takes a Tester of the Phase name back and the member isn't named for another phase: their month is
 * declined if it is still pending (it frees the month under the cap). An approved month is left alone (the Super Admin
 * reverses it in Admin, Pilot Builders). Returns the month's status after, or null when there is none.
 */
export async function withdrawTesterOfPhase(env, profileId, actorId, at = nowIso()) {
  const r = await env.DB.prepare("select id, status from builder_rewards where profile_id = ?1 and kind = 'free_time' and level = 'tester_of_phase'").bind(profileId).first();
  if (!r) return null;
  if (r.status !== 'pending') return r.status;
  await env.DB.prepare("update builder_rewards set status = 'declined', decided_by = ?2, decided_at = ?3, decision_note = ?4 where id = ?1 and status = 'pending'")
    .bind(r.id, actorId, at, TAKEN_BACK).run();
  return 'declined';
}

/**
 * The members with the most confirmed Pilot points in one phase (live testing entries only: bugs, To test and checked
 * fixes), for the Pilot desk to pick a Tester of the Phase from. AI, demo, deleted and hibernated members are left out.
 */
export async function phaseTesters(env, phaseId, limit = 20) {
  const { results } = await env.DB.prepare(`select b.profile_id, p.display_name, p.handle, sum(b.points) as points from builder_points b
    join profiles p on p.id = b.profile_id where b.phase_id = ?1 and b.reversed_at is null and b.source_kind in ('bug', 'to_test', 'fix')
    and coalesce(p.is_ai, 0) = 0 and coalesce(p.is_demo, 0) = 0 and p.deleted_at is null and p.trashed_at is null
    and not exists (select 1 from member_activity a where a.profile_id = p.id and a.hibernated_at is not null) group by b.profile_id order by points desc, p.display_name limit ?2`).bind(phaseId, limit).all();
  return results.map((r) => ({ profile_id: r.profile_id, name: r.display_name, handle: r.handle, points: r.points }));
}

/** The months waiting for the Super Admin (oldest first), for the Pilot desk's list with Approve and Decline. */
export async function pendingRewards(env, limit = 100) {
  const { results } = await env.DB.prepare(`select r.id, r.profile_id, p.display_name, r.level, r.path, r.months, r.track, r.created_at from builder_rewards r
    join profiles p on p.id = r.profile_id where r.kind = 'free_time' and r.status = 'pending' order by r.created_at limit ?1`).bind(limit).all();
  return results.map((r) => ({ id: r.id, profile_id: r.profile_id, name: r.display_name, level: r.level, path: r.path, months: r.months, track: r.track, created_at: r.created_at }));
}

// Granting --------------------------------------------------------------------------------------------------------------

/**
 * The statements that start an approved reward right away, and what they write. Talent or Creator: a new extra that
 * starts now or where the member's current extra of that kind ends (an extra with no end covers it). Emerging: the
 * member's one tier_grants row, extended from its end (a grant with no end, or a higher main level from their profile
 * or plan, covers it); with no active grant a new one is written. A longer grant is never shortened or replaced.
 */
export async function grantStatements(env, reward, actorId, at = nowIso()) {
  const statements = [];
  const written = [];
  const record = (g) => {
    written.push(g);
    statements.push(env.DB.prepare(`insert into beta_reward_grants (id, reward_id, profile_id, grant_kind, grant_id, tier, months, starts_at, ends_at, prior, granted_by, granted_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`).bind(crypto.randomUUID(), reward.id, reward.profile_id, g.kind, g.grant_id ?? null, g.tier, reward.months,
      g.starts_at ?? null, g.ends_at ?? null, g.prior ? JSON.stringify(g.prior) : null, actorId, at));
  };
  const note = `Collective+ reward (${reward.level.replace(/_/g, ' ')})`;
  for (const tier of PATH_TIERS[reward.path] ?? []) {
    if (tier === 'storyteller') {
      const g = await env.DB.prepare('select * from tier_grants where profile_id = ?1').bind(reward.profile_id).first();
      const active = g && (!g.ends_at || g.ends_at > at);
      if (active && LADDER.indexOf(g.tier) > 0) {
        if (!g.ends_at) { record({ kind: 'covered', tier }); continue; }
        // Extend, keeping the grant's own level (one row per member: a higher timed grant is never cut down to Emerging).
        const ends = addMonths(g.ends_at, reward.months);
        statements.push(env.DB.prepare('update tier_grants set ends_at = ?2 where profile_id = ?1').bind(g.profile_id, ends));
        record({ kind: 'tier_grant', grant_id: g.profile_id, tier, starts_at: g.ends_at, ends_at: ends, prior: g });
        continue;
      }
      const p = await env.DB.prepare('select tier from profiles where id = ?1').bind(reward.profile_id).first();
      if (!active && LADDER.indexOf(p?.tier ?? 'community') > 0) { record({ kind: 'covered', tier }); continue; }
      const ends = addMonths(at, reward.months);
      statements.push(env.DB.prepare(`insert into tier_grants (profile_id, tier, ends_at, note, granted_by, granted_at) values (?1, 'storyteller', ?2, ?3, ?4, ?5)
        on conflict (profile_id) do update set tier = excluded.tier, ends_at = excluded.ends_at, note = excluded.note, granted_by = excluded.granted_by, granted_at = excluded.granted_at`)
        .bind(reward.profile_id, ends, note, actorId, at));
      record({ kind: 'tier_grant', grant_id: reward.profile_id, tier, starts_at: at, ends_at: ends, prior: g ?? null });
      continue;
    }
    const { results: open } = await env.DB.prepare(`select ends_at from collective_plus_extras where profile_id = ?1 and tier = ?2 and revoked_at is null
      and (ends_at is null or ends_at > ?3)`).bind(reward.profile_id, tier, at).all();
    if (open.some((e) => !e.ends_at)) { record({ kind: 'covered', tier }); continue; }
    const starts = open.reduce((m, e) => later(m, e.ends_at), at);
    const ends = addMonths(starts, reward.months);
    const id = crypto.randomUUID();
    statements.push(env.DB.prepare(`insert into collective_plus_extras (id, profile_id, tier, starts_at, ends_at, source, note, granted_by, granted_at)
      values (?1, ?2, ?3, ?4, ?5, 'reward', ?6, ?7, ?8)`).bind(id, reward.profile_id, tier, starts, ends, note, actorId, at));
    record({ kind: 'extra', grant_id: id, tier, starts_at: starts, ends_at: ends });
  }
  return { statements, written };
}

/**
 * The statements that undo what an approved reward wrote. An extra is taken away, and later reward extras of the same
 * kind move earlier by the same time (never into the past). An Emerging month comes off the tier_grants row's end; when
 * this reward made the row and no other live reward extends it, the row goes back to how it was. A covered month had
 * written nothing.
 */
async function undoStatements(env, reward, actorId, at) {
  const { results: grants } = await env.DB.prepare('select * from beta_reward_grants where reward_id = ?1 and reversed_at is null').bind(reward.id).all();
  const statements = [];
  for (const g of grants) {
    statements.push(env.DB.prepare('update beta_reward_grants set reversed_at = ?2, reversed_by = ?3 where id = ?1').bind(g.id, at, actorId));
    if (g.grant_kind === 'covered') continue;
    const span = Date.parse(g.ends_at) - Date.parse(g.starts_at);
    if (g.grant_kind === 'extra') {
      statements.push(env.DB.prepare('update collective_plus_extras set revoked_at = ?2, revoked_by = ?3 where id = ?1 and revoked_at is null').bind(g.grant_id, at, actorId));
      const { results: after } = await env.DB.prepare(`select id, starts_at, ends_at from collective_plus_extras where profile_id = ?1 and tier = ?2 and source = 'reward'
        and revoked_at is null and id <> ?3 and starts_at >= ?4`).bind(g.profile_id, g.tier, g.grant_id, g.ends_at).all();
      for (const e of after) {
        const shift = Math.min(span, Math.max(0, Date.parse(e.starts_at) - Date.parse(at)));
        if (shift <= 0) continue;
        statements.push(env.DB.prepare('update collective_plus_extras set starts_at = ?2, ends_at = ?3 where id = ?1')
          .bind(e.id, new Date(Date.parse(e.starts_at) - shift).toISOString(), new Date(Date.parse(e.ends_at) - shift).toISOString()));
      }
      continue;
    }
    const row = await env.DB.prepare('select * from tier_grants where profile_id = ?1').bind(g.profile_id).first();
    if (!row || !row.ends_at) continue; // cleared or made endless by hand since: nothing of ours is left to take off
    const prior = g.prior ? JSON.parse(g.prior) : null;
    const others = (await env.DB.prepare(`select count(*) as n from beta_reward_grants where profile_id = ?1 and grant_kind = 'tier_grant' and reversed_at is null and id <> ?2`)
      .bind(g.profile_id, g.id).first()).n;
    // A new grant starts when it was approved; an extension starts where the earlier grant ended.
    const madeByUs = g.starts_at === g.granted_at;
    if (madeByUs && others === 0) {
      statements.push(prior
        ? env.DB.prepare('update tier_grants set tier = ?2, ends_at = ?3, note = ?4, granted_by = ?5, granted_at = ?6 where profile_id = ?1')
          .bind(g.profile_id, prior.tier, prior.ends_at, prior.note ?? '', prior.granted_by ?? null, prior.granted_at)
        : env.DB.prepare('delete from tier_grants where profile_id = ?1').bind(g.profile_id));
    } else {
      statements.push(env.DB.prepare('update tier_grants set ends_at = ?2 where profile_id = ?1').bind(g.profile_id, new Date(Date.parse(row.ends_at) - span).toISOString()));
    }
  }
  return statements;
}

// Super Admin -----------------------------------------------------------------------------------------------------------

/** The approved rewards (newest first) and what each one wrote, for the Super Admin's list with Reverse. */
export async function approvedRewards(env) {
  const { results } = await env.DB.prepare(`select r.id, r.profile_id, p.display_name, r.level, r.path, r.months, r.track, r.decided_at from builder_rewards r
    join profiles p on p.id = r.profile_id where r.kind = 'free_time' and r.status = 'approved' order by r.decided_at desc limit 100`).all();
  if (!results.length) return [];
  const { results: grants } = await env.DB.prepare(`select reward_id, grant_kind, tier, starts_at, ends_at from beta_reward_grants
    where reversed_at is null and reward_id in (${results.map((_, i) => `?${i + 1}`).join(',')})`).bind(...results.map((r) => r.id)).all();
  return results.map((r) => ({
    id: r.id, profile_id: r.profile_id, name: r.display_name, level: r.level, path: r.path, months: r.months, track: r.track, decided_at: r.decided_at,
    grants: grants.filter((g) => g.reward_id === r.id).map((g) => ({ kind: g.grant_kind, tier: g.tier, starts_at: g.starts_at, ends_at: g.ends_at })),
  }));
}

/**
 * POST /admin/builder/rewards/:id/reverse { reason } (Super Admin): takes an approved reward back. What it wrote is
 * undone, the reward is marked reversed (its months no longer count toward the cap, and its step is not given again).
 * A reason is required. Audited, and the member is told.
 */
async function reverseReward({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = (await readJson(request)) ?? {};
  const reason = btrim(typeof b.reason === 'string' ? b.reason : '').slice(0, 300);
  if (!(await betaRewardsOn(env))) return json({ error: 'module_off', errors: ['Collective+ rewards are switched off right now.'] }, 404);
  if (!reason) return refused('Say why you’re reversing this reward.');
  const r = isId(params.id) ? await env.DB.prepare('select * from builder_rewards where id = ?1').bind(params.id).first() : null;
  if (!r || r.kind !== 'free_time') return refused('That reward isn’t here.', 404);
  if (r.status !== 'approved') return refused('Only an approved reward can be reversed.');
  const at = nowIso();
  // Claim the reward first: only the request whose conditional update changes the row goes on to undo it. Two Reverse
  // clicks at the same moment would otherwise both read 'approved' and both run the undo (later extras moved up twice).
  const claim = await env.DB.prepare("update builder_rewards set status = 'reversed', reversed_by = ?2, reversed_at = ?3, reverse_note = ?4 where id = ?1 and status = 'approved'")
    .bind(r.id, actor.id, at, reason).run();
  if (!claim.meta?.changes) return refused('Only an approved reward can be reversed.');
  try {
    const undo = await undoStatements(env, r, actor.id, at);
    await env.DB.batch([
      ...undo,
      auditStatement(env, actor.id, 'members', 'Collective+ reward reversed', { kind: 'builder_reward', target: r.profile_id, action: 'builder_reward_reverse',
        before: { reward: r.id, level: r.level, path: r.path, months: r.months, status: r.status }, after: { status: 'reversed', reason } }),
      ...notifyStatements(env, r.profile_id, 'builder_reward', actor.id, { detail: 'reversed', link: '/settings#builder' }),
    ]);
  } catch (err) {
    // The undo did not run (the batch is all or nothing): give the claim back so the reward can be reversed again.
    await env.DB.prepare("update builder_rewards set status = 'approved', reversed_by = null, reversed_at = null, reverse_note = null where id = ?1 and status = 'reversed' and reversed_at = ?2 and reversed_by = ?3")
      .bind(r.id, at, actor.id).run();
    throw err;
  }
  return json({ id: r.id, status: 'reversed' });
}

export const betaRewardsRoutes = [
  { method: 'POST', path: '/admin/builder/rewards/:id/reverse', module: 'beta_rewards', allow: superAdmin, handler: reverseReward },
];
