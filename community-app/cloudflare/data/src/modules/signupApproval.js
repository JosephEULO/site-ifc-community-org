// Approving people once their sign-up is finished (owner, Dec 2026: "They have to sign off on the kindness code. They have to
// upload a photo, and then I have to approve them."; migrations/0083_signin_to_front_site.sql). Switch approve_after_signup,
// a feature of onboarding, off to start; it needs finish_signup_first on too.
//
// On, someone invited (or added in Admin) joins in this order: the main site's sign-up, photo and Kindness Code included;
// the Super Admin's OK; then the account (or, for someone added in Admin, the first sign-in). Until the OK they get the
// reason "awaiting_approval" and the app says so.
//   * When it is put to the Super Admins: as the person signs in with everything done, or by the 10-minute job. Their card
//     then takes the photo, line and pronouns from the main site, and each Super Admin gets one notification.
//   * What counts as the OK: Approve on the card, or Invite on a card that already showed the finished sign-up and its photo.
//     Resending an email is never an OK.
//   * Approving emails the person once, with their join link.
// When the main site can't be read, nobody is put forward and nobody new gets in; whoever is approved already still does.
// Off, nothing here runs and the three columns are neither read nor written.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { finishSignupFirstOn, signupState, signupStates } from './signinFrontSite.js';
import { freshCard } from './onboardingCards.js';
import { cardExtras } from './frontDoorV2.js';
import { onboardingAudit, switchedOff } from './onboardingShared.js';
import { onboardingLinkFor, Refusal, sendApprovedEmail } from './senders.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The most cards one run of the job looks at; the rest wait for the next run. */
const PER_RUN = 100;

/** The switch: on only when its row says so, and while finish_signup_first (and so Onboarding) is on. */
export async function approveAfterSignupOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'approve_after_signup'").first();
  return row?.enabled === 1 && (await finishSignupFirstOn(env));
}

