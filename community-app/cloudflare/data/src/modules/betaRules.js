// Beta points rules (owner, Dec 2026; docs/beta/BETA-PROGRAM.md; switch beta_points). Plain data and functions with no
// database, so every rule can be checked on its own. betaPoints.js and builder.js apply them to the ledger.
//
// Testing earns Beta points, and Beta points are what membership rewards are counted from. Community activity
// (posts, comments, events) and upvotes are kept as community points: recognition only, never membership.

/** Beta points per confirmed action, before any multiplier (approved by the owner, Dec 2026). */
export const BETA_POINTS = Object.freeze({
  bug_minor: 5, // a confirmed bug the team rates minor
  bug_major: 10, // ... major
  bug_critical: 20, // ... critical or a security problem
  helpful: 3, // clear steps, a screenshot or a video that let the team reproduce it (the team's tick)
  bug_duplicate: 1, // a report of a bug someone else reported first
  fix_checked: 2, // "Works for me" on a fixed bug
  idea_accepted: 5, // an idea the team accepts (Planned, Building or Done)
  idea_shipped: 5, // ... and ships (Done), on top
  to_test_done: 2, // a To test item finished on one device (works, or a problem found)
  to_test_untested: 2, // ... that nobody had tested yet, on top
  phase_complete: 10, // every To test item in a phase finished on one device
});

/** Reasons that count as community points (recognition only), never Beta points. */
export const COMMUNITY_REASONS = Object.freeze(['post', 'helping', 'best_answer', 'event_going', 'event_attended', 'upvote']);
/** To test points count up to this many a day (UTC), multipliers included. */
export const TO_TEST_DAILY_CAP = 20;
export const TO_TEST_REASONS = Object.freeze(['to_test_done', 'to_test_untested']);

/** Multipliers raise points, never months. Only the highest applies; on a tie, the first listed here. */
export const BOOSTS = Object.freeze({ phase_focus: 2, bug_bash: 2, release_candidate: 2, streak: 1.5 });
/** The actions a multiplier can raise: testing. Duplicates, ideas, finishing a phase and adjustments are never raised. */
export const BOOSTABLE = Object.freeze(['bug_minor', 'bug_major', 'bug_critical', 'helpful', 'fix_checked', 'to_test_done', 'to_test_untested']);

export const DEVICES = Object.freeze(['desktop', 'tablet', 'mobile']);
export const BUG_LEVELS = Object.freeze(['minor', 'major', 'critical']);

/**
 * The kind of device from what a member typed ("iPhone 15", "Windows laptop"). Tablets are checked before phones, as
 * "Android tablet" is a tablet. Null when it can't be told.
 */
export function deviceClass(text) {
  const t = String(text ?? '').toLowerCase();
  if (!t.trim()) return null;
  if (/\b(ipad|tablet|galaxy tab|surface go|kindle|fire hd)\b/.test(t)) return 'tablet';
  if (/\b(phone|iphone|android|mobile|pixel|galaxy|smartphone)\b/.test(t)) return 'mobile';
  if (/\b(desktop|computer|laptop|macbook|imac|mac|windows|pc|linux|chromebook|chrome|firefox|safari|edge)\b/.test(t)) return 'desktop';
  return null;
}

/** The bug level when the team doesn't set one: the member's own answer (Minor, Annoying, Blocks me). Critical is the team's call only. */
export function defaultLevel(severity) {
  return severity === 'annoying' || severity === 'blocks_me' ? 'major' : 'minor';
}

/** The phase a day (YYYY-MM-DD) falls in, or null between and outside phases. */
export function phaseOn(phases, day) {
  return phases.find((p) => p.starts_on <= day && day <= p.ends_on) ?? null;
}

const DAY = 86400000;
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);

/**
 * True when the member tested in every full week of the phase so far: weeks run seven days from the phase's first day,
 * at least one has to be over, and each has to hold a day in activeDays (a Set of YYYY-MM-DD). The week now under way
 * doesn't count against them.
 */
