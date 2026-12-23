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
/** An urgent alert to every Super Admin: a notification, a push, and an email of fixed words. Never put a member's words in it. */
export { superAdminAlert } from './staffAlert.js';
/** Cloudflare's own AI only (free each day, doesn't train on what it's sent): the words, or null when it isn't connected or fails. */
export { askCloudflareAi, cloudflareAiReady } from './guideAi.js';
