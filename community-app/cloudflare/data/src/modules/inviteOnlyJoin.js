// Invite-only joining (owner, Dec 18, 2026: "All New Members who signup need to be approved by me first", then "One front
// door"; migrations/0061_invite_only_join.sql). Switch invite_only_join, a feature of onboarding (it needs that on), off to
// start.
//
// On, the website's sign-up card is the only way in: the Super Admin approves a request by pressing Invite in Admin,
// Members, Onboarding, and only a person with a live invite for their email can make an account on the Join page (by email
// code, Google, Facebook or Apple). Anyone else is told to request an invite. Existing members sign in as before, and
// accounts the Super Admin makes in Admin are not affected. Each new request also puts a line in every Super Admin's
// notifications. Off, joining follows the open_join switch, as before.
import { moduleOn } from '../modules.js';
import { nowIso } from '../http.js';

/** One literal read of the switch, so the module-catalog test can see it is read. Needs onboarding on too. */
export const inviteOnlyJoinOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'invite_only_join'").first())?.enabled === 1
  && (await moduleOn(env, 'onboarding'));

/** Whether this email has a live invite (a card the Super Admin invited, not joined yet, not expired). */
export async function hasLiveInvite(env, email) {
  return Boolean(await env.DB.prepare(`select 1 from onboarding_signups where email = ?1 and status = 'invited'
    and invite_expires_at is not null and invite_expires_at > ?2`).bind(String(email).toLowerCase(), nowIso()).first());
}

/** More new requests than this at once (the first copy from the website) make one line with the count instead. */
export const ALERT_ONE_BY_ONE = 10;

/**
 * Notifications for the Super Admins about new requests to join (cards: [{ first_name, last_name }]), while the switch is
 * on. Each line links to Admin, Members, where the Onboarding list is.
 */
export async function alertJoinRequests(env, cards) {
  if (!cards.length || !(await inviteOnlyJoinOn(env))) return;
  const { results: admins } = await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all();
  if (!admins.length) return;
  const now = nowIso();
  const lines = cards.length > ALERT_ONE_BY_ONE
    ? [{ kind: 'member_requests', detail: String(cards.length) }]
    : cards.map((c) => ({ kind: 'member_request', detail: `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim().slice(0, 130) }));
  await env.DB.batch(admins.flatMap((a) => lines.map((l) => env.DB.prepare(
    "insert into notifications (profile_id, kind, detail, link, created_at) values (?1, ?2, ?3, '/admin?tab=members', ?4)",
  ).bind(a.id, l.kind, l.detail, now))));
}
