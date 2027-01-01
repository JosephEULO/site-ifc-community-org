// The community data Worker: the only thing that can reach the D1 database. Phase 0 skeleton.
import { createRouter } from './router.js';
import { resolveActor, applyViewAs } from './actor.js';
import { guardOutbound } from './outbound.js';
import { json, corsHeadersFor, HttpError } from './http.js';
import { coreRoutes } from './modules/core.js';
import { onboardingRoutes } from './modules/onboarding.js';
import { onboardingCardRoutes } from './modules/onboardingCards.js';
import { signupApprovalRoutes } from './modules/signupApproval.js';
import { invitationCardRoutes } from './modules/invitationCard.js';
import { signupCardEditRoutes } from './modules/signupCardEdit.js';
import { emailSendControlRoutes } from './modules/emailSendControls.js';
import { emailSentCopyRoutes } from './modules/emailSentCopy.js';
import { frontDoorRoutes } from './modules/frontDoorV2.js';
import { emailTrackingRoutes } from './modules/emailTracking.js';
import { newsletterSubscriberRoutes } from './modules/newsletterSubscribers.js';
import { frontSiteRoutes } from './modules/frontSite.js';
import { inviteFrontSignupRoutes } from './modules/inviteFrontSignup.js';
import { authRoutes } from './modules/auth.js';
import { tryPageRoutes } from './modules/tryPage.js';
import { signinMoreRoutes } from './modules/signinMore.js';
import { signinLinkRoutes } from './modules/signinLink.js';
import { appRefusal } from './apps.js';
import { memberRoutes } from './modules/members.js';
import { contentRoutes } from './modules/content.js';
import { labRoutes } from './modules/lab.js';
import { spaceRoutes } from './modules/spaces.js';
import { peopleRoutes } from './modules/people.js';
import { chatRoutes } from './modules/chat.js';
import { supportRoutes } from './modules/support.js';
import { adminRoutes } from './modules/admin.js';
import { operationsRoutes } from './modules/operations.js';
import { servicesRoutes } from './modules/services.js';
import { eventRoutes } from './modules/events.js';
import { communityRoutes } from './modules/community.js';
import { resourceRoutes } from './modules/resources.js';
import { projectRoutes } from './modules/projects.js';
import { projectDetailRoutes } from './modules/projectDetails.js';
import { listingRoutes } from './modules/listings.js';
import { auditionRoutes } from './modules/auditions.js';
import { filmRoutes } from './modules/films.js';
import { roughCutEventRoutes } from './modules/roughCutEvents.js';
import { roomFeatureRoutes } from './modules/roomFeatures.js';
import { engagementRoutes } from './modules/engagement.js';
import { chapterRoutes } from './modules/chapters.js';
import { chapterRoleRoutes } from './modules/chapterRoles.js';
import { chapterWallRoutes } from './modules/chapterWall.js';
import { profileBannerRoutes } from './modules/profileBanner.js';
import { chapterElectionRoutes } from './modules/chapterElections.js';
import { chapterLocalRoutes } from './modules/chapterLocal.js';
import { chapterChallengeRoutes } from './modules/chapterChallenges.js';
import { chapterMeetupRoutes } from './modules/chapterMeetups.js';
import { crewRoutes } from './modules/crews.js';
import { challengeRoutes } from './modules/challenges.js';
import { liveRoutes } from './modules/live.js';
import { messengerCallRoutes } from './modules/messengerCalls.js';
import { outreachRoutes } from './modules/outreach.js';
import { extrasRoutes } from './modules/extras.js';
import { badgeRoutes } from './modules/badges.js';
import { foundingMemberRoutes } from './modules/foundingMember.js';
import { conductRoutes } from './modules/conduct.js';
import { memberLevelRoutes } from './modules/memberLevels.js';
import { feedbackRoutes } from './modules/feedback.js';
import { feedbackCardRoutes } from './modules/feedbackCard.js';
import { builderRoutes } from './modules/builder.js';
import { betaRewardsRoutes } from './modules/betaRewards.js';
import { betaPointsRoutes } from './modules/betaPoints.js';
import { collectivePlusRoutes } from './modules/collectivePlus.js';
import { teenRoutes } from './modules/teen.js';
import { teenPlaceRoutes } from './modules/teenPlaces.js';
import { tourRoutes } from './modules/tour.js';
import { memberThemeRoutes } from './modules/memberThemes.js';
import { hibernationRoutes } from './modules/hibernation.js';
import { memberActionRoutes } from './modules/memberActions.js';
import { memberActivityPageRoutes } from './modules/memberActivityPage.js';
import { greenRoomRoutes } from './modules/greenRooms.js';
import { guideRoutes } from './modules/guides.js';
import { aiFailoverRoutes } from './modules/aiFailover.js';
import { translateRoutes } from './modules/translate.js';
import { mediaRoutes } from './modules/media.js';
import { tmdbRoutes } from './modules/tmdb.js';
import { billingRoutes } from './modules/billing.js';
import { statsRoutes } from './modules/stats.js';
import { overviewRoutes } from './modules/overview.js';
import { senderRoutes, runScheduled } from './modules/senders.js';
import { legalRoutes } from './modules/legal.js';
import { handlePresence, PresenceRoom } from './presence.js';
import { maintenanceOn, routeWrites, maintenanceResponse, maintenanceStatus } from './maintenance.js';
import { moduleOffResponse } from './moduleGate.js';
import { KIT_ROUTES } from './moduleRoutes.generated.js';
import { greenRoomTarget, auditGreenRoomAction } from './greenRoomAudit.js';