/** Puts finished sign-ups to the Super Admins, once each: the card takes what the main site has, and one notification goes out. */
async function putForward(env, items) {
  if (!items.length) return 0;
  const now = nowIso();
  const out = await env.DB.batch(items.map(({ card, front }) => {
    const x = cardExtras(front);
    return env.DB.prepare(`update onboarding_signups set approval_asked_at = ?2, photo_key = coalesce(photo_key, ?3), bio = coalesce(bio, ?4), pronouns = coalesce(pronouns, ?5)
      where id = ?1 and approval_asked_at is null and approved_at is null and archived_at is null and status <> 'joined'`).bind(card.id, now, x.photo_key, x.bio, x.pronouns);
  }));
  const asked = items.filter((_, i) => out[i].meta.changes === 1).map((i) => i.card);
  if (!asked.length) return 0;
  const { results: admins } = await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all();
  if (admins.length) {
    await env.DB.batch(admins.flatMap((a) => asked.map((c) => env.DB.prepare(
      "insert into notifications (profile_id, kind, detail, link, created_at) values (?1, 'member_ready', ?2, '/admin?tab=members', ?3)",
    ).bind(a.id, `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim().slice(0, 130), now))));
  }
  return asked.length;
}

/** Whether this person, whose main site sign-up is not unfinished, still waits for the OK. Puts them forward when it is done. */
export async function waitsForApproval(env, email, { state, card, front }) {
  if (!(await approveAfterSignupOn(env)) || card?.approved_at) return false;
  if (state === 'done') {
    // Someone added in Admin may have no card here yet: the main site's is taken, as it is when they join.
    const c = card ?? (await freshCard(env, email));
    if (c) await putForward(env, [{ card: c, front }]);
  }
  return true;
}

/** The 10-minute job: whoever finished since and hasn't come back to sign in. Answers how many were put forward. */
export async function putFinishedForward(env) {
  if (!env.FRONT_DB || !(await approveAfterSignupOn(env))) return 0;
  const { results: cards } = await env.DB.prepare(`select * from onboarding_signups where approval_asked_at is null and approved_at is null and archived_at is null
    and ((status = 'invited' and invite_expires_at > ?1) or (status = 'new' and email in (select lower(p.email) from member_invites i join profiles p on p.id = i.profile_id
      where i.accepted_at is null and p.deleted_at is null)))
    order by coalesce(invited_at, created_at) desc limit ?2`).bind(nowIso(), PER_RUN).all();
  if (!cards.length) return 0;
  const states = await signupStates(env, cards);
  return putForward(env, cards.map((card) => ({ card, ...states.get(card.email) })).filter((x) => x.state === 'done'));
}

/**
 * Invite pressed on this card: whether that is the OK too. Only when the card already had the photo (so it was there to see)
 * and the main site’s sign-up is finished.
 */
export async function inviteIsApproval(env, signupId) {
  if (!(await approveAfterSignupOn(env))) return false;
  const card = await env.DB.prepare('select * from onboarding_signups where id = ?1').bind(signupId).first();
  if (!card?.photo_key || card.approved_at || card.status === 'joined') return false;
  return (await signupStates(env, [card])).get(card.email).state === 'done';
}

/** The statement that records the OK (first one wins). Only ever run while the switch is on. */
export const approvedStatement = (env, signupId, adminId, at) => env.DB.prepare(`update onboarding_signups set approved_at = ?2, approved_by = ?3, updated_at = ?2
  where id = ?1 and approved_at is null and status <> 'joined'`).bind(signupId, at, adminId);

/** What the Admin list says about a card: waiting for the OK, approved, or neither. */
export const approvalOf = (row) => (row.status === 'joined' ? null : row.approved_at ? 'approved' : row.approval_asked_at ? 'waiting' : null);

/**
 * POST /admin/onboarding/approve { signupId }: the Super Admin's OK. Records it, makes sure their invite is live, and emails
 * them once. Answers { ok, emailed }: the OK stands even when the email doesn't go (the card's link can be copied).
 */
async function approve({ env, actor, request }) {
  if (!(await approveAfterSignupOn(env))) return switchedOff();
  const { signupId = null } = await readJson(request);
  const gone = () => json({ error: 'That sign-up can’t be found.' }, 400);
  if (typeof signupId !== 'string' || !UUID.test(signupId)) return gone();
  const card = await env.DB.prepare('select * from onboarding_signups where id = ?1').bind(signupId).first();
  if (!card) return gone();
  if (card.status === 'joined') return json({ error: 'They have already joined.' }, 409);
  if (card.archived_at) return json({ error: 'That card is archived. Unarchive it first.', code: 'archived' }, 409);
  if (card.approved_at) return json({ error: 'They are approved already.', code: 'approved' }, 409);
  const { state } = await signupState(env, card.email);
  if (state === 'unknown') return json({ error: 'Our main site couldn’t be read just now, so their sign-up can’t be checked. Try again in a minute.' }, 503);
  if (state !== 'done') return json({ error: 'Their sign-up on our main site isn’t finished yet.', code: 'unfinished' }, 409);
  let link;
  try { link = await onboardingLinkFor(env, signupId, false); } catch (e) {
    if (e instanceof Refusal) return json({ error: e.message }, e.status);
    throw e;
  }
  const now = nowIso();
  const [marked] = await env.DB.batch([
    approvedStatement(env, signupId, actor.id, now),
    env.DB.prepare(`update onboarding_signups set status = 'invited', invited_at = coalesce(invited_at, ?2), invited_by = coalesce(invited_by, ?3)
      where id = ?1 and status = 'new' and approved_at = ?2`).bind(signupId, now, actor.id),
  ]);
  if (!marked.meta.changes) return json({ error: 'They are approved already.', code: 'approved' }, 409);
  await onboardingAudit(env, actor.id, 'approve', signupId).run();
  return json({ ok: true, emailed: await sendApprovedEmail(env, link) });
}

export const signupApprovalRoutes = [
  { method: 'POST', path: '/admin/onboarding/approve', module: 'onboarding', allow: superAdmin, handler: approve },
];
