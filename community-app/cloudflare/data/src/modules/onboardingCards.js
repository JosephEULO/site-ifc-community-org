// The rest of the onboarding cards (SQL file 67, 20261117900000_onboarding_signups.sql) on the data service: the Super
// Admin's Remove, the join page's look at an invite link, and the claim that fills a new member's profile from their card.
// onboarding.js takes the cards and lists them; senders.js makes the join link and sends the invite. Each route names the
// Supabase function it stands in for and keeps its refusal words and its answer.
import { forgetCardCopiesStatement, sentCopiesExist } from './emailInsights.js';
import { emailEventsExist } from './emailTracking.js';
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { moduleOn } from '../modules.js';
import { countryName, leftChars } from '../rules/places.js';
import { btrim } from '../rules/profile.js';
import { creditCardReferral } from './inviteFrontSignup.js';
import { cardExtras, carryCardIntoProfile, deleteCardPhoto } from './frontDoorV2.js';
import { onboardingAudit } from './onboardingShared.js';
import { bridgeRoleLabels, isV2Category, roleCategoriesV2On } from '../roleCategoriesV2.js';
import { frontRead, mapFrontCard } from './frontSiteSync.js';
import { AWAITING_APPROVAL, FINISH_SIGNUP, finishSignupFirstOn, stepBeforeJoining } from './signinFrontSite.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
const parse = (s) => { try { return JSON.parse(s); } catch { return []; } };
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** private.onboarding_country_code: a two-letter code the city list knows, or the first code (AA..ZZ) whose name it is. */
export function onboardingCountryCode(country) {
  const t = btrim(country);
  if (/^[a-z]{2}$/i.test(t) && countryName(t.toUpperCase()) !== null) return t.toUpperCase();
  const want = t.toLowerCase();
  for (const a of LETTERS) for (const b of LETTERS) {
    const name = countryName(a + b);
    if (name !== null && name.toLowerCase() === want) return a + b;
  }
  return null;
}

/** public.remove_onboarding_signup: the Super Admin removes a card for good. Answers whether one was there. */
async function removeCard({ env, actor, request }) {
  const { signup = null } = await readJson(request);
  if (!isSuperAdmin(actor)) return fail('permission denied for function remove_onboarding_signup');
  if (typeof signup !== 'string' || !UUID.test(signup)) return fail(`invalid input syntax for type uuid: "${signup ?? ''}"`);
  // email_tracking: the card's email events go with it, in the same all-or-nothing batch (whatever the switch; only once
  // migration 0063 made the table; card emails are stored lowercase). Read before the card goes. returning *: photo_key
  // exists only once migration 0062 has run.
  const out = await env.DB.batch([
    ...((await emailEventsExist(env)) ? [env.DB.prepare('delete from email_events where email = (select email from onboarding_signups where id = ?1)').bind(signup)] : []),
    // email_insights: the card's sent copies too (once migration 0074 made the table).
    ...((await sentCopiesExist(env)) ? [forgetCardCopiesStatement(env, signup)] : []),
    env.DB.prepare('delete from onboarding_signups where id = ?1 returning *').bind(signup),
  ]);
  const r = out[out.length - 1];
  // front_door_v2: the card's sign-up photo (signup/<uuid>.jpg in MEDIA) goes with it, whatever the switch.
  for (const row of r.results) if (row.photo_key) await deleteCardPhoto(env, row.photo_key);
  // B4: one audit line when a card was removed (its id only, never the address).
  if (r.results.length) await onboardingAudit(env, actor.id, 'remove', signup).run();
  return json(r.results.length > 0);
}

