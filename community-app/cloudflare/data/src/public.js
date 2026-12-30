// The data service's public door for kit modules (KIT-001). A module's worker/routes.js may use the data service only
// through this file (`import { ... } from '../../../cloudflare/data/src/public.js'`); scripts/modules/check-imports.mjs
// fails the build on any other import of src/. Keep it small: each export here is an API every module may rely on.
//
// A module's routes are mounted automatically (src/moduleRoutes.generated.js, `pnpm gen:modules`). Each route still names
// its module and its access rule, like every route (router.js), and the switch is checked before the handler runs
// (moduleGate.js): a kit module's missing switch row reads OFF.
export { json, readJson, nowIso, HttpError } from './http.js';
export { anyone, member, moderator, superAdmin } from './policies.js';
export { requireLevel, levelAccess, kitModuleOn } from './entitlements.js';
export { auditStatement } from './audit.js';

// Pilot program (docs/beta/BETA-PROGRAM.md; modules beta_hq, beta_to_test and beta_page): what the pages read and the
// one way they record To test points, so the ledger's rules (multipliers, the 20-a-day cap, once per item) stay in one place.
export { betaPointsOn, boostNow, toTestUsed, phases as pilotPhases } from './modules/betaPoints.js';
export {
  BETA_POINTS, BOOSTS, TO_TEST_DAILY_CAP, DEVICES, phaseOn, STEP_POINTS, BASE_STEPS, MONTH_CAPS, BONUS_EVERY, MAX_BONUS_STEPS, standing,
} from './modules/betaRules.js';
export { scorecardOn, totalOf as pilotPointsOf, recordToTestPoints, takeBackToTestPoints, recordPhaseCompletePoints } from './modules/builder.js';
export { pilotStageOf, FOUNDING_CUTOFF } from './modules/foundingMember.js';
// The casting set (CAST-001; modules casting_alerts and self_tape_upload): the shared notifications service (a notice, and
// with notifyStatements its phone or browser push right after it, as one batch-ready list) and the member level in force
// for a kit module, so a job can check a member it is not answering.
export { notifyStatement, notifyStatements } from './notify.js';
export { kitRule } from './entitlements.js';
// Whether a member may open a casting call, by the listing's own rules (an alert never points at a call they can't open).
// Loaded when first used, not at start: listings.js reaches the cron senders, which load the kit modules' jobs, which load this file.
export async function canSeeCallAs(env, actor, id) {
  return (await import('./modules/listings.js')).canSeeCallAs(env, actor, id);
}

// Pilot emails as drafts (module beta_emails, docs/beta/BETA-PROGRAM.md build step 9): its drafts are drawn in the same
// branded layout, signature and footer as every other email. Drawing only: nothing here sends.
export { brandedEmail, emailSignature, trimSlash, DEFAULT_SIGNATURE } from './emailLayout.js';
export { httpsUrl, signatureAreaOptions } from './emailSignatureArea.js';
