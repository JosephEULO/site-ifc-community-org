// The front site's sign-up card (same rules as SQL file 67), and the Super Admin's list.
// The Postgres version counted, then locked the row ("for update"). D1 has no open transactions, so every write here
// is one all-or-nothing batch whose statements only act when the limits still allow it.
import { anyone, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { moduleOn } from '../modules.js';
import { sha256Hex } from '../actor.js';
import { serviceModuleOn } from './services.js';
import { cleanReferralCode } from './inviteFrontSignup.js';
import { recordInviteRequestByEmail } from './inviteRequestCredit.js';
import { alertJoinRequests } from './inviteOnlyJoin.js';
import { websiteDetails } from './websiteCard.js';
import { frontDoorOn } from './frontDoorV2.js';
import { bridgeRoleLabels } from '../roleCategoriesV2.js';
import { suspendedEmail } from './memberActions.js';
import { emailSeriesForCards, emailTrackingOn } from './emailTracking.js';
import { publicCard, cardExtrasV2, inviteSendsFor } from './onboardingShared.js';
import { removalsFor } from './privacyCare.js';

const WHY = ['find_collaborators', 'cast_or_crew', 'learn_and_grow', 'get_work_seen', 'find_paid_work', 'come_to_events'];
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const PER_HOUR = 5, SHARED_PER_HOUR = 30, PER_DAY = 300;

const text = (v) => { const t = typeof v === 'string' ? v.trim() : ''; return t === '' ? null : t; };

export function checkCard(b) {
  const email = String(b.email ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return { field: 'email' };
  const c = { email, first_name: text(b.first_name), last_name: text(b.last_name), role: text(b.role), role_other: text(b.role_other),
    country: text(b.country), state: text(b.state), city: text(b.city), work_link: text(b.work_link) };
  for (const [f, max] of [['first_name', 60], ['last_name', 60], ['role', 60]]) if (!c[f] || c[f].length > max) return { field: f };
  if (c.role.toLowerCase() === 'other') {
    c.role = 'other';
    if (!c.role_other || c.role_other.length > 60) return { field: 'role_other' };
  } else c.role_other = null;
  if (!c.country || c.country.length > 80) return { field: 'country' };
  if (c.state && c.state.length > 80) return { field: 'state' };
  if (!c.city || c.city.length > 80) return { field: 'city' };
  if (c.work_link && (c.work_link.length > 300 || !/^https?:\/\/\S+$/i.test(c.work_link))) return { field: 'work_link' };
  const why = Array.isArray(b.why_joining) ? [...new Set(b.why_joining.map(String))].sort() : [];
  if (why.length > 6 || why.some((w) => !WHY.includes(w))) return { field: 'why_joining' };
  c.why_joining = JSON.stringify(why);
  return { card: c };
}

/**
 * The card intake, with its checks and limits. Not a route of its own: POST /onboarding-signup (below, while the
 * "I'm human" check is off) and POST /onboarding-signup/checked (senders.js, after the check) hand it the card.
 */
export async function intakeCard(env, request, body) {
  if (!(await moduleOn(env, 'onboarding'))) return json({ result: 'off' });
  const { card, field } = checkCard(body);
  if (!card) return json({ result: 'invalid', field });
  // The invite code a main-site card came with (invite_to_front_signup): kept when it has a code's shape, else dropped.
  const referral = cleanReferralCode(body.referral_code);
  // member_actions: a suspended member can't rejoin through a new card. The answer looks like any other, so it
  // never reveals that the address belongs to a suspended account.
  if (await suspendedEmail(env, card.email)) return json({ result: 'ok' });

  // Cloudflare's own connection header only (x-forwarded-for can be made up). No address: one shared bucket.
  const ip = request.headers.get('cf-connecting-ip');
  const ipHash = await sha256Hex('ifc-onboarding-ip:' + (ip || 'none') + ':' + (env.IP_HASH_SALT || ''));
  const limit = ip ? PER_HOUR : SHARED_PER_HOUR;
  const now = nowIso();
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const dayAgo = new Date(Date.now() - 86400e3).toISOString();

  const [, attempt] = await env.DB.batch([
    env.DB.prepare('delete from onboarding_signup_attempts where created_at < ?1').bind(dayAgo),
    // The attempt is only recorded (and the card only saved) while both limits still allow it.
    env.DB.prepare(
      `insert into onboarding_signup_attempts (ip_hash, created_at)
       select ?1, ?2 where (select count(*) from onboarding_signup_attempts where ip_hash = ?1 and created_at > ?3) < ?4
                       and (select count(*) from onboarding_signup_attempts) < ?5`
    ).bind(ipHash, now, hourAgo, limit, PER_DAY),
    // One card per email: a card not yet invited takes the newer answers; otherwise it stays as it is.
    env.DB.prepare(
      `insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, work_link, why_joining, created_at, updated_at, referral_code)
       select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13 where changes() = 1
       on conflict (email) do update set first_name = excluded.first_name, last_name = excluded.last_name, role = excluded.role,
         role_other = excluded.role_other, country = excluded.country, state = excluded.state, city = excluded.city,
         work_link = excluded.work_link, why_joining = excluded.why_joining, updated_at = excluded.updated_at,
         referral_code = coalesce(onboarding_signups.referral_code, excluded.referral_code)
       where onboarding_signups.status = 'new'`
    ).bind(crypto.randomUUID(), card.email, card.first_name, card.last_name, card.role, card.role_other, card.country,
      card.state, card.city, card.work_link, card.why_joining, now, referral),
  ]);
  if (attempt.meta.changes === 1) {
    // A new request (not an update of one already here) tells the Super Admins (invite_only_join).
    const saved = await env.DB.prepare('select created_at from onboarding_signups where email = ?1').bind(card.email).first();
    if (saved?.created_at === now) await alertJoinRequests(env, [card]);
    // invite_request_credit: a card with an invite code counts for its inviter as soon as it is here (whatever the switch).
    if (referral) await recordInviteRequestByEmail(env, card.email);
    return json({ result: 'ok' }); // never reveals whether the email was already there
  }
  const day = await env.DB.prepare('select count(*) as n from onboarding_signup_attempts').first();
  return json({ result: day.n >= PER_DAY ? 'busy' : 'slow_down' });
}

/**
 * POST /onboarding-signup: the card without a Turnstile token. While Turnstile is on, the card must go through
 * POST /onboarding-signup/checked, so this refuses with that route's words for a missing token (a bot can't skip the check).
 */
async function takeCard({ env, request }) {
  if (!(await moduleOn(env, 'onboarding'))) return json({ result: 'off' });
  if (await serviceModuleOn(env, 'turnstile')) return json({ error: 'Finish the quick “I’m human” check first.' }, 400);
  return intakeCard(env, request, await readJson(request));
}

/** The profile cards of the members who joined from these cards, by profile id (deleted ones left out). */
async function joinedMembers(env, rows) {
  const ids = [...new Set(rows.filter((r) => r.status === 'joined' && r.profile_id).map((r) => r.profile_id))];
  const out = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`select id, handle, display_name, avatar from profiles where deleted_at is null
      and id in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all();
    for (const p of results) {
      let avatar = null;
      try { avatar = p.avatar ? JSON.parse(p.avatar) : null; } catch { /* no picture */ }
      out.set(p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar });
    }
  }
  return out;
}

async function listCards({ env, url }) {
  const status = url.searchParams.get('status');
  // admin_card_v2_ rides along on the same read (the switch's row, strictly: a missing row is null, so off), so the
  // switch costs no extra read. It is multiplied by its gate's row (onboarding, off when missing as its catalog default
  // is off), so the list agrees with adminCardV2On and the routes.
  const V2 = "((select enabled from community_modules where id = 'admin_card_v2') * (select enabled from community_modules where id = 'onboarding')) as admin_card_v2_";
  // signup_card_edit_ (CARDEDIT-001) rides along the same way: strict, times Onboarding.
  const EDIT = "((select enabled from community_modules where id = 'signup_card_edit') * (select enabled from community_modules where id = 'onboarding')) as signup_card_edit_";
  const stmt = status && ['new', 'invited', 'joined'].includes(status)
    ? env.DB.prepare(`select *, ${V2}, ${EDIT} from onboarding_signups where status = ?1 order by created_at desc limit 200`).bind(status)
    : env.DB.prepare(`select *, ${V2}, ${EDIT} from onboarding_signups order by created_at desc limit 200`);
  const { results } = await stmt.all();
  // front_door_v2: the card's photo, bio and pronouns are shown only while it is on (the photo itself comes from
  // GET /admin/onboarding/:id/photo; has_photo says there is one). Off, the list is as before.
  const v2 = await frontDoorOn(env);
  // front_door_v2 also brings what the website card holds beyond this copy (websiteCard.js): the agreement and when, the
  // policies read, the place as picked, the other roles and the pronouns. website is null when the website's database
  // can't be read here (not bound, or failing), so the screen says it couldn't check, never that nothing was agreed.
  let site = null;
  if (v2 && results.length) {
    // ROLES-002: the role_categories_v2 roles are named only while that switch is on (roleCategoriesV2.js).
    // A card whose email the Super Admin changed is still read from the website by the address it arrived with.
    site = await websiteDetails(env, results.map((r) => r.website_email ?? r.email), await bridgeRoleLabels(env));
  }
  // front_door_v2: a joined card shows the member's own community picture (their profile card: id, handle, name, avatar);
  // the screen falls back to the website photo, then initials. Only the profile's public card fields, never the R2 key.
  const members = v2 ? await joinedMembers(env, results) : new Map();
  // email_tracking: what happened to each email of the onboarding series (Brevo's webhook, emailTracking.js), from every
  // address the card has had (EMAILTRACK-002: an edited card's website_email too, never an address another card holds).
  const mails = (await emailTrackingOn(env)) && results.length
    ? await emailSeriesForCards(env, results.map((r) => ({ email: r.email, website_email: r.website_email }))) : null;
  // admin_card_v2 (strict: a missing row is off): who referred each card and where it came from, in one more read at
  // most, and none when no card has a code (onboardingShared.js cardExtrasV2). Off, nothing more is read and the list is
  // as before.
  const extras = results[0]?.admin_card_v2_ === 1 ? await cardExtrasV2(env, results) : null;
  // admin_card_v2: when the invite (email 1) was RECORDED as sent (onboardingShared.js inviteSendsFor), so the card never
  // reads "Sent" from invited_at alone. Ids and times only.
  const inviteSends = extras ? await inviteSendsFor(env, results.map((r) => r.id)) : null;
  // removal_record: whether someone with this address was removed in the last two years, and why. It informs the Super
  // Admin and decides nothing. Off, nothing is read and the list is as before.
  const removed = await removalsFor(env, results.map((r) => r.email));
  return json({ cards: results.map(({ photo_key, bio, pronouns, signup_source, signup_campaign, archived_at, send_claimed_at, admin_card_v2_,
    signup_card_edit_, role_2, role_3, place_label, website_email, edited_at, social_platform, social_url, why_other, ...row }) => {
    const w = site?.get(website_email ?? row.email) ?? null;
    // B1: the token, its expiry, who invited, the raw referral code, the profile id and the update time never leave.
    const r = publicCard(row);
    const before = removed.get(String(r.email).trim().toLowerCase());
    return { ...r, why_joining: JSON.parse(r.why_joining), ...(before ? { removed_before: before } : {}), ...(mails ? { emails: mails.get(String(r.email).toLowerCase()) ?? {} } : {}),
      ...(v2 ? { member: members.get(row.profile_id) ?? null, bio: bio ?? null, pronouns: pronouns ?? w?.pronouns ?? null, has_photo: Boolean(photo_key) && Boolean(env.MEDIA),
        website: w && { consent: w.consent, consent_at: w.consent_at, country_name: w.country_name, region_code: w.region_code,
          place_label: w.place_label, roles: w.roles, policies: w.policies } } : {}),
      ...(extras ? { archived_at: archived_at ?? null, referral: extras.referralOf(row), source: extras.sourceOf({ signup_source, signup_campaign }),
        invite_sent_at: inviteSends.get(row.id) ?? null } : {}),
      // signup_card_edit: what the Super Admin edited (other roles, the place as written, when). Off, the list is as before.
      ...(signup_card_edit_ === 1 ? { edited: { role_2: role_2 ?? null, role_3: role_3 ?? null, place_label: place_label ?? null, edited_at: edited_at ?? null,
        bio: bio ?? null, pronouns: pronouns ?? null } } : {}),
      // KC-008 (migration 0093): the social profile and the Other reason, once those columns exist. Super Admin only (route).
      ...(social_platform !== undefined ? { social: social_platform && social_url ? { platform: social_platform, url: social_url } : null,
        why_other: why_other ?? null } : {}) };
  }) });
}

export const onboardingRoutes = [
  { method: 'POST', path: '/onboarding-signup', module: 'onboarding', allow: anyone, handler: takeCard },
  { method: 'GET', path: '/admin/onboarding', module: 'onboarding', allow: superAdmin, handler: listCards },
];
