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

// Pilot emails as drafts (module beta_emails, docs/beta/BETA-PROGRAM.md build step 9): its drafts are drawn in the same
// branded layout, signature and footer as every other email. Drawing only: nothing here sends.
export { brandedEmail, emailSignature, trimSlash, DEFAULT_SIGNATURE } from './emailLayout.js';
export { httpsUrl, signatureAreaOptions } from './emailSignatureArea.js';

// Emails a kit module draws itself (src/moduleEmail.js): queued in the site's email outbox, sent like any other, and only
// while the switches they name are on; `once` keeps a person from getting the same one twice. First used by beta_email_send.
export { queueModuleEmails, moduleEmailCounts, moduleEmailRecipients } from './moduleEmail.js';
export { isFoundingMember } from './modules/foundingMember.js';
// Who no longer wants our emails (unsubscribed or marked one as spam), and recording an unsubscribe from a module's own
// one-click link, so every later send skips that address (src/modules/emailTracking.js).
export { optedOutAddresses, recordUnsubscribe } from './modules/emailTracking.js';
export { stillWanted } from './moduleEmail.js';
// Rewards engine (beta_rewards, REWARDS-001) for the Pilot desk (modules/beta_admin): the Tester of the Phase month and
// the months waiting for approval. Approve, decline and reverse stay at /admin/builder/rewards/:id (builder.js, betaRewards.js).
export { betaRewardsOn, giveTesterOfPhase, withdrawTesterOfPhase, pendingRewards, phaseTesters } from './modules/betaRewards.js';
// The blended member banner (profile_banner_blend, BANNER-001): a member's connections and laurels under the site's own
// rules for who sees whom and which films (src/modules/bannerBlend.js).
export { shownProfile, profileConnections, profileLaurels } from './modules/bannerBlend.js';
// Photos on a profile (profile_photos, PHOTOS-001): who sees which photo, the same rule the media service uses for the
// files, putting an upload on a profile, and removing a photo's files for good (src/modules/profilePhotos.js).
export { photosSeenBy, photoSeenBy, photoFileStored, deletePhotoFiles, placePhoto } from './modules/profilePhotos.js';
/** An urgent alert to every Super Admin: a notification, a push, and an email of fixed words. Never put a member's words in it. */
export { superAdminAlert } from './staffAlert.js';
/** Cloudflare's own AI only (free each day, doesn't train on what it's sent): the words, or null when it isn't connected or fails. */
export { askCloudflareAi, cloudflareAiReady } from './guideAi.js';