/** public.onboarding_invite_preview: what the join page fills in from a live invite link, or null. */
async function invitePreview({ env, request }) {
  const { token = null } = await readJson(request);
  if (!(await moduleOn(env, 'onboarding')) || typeof token !== 'string' || !TOKEN.test(token)) return json(null);
  const c = await env.DB.prepare(`select email, first_name, last_name from onboarding_signups
    where invite_token = ?1 and status <> 'joined' and invite_expires_at > ?2`).bind(token, nowIso()).first();
  if (!c) return json(null);
  // finish_signup_first: their link proves who they are, so Join can send them straight to finish the main site's sign-up,
  // or say that the Super Admin's OK is still to come (approve_after_signup).
  const step = (await finishSignupFirstOn(env)) ? await stepBeforeJoining(env, c.email) : null;
  return json({ email: c.email, firstName: c.first_name, lastName: c.last_name,
    ...(step === FINISH_SIGNUP ? { finishSignup: true } : step === AWAITING_APPROVAL ? { awaitingApproval: true } : {}) });
}

/**
 * public.claim_my_onboarding_signup: after joining through an invite link, the card (for this member's own email) fills
 * the place and the first role their profile doesn't have yet, and turns Joined. Answers true when the card was used.
 * Supabase also asked for a confirmed email; every D1 sign-in (an emailed code, Google, Facebook) proves the email, so
 * the profile's email is the confirmed one.
 */
async function claimCard({ env, actor, request }) {
  const { invite = null } = await readJson(request);
  if (!actor.signedIn) return fail('permission denied for function claim_my_onboarding_signup');
  const me = actor.id;
  if (!(await moduleOn(env, 'onboarding'))) return json(false);
  if (typeof invite !== 'string' || !TOKEN.test(invite)) return json(false);
  const now = nowIso();
  const who = await env.DB.prepare('select lower(email) as mail, deleted_at from profiles where id = ?1').bind(me).first();
  if (!who || !who.mail) return json(false);
  const c = await env.DB.prepare(`select * from onboarding_signups
    where invite_token = ?1 and status <> 'joined' and invite_expires_at > ?2 and email = ?3`).bind(invite, now, who.mail).first();
  // finish_signup_first already used the card while they joined (claimOnJoin): the link has done its work.
  if (!c) return json((await finishSignupFirstOn(env)) && Boolean(await env.DB.prepare("select 1 from onboarding_signups where profile_id = ?1 and status = 'joined'").bind(me).first()));
  if (who.deleted_at !== null) return json(false);
  return json(await useCard(env, me, c));
}

/** Turns the card Joined for this member and fills what their profile doesn't have yet from it. Answers whether it did. */
async function useCard(env, me, c) {
  const now = nowIso();

  // The card turns Joined first; everything after it only acts when this very call claimed it (one all-or-nothing batch).
  const claimed = `exists (select 1 from onboarding_signups where id = ?1 and profile_id = ?2 and status = 'joined' and joined_at = ?3)`;
  const out = [
    env.DB.prepare(`update onboarding_signups set status = 'joined', joined_at = ?3, profile_id = ?2, invite_token = null,
      invite_expires_at = null, updated_at = ?3 where id = ?1 and invite_token is ?4 and status <> 'joined'`).bind(c.id, me, now, c.invite_token),
  ];
  // Place: only when they have none yet, and only a country the city list knows. The location line first, while the place
  // is still missing.
  const code = onboardingCountryCode(c.country);
  if (code !== null) {
    const line = leftChars(`${c.city}, ${c.state ? c.state : countryName(code)}`, 80);
    out.push(
      env.DB.prepare(`update profiles set location = ?4 where id = ?2 and location = '' and ${claimed}
        and not exists (select 1 from member_places m where m.profile_id = ?2)`).bind(c.id, me, now, line),
      env.DB.prepare(`insert into member_places (profile_id, country_code, region, city, from_list, updated_at, updated_by)
        select ?2, ?4, ?5, ?6, 0, ?3, ?2 where ${claimed} and not exists (select 1 from member_places m where m.profile_id = ?2)`)
        .bind(c.id, me, now, code, c.state ?? '', c.city),
    );
  }
  // First role: only when they have none, and the card's role is one on offer (by its name or another name for it).
  if (c.role !== 'other') {
    const want = c.role.toLowerCase();
    // ROLES-002: a role in the role_categories_v2 categories only while that switch is on (roleCategoriesV2.js).
    const v2 = await roleCategoriesV2On(env);
    const rid = (await env.DB.prepare('select id, label, aliases, category_id from roles where active = 1 and custom = 0').all()).results
      .filter((r) => v2 || !isV2Category(r.category_id))
      .filter((r) => r.label.toLowerCase() === want || parse(r.aliases).some((x) => String(x).toLowerCase() === want))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))[0]?.id;
    if (rid) {
      out.push(env.DB.prepare(`insert into profile_roles (profile_id, role_id, rank) select ?2, ?4, 1
        where ${claimed} and not exists (select 1 from profile_roles r where r.profile_id = ?2)`).bind(c.id, me, now, rid));
    }
  }
  const [marked] = await env.DB.batch(out);
  // A card that came through an invite link on the main site (switch invite_to_front_signup): the member who shared it gets
  // the referral, by Join's rules. Never stops the claim.
  if (marked.meta.changes === 1 && c.referral_code) await creditCardReferral(env, c.referral_code, me);
  // front_door_v2: the card's photo, bio and pronouns fill what the profile doesn't have yet, and the setup steps now
  // answered are marked done. Only for the call that claimed the card; never stops the claim.
  if (marked.meta.changes === 1) {
    try { await carryCardIntoProfile(env, me, c); } catch (e) { console.error('front door v2 carry failed', e); }
  }
  return marked.meta.changes === 1;
}

