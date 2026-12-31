// The public pilot program page (beta_page; PILOT-HQ-001; docs/beta/BETA-PROGRAM.md build step 7). Mounted by
// `pnpm gen:modules`. The switch is checked before the handler runs (moduleGate.js, a missing row reads OFF). Anyone may
// read it, signed in or not: it holds only the program's public rules and dates, nothing about any member.
import {
  BASE_STEPS, BETA_POINTS, BONUS_EVERY, BOOSTS, FOUNDING_CUTOFF, MAX_BONUS_STEPS, MONTH_CAPS, STEP_POINTS, TO_TEST_DAILY_CAP, anyone, json, nowIso, phaseOn,
  pilotPhases, requireLevel,
} from '../../../cloudflare/data/src/public.js';

const ID = 'beta_page';

/** GET /m/beta-page/info (anyone): the phases and their dates, the points, multipliers and steps, and the Founding cutoff. */
async function info({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const phases = await pilotPhases(env);
  return json({
    phases: phases.map((p) => ({ id: p.id, device: p.device, starts_on: p.starts_on, ends_on: p.ends_on })),
    current_phase: phaseOn(phases, nowIso().slice(0, 10))?.id ?? null,
    founding_cutoff: FOUNDING_CUTOFF,
    points: BETA_POINTS, boosts: BOOSTS, to_test_daily_cap: TO_TEST_DAILY_CAP,
    steps: { points: STEP_POINTS, base: BASE_STEPS, caps: MONTH_CAPS, bonus_every: BONUS_EVERY, max_bonus: MAX_BONUS_STEPS },
  });
}

export const routes = [
  { method: 'GET', path: '/m/beta-page/info', module: ID, allow: anyone, handler: info },
];
