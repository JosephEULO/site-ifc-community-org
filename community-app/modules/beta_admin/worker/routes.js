// The Pilot desk (beta_admin; REWARDS-001; docs/beta/BETA-PROGRAM.md build step 8). Mounted by `pnpm gen:modules`. Every
// route names this module and is for the Super Admin only; the switch (and its parent, beta_builder_scorecard) is checked before the
// handler runs (moduleGate.js, a missing row reads OFF) and again here. Uses the data service only through its public door.
//
// This module owns one thing: who the team named Tester of the Phase (beta_testers_of_phase). Naming someone gives them
// one pending month of Collective+ through the rewards engine (giveTesterOfPhase: once per member, inside the cap,
// approved by the Super Admin like every other month). The desk's other parts use routes that already exist: confirming
// bug reports and their level (/feedback/bugs/:id/triage), bug bashes (/admin/beta/bug-bashes) and approving months
// (/admin/builder/rewards/:id).
import {
  auditStatement, betaPointsOn, betaRewardsOn, giveTesterOfPhase, json, nowIso, pendingRewards, phaseTesters, pilotPhases,
  readJson, requireLevel, superAdmin, withdrawTesterOfPhase,
} from '../../../cloudflare/data/src/public.js';

const ID = 'beta_admin';
export const PHASE_IDS = Object.freeze(['desktop', 'mobile', 'tablet', 'release_candidate']);

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
/** A note: one line, trimmed, 300 characters at most. */
export const cleanNote = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 300) : '');

/** The member level, then Pilot points: the gate checks a kit switch and its parent only, so the rest is read here. */
async function closed(env, actor) {
  return (await requireLevel(env, actor, ID)) ?? ((await betaPointsOn(env)) ? null : OFF());
}

async function named(env) {
  const { results } = await env.DB.prepare(`select t.phase_id, t.profile_id, t.note, t.named_at, p.display_name, p.handle,
    (select status from builder_rewards r where r.profile_id = t.profile_id and r.kind = 'free_time' and r.level = 'tester_of_phase') as month
    from beta_testers_of_phase t join profiles p on p.id = t.profile_id`).all();
  return results;
}

/**
 * GET /m/beta-admin/desk (Super Admin): the phases, each with its Tester of the Phase (and whether their month is
 * waiting, approved, declined or not given yet) and the members with the most Pilot points in it to choose from, and
 * the months waiting for approval. Whether Collective+ rewards are on.
 */
async function desk({ env, actor }) {
  const no = await closed(env, actor);
  if (no) return no;
  const rewardsOn = await betaRewardsOn(env);
  const names = await named(env);
  const phases = [];
  for (const p of await pilotPhases(env)) {
    const n = names.find((x) => x.phase_id === p.id);
    phases.push({
      id: p.id, device: p.device, starts_on: p.starts_on, ends_on: p.ends_on,
      tester: n ? { profile_id: n.profile_id, name: n.display_name, handle: n.handle, note: n.note, named_at: n.named_at, month: n.month ?? null } : null,
      candidates: await phaseTesters(env, p.id, 10),
    });
  }
  return json({ rewards_on: rewardsOn, phases, pending: rewardsOn ? await pendingRewards(env) : [] });
}

/**
 * POST /m/beta-admin/testers { phase_id, profile_id, note? } (Super Admin): names the Tester of the Phase. One per
 * phase: take the name back first to change it. Gives the member their month (pending) when rewards are on. Audited.
 */
