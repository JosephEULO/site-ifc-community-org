// Pilot HQ (beta_hq; PILOT-HQ-001; docs/beta/BETA-PROGRAM.md build step 3, My scorecard). Mounted by `pnpm gen:modules`.
// The switch (and its parent, beta_builder_scorecard) is checked before the handler runs (moduleGate.js, a missing row
// reads OFF) and again by requireLevel. Uses the data service only through its public door. Reads only: nothing here
// changes a member's points or months.
import { betaPointsOn, boostNow, json, member, nowIso, phaseOn, pilotPhases, pilotPointsOf, pilotStageOf, requireLevel, standing } from '../../../cloudflare/data/src/public.js';

const ID = 'beta_hq';

/**
 * GET /m/beta-hq/me (signed in): the member's own scorecard: their stage (Founding or Pilot Member), their Pilot points,
 * the step they're on and the next one, the months those steps are worth, the multipliers in effect now, and the phase.
 * While Pilot points (beta_points) are off, points are null and the page says they haven't started.
 */
async function me({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const stage = (await pilotStageOf(env, actor.id)) ?? 'pilot';
  const on = await betaPointsOn(env);
  const points = on ? await pilotPointsOf(env, actor.id) : null;
  const phases = await pilotPhases(env);
  const today = nowIso().slice(0, 10);
  const current = phaseOn(phases, today);
  const next = phases.find((p) => p.starts_on > today) ?? null;
  const show = (p) => (p ? { id: p.id, device: p.device, starts_on: p.starts_on, ends_on: p.ends_on } : null);
  return json({
    stage, points_on: on, points, standing: standing(stage, points ?? 0),
    boost_now: on ? await boostNow(env, actor.id) : null,
    phase: show(current), next_phase: show(next),
  });
}

export const routes = [
  { method: 'GET', path: '/m/beta-hq/me', module: ID, allow: member, handler: me },
];
