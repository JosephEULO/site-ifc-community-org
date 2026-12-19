// Module switches enforced on the data service (R-001). Before, these eight modules were only hidden by the app when switched
// off (Admin > Modules); the API still answered. Now every route of theirs answers 404 module_off while its switch is off.
//
// Who still gets through: the team (moderators and the Super Admin), the same rule as moduleOpen() and the insert guards in
// community.js and projects.js, so the Admin screens and moderation keep working while a module is off. A Super Admin
// viewing the site as a member level is a member here. A missing switch row means on (moduleOn), so defaults don't change.
import { moduleOn, gateOf, gateOpen } from './modules.js';
import { json } from './http.js';
import { isKitModule, kitModuleOn } from './entitlements.js';

/** One literal read per switch, so the module-catalog test can see each one is read. */
const SWITCHES = {
  casting: (env) => moduleOn(env, 'casting'),
  discovery: (env) => moduleOn(env, 'discovery'),
  front_site: (env) => moduleOn(env, 'front_site'),
  jobs: (env) => moduleOn(env, 'jobs'),
  lounge_chat: (env) => moduleOn(env, 'lounge_chat'),
  polls: (env) => moduleOn(env, 'polls'),
  resources: (env) => moduleOn(env, 'resources'),
  talent: (env) => moduleOn(env, 'talent'),
};

/**
 * Listing routes declared under 'casting' that serve casting calls and jobs alike (applications, saved listings, my
 * postings, featuring). They stay open while either board is on; the handlers already keep each kind to its own switch.
 */
const CASTING_OR_JOBS = new Set(['/applications', '/applications/mine', '/applications/:id/status', '/listings/featured',
  '/saved-listings', '/saved-listings/toggle', '/my-postings']);

/**
 * Not gated:
 * - GET /front-site-settings: the public front site reads it. The Front site switch only hides the Admin panel and
 *   freezes the saved choices (its catalog description), so only the panel's save is refused, for everyone.
 * - GET /posts/:id/extra: every post's kind and title, read for any post, not a poll or a question.
 */
const OPEN = new Set(['GET /front-site-settings', 'GET /posts/:id/extra']);
/** Refused while off even for the team: the switch's whole point is that nobody changes these. */
const NO_TEAM_PASS = new Set(['PUT /admin/front-site-settings']);

/** The words the app shows, the same as the handlers' own guards used. */
const WORDS = {
  casting: 'Casting calls are switched off right now.', jobs: 'The job board is switched off right now.',
  talent: 'Actors & Crew is switched off right now.', polls: 'Polls and questions are switched off right now.',
  resources: 'The resource library is switched off right now.', lounge_chat: 'Lounge chat is switched off right now.',
  discovery: 'Discover is switched off right now.', front_site: 'The Front site panel is switched off right now.',
};
const GATE_WORDS = 'This feature is switched off right now.';
const SHARED_WORDS = 'Casting calls and the job board are switched off right now.';

const isTeam = (actor) => actor.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin');

/**
 * Whether a switch row exists, for SEEDED_OFF. A row that exists is remembered in this isolate for ROW_TTL_MS, so these
 * modules' requests don't each read it; a missing row is never remembered, so the first request after the migration
 * runs sees the new row at once. (Rows are not deleted; if one were, this isolate would notice within ROW_TTL_MS.)
 */
const ROW_TTL_MS = 60_000;
const rowsSeen = new WeakMap(); // env.DB -> Map(id -> time seen)
async function switchRowExists(env, id) {
  let seen = rowsSeen.get(env.DB);
  if (!seen) { seen = new Map(); rowsSeen.set(env.DB, seen); }
  const at = seen.get(id);
  if (at !== undefined && Date.now() - at < ROW_TTL_MS) return true;
  const exists = Boolean(await env.DB.prepare('select 1 from community_modules where id = ?1').bind(id).first());
  if (exists) seen.set(id, Date.now()); else seen.delete(id);
  return exists;
}

/** The 404 to send when the route's module is switched off for this person, or null to carry on. */
export async function moduleOffResponse(env, route, actor) {
  // Kit modules (modules/<id>/, KIT-001): a missing switch row reads OFF, and the parent must be on too. Only their own
  // routes come here, so the existing routes make no extra query.
  if (isKitModule(route.module)) {
    if (isTeam(actor) || (await kitModuleOn(env, route.module))) return null;
    return json({ error: 'module_off', errors: [GATE_WORDS] }, 404);
  }
  const check = SWITCHES[route.module];
  const key = `${route.method} ${route.path}`;
  // A module seeded off by a migration numbered 0053 or later, with no switch row at all: the Worker is newer than the database
  // (deployed before the migration that seeds the row and makes its tables). Closed for everyone, the team too, so no
  // handler reads a table that isn't there yet. Once the row exists (even off) the module's own rules apply as before.
  if (SEEDED_OFF.has(route.module) && !(await switchRowExists(env, route.module))) {
    return json({ error: 'module_off', errors: [GATE_WORDS] }, 404);
  }
  // Nested switches: a feature's routes (Member location, Engagement Tracker...) close while the module it folds under is
  // off, for everyone but the team, whatever the feature's own switch says. Its own setting is kept for when the gate opens.
  if (!check && gateOf(route.module) && !isTeam(actor) && !(await gateOpen(env, route.module))) {
    return json({ error: 'module_off', errors: [GATE_WORDS] }, 404);
  }
  if (!check || OPEN.has(key)) return null;
  if (isTeam(actor) && !NO_TEAM_PASS.has(key)) return null;
  const on = CASTING_OR_JOBS.has(route.path)
    ? (await Promise.all([SWITCHES.casting(env), SWITCHES.jobs(env)])).some(Boolean)
    : await check(env);
  if (on) return null;
  const words = CASTING_OR_JOBS.has(route.path) ? SHARED_WORDS : WORDS[route.module];
  return json({ error: 'module_off', errors: [words] }, 404);
}

/** Off-to-start modules whose migration (numbered 0053 or later) seeds the switch row and adds their tables or columns. */
export const SEEDED_OFF = new Set(['code_of_conduct', 'profile_required', 'bug_report_v2', 'feature_suggestions', 'beta_builder_scorecard',
  'guided_tour', 'link_hints', 'account_hibernation', 'beta_points', 'collective_plus', 'invite_only_join', 'front_door_v2', 'email_tracking', 'admin_card_v2']);

/** The modules this file gates (for tests). */
export const GATED_MODULES = Object.keys(SWITCHES);
