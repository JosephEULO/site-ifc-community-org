// Invite requests count for the inviter (switch invite_request_credit, under Onboarding; migrations/0048; owner, Dec 14,
// 2026: "Both, shown separately").
//
// Before launch nobody joins, so the referral credited on POST /onboarding/claim (creditCardReferral) never comes. This
// records the step before it: a sign-up card that reached the community with an invite code (referral_code) counts for
// the member whose live link the code names, as soon as it arrives (POST /onboarding-signup, or the front-site job).
// Each inviter then sees two numbers: "Invited" (these) and "Became members" (referrals, unchanged).
//
// Rules: one row per card (invite_requests.signup_id), so a card read again never counts twice; only a live link
// (linkByToken, not revoked); never the inviter's own card (their email, or their account once it's joined). A card that
// earns nothing is kept with no referrer, so it isn't checked again. Recording happens whatever the switch says; the
// switch only decides whether the counts are shown. Counts only: no names or emails of the people invited go anywhere.
import { linkByToken } from './billing.js';
import { cleanReferralCode } from './inviteFrontSignup.js';
import { gateOpen } from '../modules.js';
import { nowIso } from '../http.js';

/** The switch invite_request_credit: on only when its row says so (it starts off; a missing row reads as off), and while
 *  Onboarding, the module it folds under, is on. */
export async function inviteRequestCreditOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'invite_request_credit'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'invite_request_credit'));
}

/** Who a card's code credits: { referrer_id, link_id }, both null when it credits no one. */
async function creditFor(env, card) {
  const none = { referrer_id: null, link_id: null };
  const code = cleanReferralCode(card.referral_code);
  if (!code) return none;
  const l = await linkByToken(env, code, 'and revoked_at is null');
  if (!l) return none;
  const owner = await env.DB.prepare('select email, deleted_at from profiles where id = ?1').bind(l.owner_id).first();
  if (!owner || owner.deleted_at) return none;
  // Self-referral: no account exists for the card yet, so the card's email is what can be compared.
  if (String(owner.email ?? '').toLowerCase() === String(card.email ?? '').toLowerCase()) return none;
  if (card.profile_id && card.profile_id === l.owner_id) return none;
  return { referrer_id: l.owner_id, link_id: l.id };
}

/** Records one card (by id) if it has a code and isn't recorded yet. Answers whether it now credits someone; never throws. */
export async function recordInviteRequest(env, signupId) {
  try {
    const card = await env.DB.prepare(`select s.id, s.email, s.referral_code, s.profile_id, s.created_at from onboarding_signups s
      where s.id = ?1 and s.referral_code is not null and not exists (select 1 from invite_requests r where r.signup_id = s.id)`)
      .bind(signupId).first();
    if (!card) return false;
    const c = await creditFor(env, card);
    const r = await env.DB.prepare(`insert or ignore into invite_requests (signup_id, referrer_id, link_id, created_at)
      values (?1, ?2, ?3, ?4)`).bind(card.id, c.referrer_id, c.link_id, nowIso()).run();
    return r.meta.changes === 1 && c.referrer_id !== null;
  } catch (e) {
    console.error('invite_request_credit: request not recorded', e?.message ?? e);
    return false;
  }
}

/** The same, by the card's email (POST /onboarding-signup knows the email, not the id). */
export async function recordInviteRequestByEmail(env, email) {
  const row = await env.DB.prepare('select id from onboarding_signups where email = ?1').bind(String(email ?? '').toLowerCase()).first();
  return row ? recordInviteRequest(env, row.id) : false;
}

/** Every card with a code not recorded yet, oldest first, up to `limit` a run: the front-site job's copies, and cards
 *  from before this switch whose code is a long token (the migration's backfill matches short codes only). */
export async function recordPendingInviteRequests(env, limit = 200) {
  const { results } = await env.DB.prepare(`select s.id from onboarding_signups s
    where s.referral_code is not null and not exists (select 1 from invite_requests r where r.signup_id = s.id)
    order by s.created_at limit ?1`).bind(limit).all();
  let credited = 0;
  for (const r of results) if (await recordInviteRequest(env, r.id)) credited++;
  return { checked: results.length, credited };
}

/** How many cards credit this member ("Invited"). */
export async function invitedCountFor(env, memberId) {
  const r = await env.DB.prepare('select count(*) as n from invite_requests where referrer_id = ?1').bind(memberId).first();
  return r?.n ?? 0;
}

/** Every inviter's two counts, for the Super Admin: [{ memberId, name, handle, invited, becameMembers }]. Counts only. */
export async function inviteCountsByMember(env) {
  const { results } = await env.DB.prepare(`with i as (select referrer_id as id, count(*) as n from invite_requests where referrer_id is not null group by referrer_id),
      j as (select referrer_id as id, count(*) as n from referrals group by referrer_id),
      ids as (select id from i union select id from j)
    select ids.id, p.display_name, p.handle, coalesce(i.n, 0) as invited, coalesce(j.n, 0) as joined
      from ids join profiles p on p.id = ids.id and p.deleted_at is null
      left join i on i.id = ids.id left join j on j.id = ids.id
     order by invited desc, joined desc, p.display_name`).all();
  return results.map((r) => ({ memberId: r.id, name: r.display_name, handle: r.handle, invited: r.invited, becameMembers: r.joined }));
}