export function streakHolds(phase, day, activeDays) {
  if (!phase) return false;
  const weeks = Math.floor((dayMs(day) - dayMs(phase.starts_on)) / (7 * DAY));
  if (weeks < 1) return false;
  for (let w = 0; w < weeks; w += 1) {
    let tested = false;
    for (let d = 0; d < 7 && !tested; d += 1) tested = activeDays.has(new Date(dayMs(phase.starts_on) + (w * 7 + d) * DAY).toISOString().slice(0, 10));
    if (!tested) return false;
  }
  return true;
}

/**
 * The multiplier for one action: { boost, factor }, or { boost: null, factor: 1 }. reason must be boostable. phase is
 * the phase the action happened in; device is the kind of device it was on (null if unknown); inBugBash and streak say
 * whether a bug bash was running and whether the member's streak holds.
 */
export function bestBoost({ reason, phase, device, inBugBash = false, streak = false }) {
  if (!BOOSTABLE.includes(reason)) return { boost: null, factor: 1 };
  const applies = {
    phase_focus: Boolean(phase?.device && device && phase.device === device),
    bug_bash: inBugBash,
    release_candidate: phase?.id === 'release_candidate',
    streak,
  };
  let best = { boost: null, factor: 1 };
  for (const [boost, factor] of Object.entries(BOOSTS)) if (applies[boost] && factor > best.factor) best = { boost, factor };
  return best;
}

/** Points after a multiplier, rounded to a whole number (a ×1.5 on 5 is 8). */
export const boosted = (base, factor) => Math.round(base * factor);

/** How many To test points still fit today, given the ones already counted. */
export const toTestRoom = (usedToday) => Math.max(0, TO_TEST_DAILY_CAP - usedToday);

// The steps to free months of Collective+ (owner-approved, docs/beta/BETA-PROGRAM.md "Collective+ steps" and "Effort
// bonus"). What Pilot HQ › My scorecard and the /beta page show; the months themselves are given by the rewards engine
// (beta_rewards, REWARDS-001), and only once the team approves them.

/** Beta points for each step. Founding Members have all 12; Pilot Members stop at step 6. */
export const STEP_POINTS = Object.freeze([25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700]);
export const BASE_STEPS = Object.freeze({ founding: 12, pilot: 6 });
/** The most months in all, effort bonus included: 18 for Founding Members, 12 for Pilot Members. */
export const MONTH_CAPS = Object.freeze({ founding: 18, pilot: 12 });
/** Bonus steps: one every 100 points past the last base step, up to 4. */
export const BONUS_EVERY = 100;
export const MAX_BONUS_STEPS = 4;

/**
 * Where a member stands at a points total: the steps on their stage's track (base steps, then the bonus steps), how many
 * they have reached, the next one and the points to it, and the months those steps are worth (never past the cap). The
 * "every phase" and "Tester of the Phase" months are decided later and aren't counted here.
 */
export function standing(stage, points) {
  const base = BASE_STEPS[stage] ?? BASE_STEPS.pilot;
  const last = STEP_POINTS[base - 1];
  const steps = [
    ...STEP_POINTS.slice(0, base).map((p, i) => ({ step: i + 1, kind: 'step', points: p })),
    ...Array.from({ length: MAX_BONUS_STEPS }, (_, i) => ({ step: base + i + 1, kind: 'bonus', points: last + BONUS_EVERY * (i + 1) })),
  ].map((s) => ({ ...s, months: 1, reached: points >= s.points }));
  const reached = steps.filter((s) => s.reached).length;
  const next = steps.find((s) => !s.reached) ?? null;
  const cap = MONTH_CAPS[stage] ?? MONTH_CAPS.pilot;
  return {
    stage: stage === 'founding' ? 'founding' : 'pilot', base_steps: base, cap, steps,
    step: reached, next_step: next?.step ?? null, next_kind: next?.kind ?? null, next_points: next?.points ?? null,
    to_next: next ? next.points - points : 0,
    months: Math.min(cap, reached),
  };
}