async function nameTester({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  const b = (await readJson(request)) ?? {};
  if (!PHASE_IDS.includes(b.phase_id)) return refused('Choose a phase.');
  // A real, active member only: not an AI or demo profile, not deleted or in the trash, not hibernated.
  const p = isId(b.profile_id) ? await env.DB.prepare(`select id, display_name, is_ai, is_demo, deleted_at, trashed_at,
    exists (select 1 from member_activity a where a.profile_id = profiles.id and a.hibernated_at is not null) as hibernated
    from profiles where id = ?1`).bind(b.profile_id).first() : null;
  if (!p || p.is_ai === 1 || p.is_demo === 1 || p.deleted_at || p.trashed_at) return refused('Choose a member.');
  if (p.hibernated) return refused('This member’s account is hibernated. Wake it first.');
  const note = cleanNote(b.note);
  const at = nowIso();
  const claim = await env.DB.prepare('insert or ignore into beta_testers_of_phase (phase_id, profile_id, note, named_by, named_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(b.phase_id, p.id, note, actor.id, at).run();
  if (!claim.meta?.changes) return refused('This phase already has a Tester of the Phase. Take that name back first.', 409);
  const month = await giveTesterOfPhase(env, p.id, actor.id, at);
  await auditStatement(env, actor.id, 'members', `Tester of the Phase named (${b.phase_id.replace(/_/g, ' ')})`, {
    kind: 'beta_tester_of_phase', target: p.id, action: 'beta_tester_of_phase_name', after: { phase: b.phase_id, note, month_given: month.given },
  }).run();
  return json({ phase_id: b.phase_id, profile_id: p.id, month });
}

/**
 * POST /m/beta-admin/testers/:phase/clear (Super Admin): takes the name back. When the member isn't named for another
 * phase, a month still waiting is declined; an approved one stays (reverse it in Admin, Pilot Builders). Audited.
 */
async function clearTester({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  if (!PHASE_IDS.includes(params.phase)) return refused('Choose a phase.', 404);
  const row = await env.DB.prepare('select * from beta_testers_of_phase where phase_id = ?1').bind(params.phase).first();
  if (!row) return refused('Nobody is named for this phase.', 404);
  const gone = await env.DB.prepare('delete from beta_testers_of_phase where phase_id = ?1 and profile_id = ?2').bind(row.phase_id, row.profile_id).run();
  if (!gone.meta?.changes) return refused('Nobody is named for this phase.', 404);
  const elsewhere = await env.DB.prepare('select 1 from beta_testers_of_phase where profile_id = ?1').bind(row.profile_id).first();
  const month = elsewhere ? 'kept' : await withdrawTesterOfPhase(env, row.profile_id, actor.id);
  await auditStatement(env, actor.id, 'members', `Tester of the Phase name taken back (${row.phase_id.replace(/_/g, ' ')})`, {
    kind: 'beta_tester_of_phase', target: row.profile_id, action: 'beta_tester_of_phase_clear',
    before: { phase: row.phase_id, note: row.note, named_at: row.named_at }, after: { month },
  }).run();
  return json({ phase_id: row.phase_id, month });
}

/**
 * POST /m/beta-admin/testers/:phase/month (Super Admin): gives the named member their month when it wasn't given at
 * naming (rewards were off, or the cap was full then). Nothing happens when they already have it.
 */
async function giveMonth({ env, actor, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const no = await closed(env, actor);
  if (no) return no;
  if (!PHASE_IDS.includes(params.phase)) return refused('Choose a phase.', 404);
  const row = await env.DB.prepare('select profile_id from beta_testers_of_phase where phase_id = ?1').bind(params.phase).first();
  if (!row) return refused('Nobody is named for this phase.', 404);
  const month = await giveTesterOfPhase(env, row.profile_id, actor.id);
  if (month.waiting === 'rewards_off') return refused('Collective+ rewards are switched off right now.');
  if (month.waiting === 'cap') return refused('This member already has every month the cap allows.');
  return json({ phase_id: params.phase, month });
}

export const routes = [
  { method: 'GET', path: '/m/beta-admin/desk', module: ID, allow: superAdmin, handler: desk },
  { method: 'POST', path: '/m/beta-admin/testers', module: ID, allow: superAdmin, handler: nameTester },
  { method: 'POST', path: '/m/beta-admin/testers/:phase/clear', module: ID, allow: superAdmin, handler: clearTester },
  { method: 'POST', path: '/m/beta-admin/testers/:phase/month', module: ID, allow: superAdmin, handler: giveMonth },
];