export { PresenceRoom };

/** POST routes that only read, allowed while a Super Admin views the site as a member level. Signing out works too.
 *  /members/by-ids loads names and pictures by id (post authors, Room moderators, project owners, event guests); the two
 *  invite previews only look an invite up. Each answers as the viewed member would see it. */
const VIEW_AS_READS = new Set(['/media/can-read', '/media/video-link', '/members/find', '/members/by-ids', '/invites/preview', '/onboarding/invite-preview', '/talent/find', '/translate', '/auth/sign-out']);
/**
 * Kit modules' routes (modules/<id>/worker/routes.js, mounted by `pnpm gen:modules`). Each route must name its own module:
 * a module can't answer under another's switch.
 */
function kitRoutes(samples) {
  return KIT_ROUTES.filter((k) => k.sample === samples).flatMap((k) => k.routes.map((r) => {
    if (r.module !== k.module) throw new Error(`Route ${r.method} ${r.path} in modules/${k.module} names module ${r.module}`);
    return r;
  }));
}
export const router = createRouter([...coreRoutes, ...authRoutes, ...signinMoreRoutes, ...signinLinkRoutes, ...tryPageRoutes, ...onboardingRoutes, ...onboardingCardRoutes, ...signupApprovalRoutes, ...invitationCardRoutes, ...emailSendControlRoutes, ...emailSentCopyRoutes, ...signupCardEditRoutes, ...frontDoorRoutes, ...emailTrackingRoutes, ...frontSiteRoutes, ...inviteFrontSignupRoutes, ...memberRoutes, ...profileBannerRoutes, ...contentRoutes, ...labRoutes, ...spaceRoutes, ...greenRoomRoutes, ...roomFeatureRoutes, ...peopleRoutes, ...chatRoutes, ...messengerCallRoutes, ...supportRoutes, ...adminRoutes, ...operationsRoutes, ...servicesRoutes, ...eventRoutes, ...engagementRoutes, ...chapterRoutes, ...chapterRoleRoutes, ...chapterWallRoutes, ...chapterElectionRoutes, ...chapterLocalRoutes, ...chapterChallengeRoutes, ...chapterMeetupRoutes, ...crewRoutes, ...communityRoutes, ...resourceRoutes, ...projectRoutes, ...projectDetailRoutes, ...listingRoutes, ...auditionRoutes, ...filmRoutes, ...roughCutEventRoutes, ...challengeRoutes, ...liveRoutes, ...outreachRoutes, ...newsletterSubscriberRoutes, ...extrasRoutes, ...badgeRoutes, ...foundingMemberRoutes, ...conductRoutes, ...feedbackRoutes, ...feedbackCardRoutes, ...builderRoutes, ...betaPointsRoutes, ...collectivePlusRoutes, ...teenRoutes, ...teenPlaceRoutes, ...tourRoutes, ...hibernationRoutes, ...guideRoutes, ...aiFailoverRoutes, ...translateRoutes, ...mediaRoutes, ...tmdbRoutes, ...billingRoutes, ...statsRoutes, ...overviewRoutes, ...senderRoutes, ...betaRewardsRoutes, ...legalRoutes, ...kitRoutes(false), ...memberActionRoutes, ...memberThemeRoutes, ...memberActivityPageRoutes, ...memberLevelRoutes]);
/** Test-only sample modules (modules/_*), answered only while the Worker has KIT_SAMPLES = "on"; no deployed Worker sets it. */
export const sampleRouter = createRouter(kitRoutes(true));

