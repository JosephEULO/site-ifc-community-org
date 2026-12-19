// Required profile (switch profile_required; migrations/0054_profile_required.sql). While it's on, four of the five
// profile setup steps are required: the photo, name and place ("basics"), roles and bio. The cover stays optional. Setup
// refuses to skip a required step (members.js saveOnboardingStep), and the app sends members, new and existing, who are
// missing any of them to finish (src/features/welcome/WelcomeGate.tsx). Nothing is stored: the profile's own fields
// decide, so a member who filled them in on their profile page counts as done. The switch starts off; a missing row reads
// as off.
import { gateOpen } from '../modules.js';

export const REQUIRED_STEPS = ['photo', 'basics', 'roles', 'bio'];

/** The switch: on only when its row says so. */
export async function profileRequiredOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'profile_required'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'profile_required'));
}

/**
 * SQL that is true when the profile row `p` has every required part: a photo, a name, a place, at least one role and a
 * bio. Used by the Super Admin's welcome funnel (counts only).
 */
export const PROFILE_COMPLETE_SQL = `(json_extract(p.avatar, '$.src') is not null and json_extract(p.avatar, '$.src') <> ''
  and trim(coalesce(p.display_name, '')) <> '' and trim(coalesce(p.location, '')) <> ''
  and exists (select 1 from profile_roles r where r.profile_id = p.id) and trim(coalesce(p.bio, '')) <> '')`;