/**
 * finish_signup_first: this address's open card with what the person finished on the main site after it was copied (the photo,
 * the line about them, pronouns); with no card here yet, the main site's is taken. null when there is none, or it is joined.
 */
export async function freshCard(env, address) {
  const email = String(address).toLowerCase();
  const find = () => env.DB.prepare("select * from onboarding_signups where email = ?1 and status <> 'joined'").bind(email).first();
  let c = await find();
  if (!env.FRONT_DB) return c;
  try {
    const front = await frontRead(env.FRONT_DB).prepare('select * from onboarding_signups where lower(email) in (?1, ?2) order by lower(email) = ?1 desc limit 1')
      .bind(email, String(c?.website_email ?? email).toLowerCase()).first();
    if (front && !c && !(await env.DB.prepare('select 1 from onboarding_signups where email = ?1').bind(email).first())) {
      const m = mapFrontCard(front, await bridgeRoleLabels(env));
      if (m) {
        await env.DB.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, work_link, why_joining, created_at, updated_at, referral_code)
          values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13) on conflict (email) do nothing`)
          .bind(crypto.randomUUID(), email, m.first_name, m.last_name, m.role, m.role_other, m.country, m.state, m.city, m.work_link, m.why_joining, m.created_at, m.referral_code ?? null).run();
        c = await find();
      }
    }
    if (front && c) {
      const x = cardExtras(front);
      await env.DB.prepare(`update onboarding_signups set photo_key = coalesce(photo_key, ?2), bio = coalesce(bio, ?3), pronouns = coalesce(pronouns, ?4) where id = ?1`)
        .bind(c.id, x.photo_key, x.bio, x.pronouns).run();
      c = await find();
    }
  } catch (e) { console.error('main site card not read', { error: e?.name ?? 'Error' }); }
  return c;
}

/**
 * finish_signup_first: someone who just joined (or signed in for the first time to an account made in Admin) with an address
 * they have proven. Their card is used at once, invite link or not, so nothing they gave the main site is asked again. Never
 * stops the sign-in.
 */
export async function claimOnJoin(env, me, address) {
  try {
    if (!(await finishSignupFirstOn(env))) return false;
    const c = await freshCard(env, address);
    return c ? await useCard(env, me, c) : false;
  } catch (e) {
    console.error('card not used on joining', { error: e?.name ?? 'Error' });
    return false;
  }
}

export const onboardingCardRoutes = [
  { method: 'POST', path: '/admin/onboarding/remove', module: 'onboarding', allow: anyone, handler: removeCard },
  { method: 'POST', path: '/onboarding/invite-preview', module: 'onboarding', allow: anyone, handler: invitePreview },
  { method: 'POST', path: '/onboarding/claim', module: 'onboarding', allow: anyone, handler: claimCard },
];