export default {
  // The scheduled jobs (piece 11): emails, the newsletter and pushes every minute, guide jobs every 10 minutes, the daily
  // upkeep once a day. Each run is one of wrangler.jsonc's crons.
  // While MAINTENANCE_MODE is on (the write-pause), no job runs: they all write to D1 or send emails and pushes.
  async scheduled(event, rawEnv, ctx) {
    const env = guardOutbound(rawEnv); // rehearsal (OUTBOUND off): no sending credential reaches any job
    if (maintenanceOn(env)) { console.log(`maintenance: skipped scheduled jobs for ${event.cron}`); return; }
    ctx.waitUntil(runScheduled(env, event.cron));
  },
  async fetch(request, rawEnv, ctx) {
    const env = guardOutbound(rawEnv); // rehearsal (OUTBOUND off): no sending credential reaches any route
    const cors = await corsHeadersFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    // A satellite app switched off in Admin > Modules (src/apps.js): its calls are refused, readable by the site.
    const appOff = await appRefusal(env, request, url);
    if (appOff) { for (const [k, v] of Object.entries(cors)) appOff.headers.set(k, v); return appOff; }
    const paused = maintenanceOn(env);
    // Read by the app on start, so it can say the Collective is read-only before anyone tries a change.
    if (url.pathname === '/maintenance' && request.method === 'GET') {
      const res = maintenanceStatus(env); for (const [k, v] of Object.entries(cors)) res.headers.set(k, v); return res;
    }
    // Who's online is a WebSocket handed to the presence Durable Object; it isn't a JSON route.
    if (url.pathname === '/presence' && request.method === 'GET') return handlePresence(request, env);
    let found = router.match(request.method, url.pathname);
    if (!found.route && !found.badPath && env.KIT_SAMPLES === 'on') {
      const s = sampleRouter.match(request.method, url.pathname);
      found = s.route || s.badPath ? s : { ...found, pathFound: found.pathFound || s.pathFound };
    }
    const { route, params, pathFound, badPath } = found;
    const send = (res) => { for (const [k, v] of Object.entries(cors)) res.headers.set(k, v); return res; };
    if (badPath) return send(json({ error: 'bad_path' }, 400));
    if (!route) return send(json({ error: pathFound ? 'method_not_allowed' : 'not_found' }, pathFound ? 405 : 404));
    // The write-pause: every change is refused before anything is read or written; sessions aren't extended either.
    if (paused && routeWrites(request.method, route.path)) return send(maintenanceResponse());
    try {
      const actor = await applyViewAs(request, env, await resolveActor(request, env, { extend: !paused }));
      // Viewing as a member level is look-only: every change is refused, except a few questions that only read.
      if (actor.viewAs && request.method !== 'GET' && !VIEW_AS_READS.has(route.path)) {
        return send(json({ error: 'viewing_as', errors: [actor.viewAs === 'visitor' ? "You're viewing the site as a visitor. Exit View as to make changes." : actor.viewAsRole ? "You're viewing the site as a role. Exit View as to make changes." : "You're viewing the site as a member. Exit View as to make changes."] }, 403));
      }
      // A switched-off module answers 404 module_off (moduleGate.js); the team still gets through where the Admin screens need it.
      const off = await moduleOffResponse(env, route, actor);
      if (off) return send(off);
      if (!route.allow(actor)) {
        // Audit M3: the token's session has ended (idle, or past SESSION_MAX_DAYS). The app asks the member to sign in again.
        if (actor.sessionExpired) return send(json({ error: 'session_expired', errors: ['For your security, you were signed out. Sign in again to pick up where you left off.'] }, 401));
        return send(json({ error: actor.signedIn ? 'forbidden' : 'sign_in_needed' }, actor.signedIn ? 403 : 401));
      }
      // R-003: a Super Admin's write inside a Green Room they don't host is audited (greenRoomAudit.js). The room is found
      // before the handler runs, and the line written only when the write succeeded.
      const greenRoom = await greenRoomTarget(env, actor, route, params, request);
      const res = await route.handler({ request, env, url, params, actor, later: (p) => ctx?.waitUntil?.(p) });
      if (greenRoom && res.status < 300) await auditGreenRoomAction(env, actor, greenRoom, route, request);
      return send(res);
    } catch (e) {
      if (e instanceof HttpError) return send(json({ error: e.code, ...(e.reason ? { reason: e.reason } : {}), ...(e.until ? { until: e.until } : {}) }, e.status));
      console.error(e);
      return send(json({ error: 'server_error' }, 500));
    }
  },
};
