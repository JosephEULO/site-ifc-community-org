// Maintenance write-pause (DEV-PROD-001 Phase 0 step 4). Set the Worker variable MAINTENANCE_MODE to "on" to make the
// community read-only while its data is copied: every change is refused with 503 "read_only_maintenance", reads keep
// working, sessions are not extended, and the scheduled jobs (emails, pushes, newsletter, guides, sign-up sync, daily
// upkeep) do not run. Any other value, or no value, changes nothing.
import { json } from './http.js';

export const MAINTENANCE_CODE = 'read_only_maintenance';
export const MAINTENANCE_MESSAGE = 'The Collective is read-only for a short while for maintenance. You can still look around; changes are paused. We’ll be back soon.';
const RETRY_AFTER_SECONDS = '900';

export function maintenanceOn(env) {
  return String(env?.MAINTENANCE_MODE ?? '').trim().toLowerCase() === 'on';
}

/** GET routes that change data: sign-in with Google, Facebook or Apple stores its state, and the callbacks make sessions. */
const WRITING_GETS = new Set(['/auth/google/start', '/auth/google/callback', '/auth/facebook/start', '/auth/facebook/callback', '/auth/apple/start']);

/** POST routes that only read, still answered during the pause: the media Worker's read check and video links (so
 *  pictures and videos keep loading), name and picture look-ups, invite previews and the talent search. */
const PAUSE_READS = new Set(['/media/can-read', '/media/video-link', '/members/find', '/members/by-ids', '/invites/preview', '/onboarding/invite-preview', '/talent/find']);

/** Whether a matched route changes data, and so is refused while MAINTENANCE_MODE is on. */
export function routeWrites(method, path) {
  if (method === 'GET' || method === 'HEAD') return WRITING_GETS.has(path);
  return !PAUSE_READS.has(path);
}

export function maintenanceResponse() {
  return json({ error: MAINTENANCE_CODE, errors: [MAINTENANCE_MESSAGE] }, 503, { 'Retry-After': RETRY_AFTER_SECONDS });
}

/** The public status the app reads on start: { read_only: true } while the pause is on. */
export function maintenanceStatus(env) {
  return json({ read_only: maintenanceOn(env), ...(maintenanceOn(env) ? { message: MAINTENANCE_MESSAGE } : {}) });
}
