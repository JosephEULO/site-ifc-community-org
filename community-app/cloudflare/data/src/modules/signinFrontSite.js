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
// A third, approve_after_signup, adds the Super Admin's OK between the two (signupApproval.js).
//
// Off, every answer is exactly what it was.
//
// Privacy: a reason is only ever added after the person proved the address is theirs (the emailed code, or Google,
// Facebook or Apple saying so), so nobody can type someone else's address to learn whether it was invited.
import { gateOpen } from '../modules.js';
import { hasLiveInvite } from './inviteOnlyJoin.js';
import { frontRead } from './frontSiteSync.js';
import { PHOTO_KEY } from './frontDoorV2.js';
import { waitsForApproval } from './signupApproval.js';

/** The reasons the app reads: this person starts at the main site, finishes there, or waits for the Super Admin's OK. */
export const FRONT_SITE = 'front_site';
/** The same as FRONT_SITE, but the app only offers the main site (someone using Apple's Hide My Email). */
export const FRONT_SITE_ASK = 'front_site_ask';
export const FINISH_SIGNUP = 'finish_signup';
export const AWAITING_APPROVAL = 'awaiting_approval';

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

/**
 * How far the main site's sign-up is for each of these cards ({ email, website_email, photo_key }): a Map by email of
 * { state, front }. 'done' has a name, a role and a place, a photo, and the Kindness Code; 'unfinished' misses something;
 * 'unknown' means the main site's database isn't bound here or can't be read. front is their row there, when there is one.
 * A person's sign-up may be under their address or the one their card arrived with (a card the Super Admin edited). Read live
 * from the main site's database, since the 10-minute copy takes each card once. Two reads, however many cards.
 */
export async function signupStates(env, cards) {
  const all = (state) => new Map(cards.map((c) => [c.email, { state, front: null }]));
  if (!cards.length || !env.FRONT_DB) return all('unknown');
  const addresses = (c) => [...new Set([c.email, c.website_email].map((e) => String(e ?? '').toLowerCase()).filter(Boolean))];
  const list = JSON.stringify([...new Set(cards.flatMap(addresses))]);
  try {
    const front = frontRead(env.FRONT_DB);
    const rows = Map.groupBy((await front.prepare('select * from onboarding_signups where lower(email) in (select value from json_each(?1))').bind(list).all()).results, (r) => r.email.toLowerCase());
    const agreed = new Set((await front.prepare('select lower(email) as mail from signup_kindness_code where lower(email) in (select value from json_each(?1))').bind(list).all()).results.map((r) => r.mail));
    return new Map(cards.map((c) => {
      const at = addresses(c);
      const mine = at.flatMap((e) => rows.get(e) ?? []);
      const photo = [...mine, c].some((r) => PHOTO_KEY.test(r.photo_key ?? ''));
      const profile = mine.some((r) => said(r.first_name) && said(r.last_name) && said(r.role) && (said(r.city) || said(r.place_label)));
      return [c.email, { state: photo && profile && at.some((e) => agreed.has(e)) ? 'done' : 'unfinished', front: mine[0] ?? null }];
    }));
  } catch (e) {
    console.error('main site sign-up not checked', { error: e?.name ?? 'Error' });
    return all('unknown');
  }
}

/** The same for one address, with the card here when there is one: { state, front, card }. */
export async function signupState(env, address) {
  const email = String(address).toLowerCase();
  const card = await env.DB.prepare('select * from onboarding_signups where email = ?1').bind(email).first();
  return { ...(await signupStates(env, [card ?? { email }])).get(email), card };
}

/**
 * What someone invited, or added in Admin, still has ahead of them before they join: FINISH_SIGNUP, AWAITING_APPROVAL
 * (approve_after_signup) or null. Only asked while finish_signup_first is on. A main site that can't be read stops nobody
 * here, since the community's own Kindness Code and profile steps still come first; with approve_after_signup, whoever
 * isn't approved yet waits all the same.
 */
export async function stepBeforeJoining(env, address) {
  const email = String(address).toLowerCase();
  const now = await signupState(env, email);
  if (now.state === 'unfinished') return FINISH_SIGNUP;
  return (await waitsForApproval(env, email, now)) ? AWAITING_APPROVAL : null;
}

/** Puts the reason on a refusal about a proven address, when a switch has one for this person. */
export async function withFrontSiteReason(env, error, email) {
  const [start, finish] = [await signinFrontSiteOn(env), await finishSignupFirstOn(env)];
  if (!start && !finish) return error;
  if (!(await hasLiveInvite(env, email))) { if (start) error.reason = FRONT_SITE; }
  else if (finish) { const step = await stepBeforeJoining(env, email); if (step) error.reason = step; }
  return error;
}

/**
 * Someone the Super Admin added in Admin, Members ("Add a member" makes the account and emails a link that signs them in)
 * who has neither opened that link nor signed in, by any method, ever: the sign-in record says so for good, whichever
 * methods the account has today. Staff are left out.
 */
export async function addedNeverSignedIn(env, profileId) {
  return Boolean(await env.DB.prepare(`select 1 from profiles p join member_invites i on i.profile_id = p.id and i.accepted_at is null where p.id = ?1
    and p.platform_role = 'member' and not exists (select 1 from auth_identities a where a.profile_id = p.id)
    and not exists (select 1 from passkeys k where k.profile_id = p.id)
    and not exists (select 1 from audit_log l where l.actor_id = p.id and l.area = 'auth' and l.action in ('join', 'sign_in'))`).bind(profileId).first());
}

/** The address fragment for Google, Facebook and Apple coming back refused. */
export const refusedFragment = (e) => 'ifc_error=' + e.code + (e.reason ? '&ifc_reason=' + e.reason : '');

/** A refused Join by Google, Facebook or Apple goes back to the app only when there is a reason to act on (see above). */
export const inviteOnlyGoesBack = (e) => e.code === 'invite_only' && Boolean(e.reason);
