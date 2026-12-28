// Who starts, or finishes, at the main site (owner, Dec 25, 2026; migrations/0083_signin_to_front_site.sql). Two switches,
// both features of onboarding and off to start:
//
//   signin_to_front_site: "if they try to sign in with Google ... and they're not in the membership, they should get
//     redirected to the front site where they start that process"; "Everyone else: no account. they should immediately
//     start the onboarding workflow on the front site." Someone with no account and no live invite gets the reason
//     "front_site", and the app takes them straight into the main site's sign-up.
//   finish_signup_first: "People you invited: ... have them complete the onboarding workflow thats on the front site."
//     Someone the Super Admin invited whose main site sign-up is missing the photo, the profile or the Kindness Code gets
//     the reason "finish_signup": no account is made (or, for someone added in Admin, the first sign-in waits) until it is
//     done there. Whoever has done it all never repeats it. Their card then fills their profile as they join.
//
// Off, every answer is exactly what it was.
//
// Privacy: a reason is only ever added after the person proved the address is theirs (the emailed code, or Google,
// Facebook or Apple saying so), so nobody can type someone else's address to learn whether it was invited.
import { gateOpen } from '../modules.js';
import { hasLiveInvite } from './inviteOnlyJoin.js';
import { frontRead } from './frontSiteSync.js';
import { PHOTO_KEY } from './frontDoorV2.js';

/** The reasons the app reads: this person starts at the main site, or finishes there. */
export const FRONT_SITE = 'front_site';
export const FINISH_SIGNUP = 'finish_signup';

/** The switches: on only when the row says so (they start off; a missing row reads as off), and while Onboarding is on. */
export async function signinFrontSiteOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'signin_to_front_site'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'signin_to_front_site'));
}
export async function finishSignupFirstOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'finish_signup_first'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'finish_signup_first'));
}

const said = (v) => typeof v === 'string' && v.trim() !== '';

/** The addresses this person's sign-up may be under: theirs, and the one their card arrived with if the card was edited. */
async function signupEmails(env, email) {
  const card = await env.DB.prepare('select * from onboarding_signups where email = ?1').bind(email).first();
  return { card, emails: [...new Set([email, String(card?.website_email ?? '').toLowerCase()].filter(Boolean))] };
}

/**
 * Whether the main site's sign-up is still missing something for this address: a name, a role and a place, a photo, and the
 * Kindness Code. Read live from the main site's database, since the 10-minute copy takes each card once. When that database
 * isn't bound here or can't be read, the answer is false: nobody he invited is stopped by a hiccup, and the community's own
 * Kindness Code and profile steps still come first.
 */
export async function signupUnfinished(env, address) {
  if (!env.FRONT_DB) return false;
  const email = String(address).toLowerCase();
  try {
    const { card, emails } = await signupEmails(env, email);
    const front = frontRead(env.FRONT_DB);
    const marks = emails.map((_, i) => '?' + (i + 1)).join(', ');
    const { results: rows } = await front.prepare(`select * from onboarding_signups where lower(email) in (${marks})`).bind(...emails).all();
    const photo = rows.some((r) => PHOTO_KEY.test(r.photo_key ?? '')) || PHOTO_KEY.test(card?.photo_key ?? '');
    const profile = rows.some((r) => said(r.first_name) && said(r.last_name) && said(r.role) && (said(r.city) || said(r.place_label)));
    if (!photo || !profile) return true;
    return !(await front.prepare(`select 1 as yes from signup_kindness_code where lower(email) in (${marks})`).bind(...emails).first());
  } catch (e) {
    console.error('main site sign-up not checked', { error: e?.name ?? 'Error' });
    return false;
  }
}

/** Puts the reason on a refusal about a proven address, when a switch has one for this person. */
export async function withFrontSiteReason(env, error, email) {
  const [start, finish] = [await signinFrontSiteOn(env), await finishSignupFirstOn(env)];
  if (!start && !finish) return error;
  if (!(await hasLiveInvite(env, email))) { if (start) error.reason = FRONT_SITE; }
  else if (finish && (await signupUnfinished(env, email))) error.reason = FINISH_SIGNUP;
  return error;
}

/**
 * Someone the Super Admin added in Admin, Members ("Add a member" makes the account and emails a link that signs them in)
 * who has neither opened that link nor signed in. Staff are left out.
 */
export async function addedNeverSignedIn(env, profileId) {
  return Boolean(await env.DB.prepare(`select 1 from profiles p join member_invites i on i.profile_id = p.id and i.accepted_at is null where p.id = ?1
    and p.platform_role = 'member' and not exists (select 1 from auth_identities a where a.profile_id = p.id)
    and not exists (select 1 from passkeys k where k.profile_id = p.id)`).bind(profileId).first());
}

/** The address fragment for Google, Facebook and Apple coming back refused. */
export const refusedFragment = (e) => 'ifc_error=' + e.code + (e.reason ? '&ifc_reason=' + e.reason : '');

/** A refused Join by Google, Facebook or Apple goes back to the app only when there is a reason to act on (see above). */
export const inviteOnlyGoesBack = (e) => e.code === 'invite_only' && Boolean(e.reason);
