// Invite links open the main site's sign-up (switch invite_to_front_signup, under Onboarding; migrations/0047; owner,
// Dec 14, 2026: "The referral link should point them to the onboard sign up link at https://www.theindiefilmcollective.org").
//
// The flow, click to credit:
//   1. Someone opens theindiefilmcollective.org/r/<code>. With the main site's invite-welcome module on, the main site sends
//      them to its own page (/?ref=<code>) instead of this community's /r/<code> page.
//   2. The main site asks POST /front-site/invite (below) with the code. While this switch is on and the code is a live
//      referral link, the click is counted (as /r/<code> here counts it) and the answer is the inviter's display name and,
//      only when they have a picture and their profile is open to visitors, its address. Nothing else about them. The page
//      opens its sign-up card with "<name> invited you to join them at the Indie Film Collective". An unknown code opens the
//      plain card. While the switch is off the answer is { on: false } and the main site forwards to /r/<code> here, as before.
//   3. The card goes to the main site's Worker with the code (referral_code), which keeps it; the front-site job
//      (frontSiteSync.js) copies it onto the community's card, and POST /onboarding-signup takes it too.
//   4. When the card's person joins through their invite link (POST /onboarding/claim, onboardingCards.js), creditCardReferral
//      records the referral for the member who shared the code, with Join's rules for a remembered link (claim_referral in
//      billing.js): a live link, not their own, not an AI account, not referred already, within the referral window.
//
// Only the main site's own pages may ask (FRONT_SITE_ORIGIN), with a limit per connection and per day. The community's own
// /r/<code> page keeps working for links opened there.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { listOrigins } from '../origins.js';
import { sha256Hex } from '../actor.js';
import { demoOn, profileIsPublic } from '../profiles.js';
import { linkByToken, settingsRow } from './billing.js';

/** An invite code as a link carries it: a short code (3 to 30) or a long token (43), letters, digits, _ and -. */
export const REFERRAL_CODE = /^[A-Za-z0-9_-]{3,64}$/;
/** The code, trimmed, when it has an invite code's shape; otherwise null (a card never fails over it). */
export const cleanReferralCode = (v) => { const t = typeof v === 'string' ? v.trim() : ''; return REFERRAL_CODE.test(t) ? t : null; };

const PER_HOUR = 30, PER_DAY = 5000;

/** The switch invite_to_front_signup: on only when its row says so (it starts off; a missing row reads as off), and while
 *  Onboarding, the module it folds under, is on. */
export async function inviteToFrontSignupOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'invite_to_front_signup'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'invite_to_front_signup'));
}

/** CORS for the main site's own pages only (FRONT_SITE_ORIGIN), whatever ALLOWED_ORIGINS says. */
const frontOrigin = (env, request) => {
  const o = request.headers.get('Origin');
  return o && listOrigins(env.FRONT_SITE_ORIGIN).includes(o) ? o : null;
};
const corsFor = (origin) => ({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' });

/** The inviter's picture at 400px wide, only when they show one and their profile is open to visitors; else null. */
async function inviterPhoto(env, p) {
  if (!p.avatar || p.show_avatar === 0) return null;
  if (!(await profileIsPublic(env, p.id))) return null;
  let src = null;
  try { src = JSON.parse(p.avatar)?.src; } catch { return null; }
  if (typeof src !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(src)) return null;
  return src.replace(/\/avatar\/(800|400|160)\/([^/?#]+\.webp)$/, '/avatar/400/$2');
}

/** POST /front-site/invite { code }: { on: false } | { on: true, valid: false } | { on: true, valid: true, referrer, referrerPhoto? }. */
async function lookupInvite({ env, request }) {
  const origin = frontOrigin(env, request);
  if (!origin) return json({ error: 'origin_not_allowed' }, 403);
  const send = (body, status = 200) => json(body, status, corsFor(origin));
  if (!(await inviteToFrontSignupOn(env))) return send({ on: false });
  const code = cleanReferralCode((await readJson(request, 2048)).code);
  if (!code) return send({ on: true, valid: false });

  // The limit: hashed connections only (Cloudflare's own header), kept a day. No address: one shared bucket.
  const ip = request.headers.get('cf-connecting-ip');
  const ipHash = await sha256Hex('ifc-invite-ip:' + (ip || 'none') + ':' + (env.IP_HASH_SALT || ''));
  const now = nowIso();
  const [, counted] = await env.DB.batch([
    env.DB.prepare('delete from front_invite_lookups where created_at < ?1').bind(new Date(Date.now() - 86400e3).toISOString()),
    env.DB.prepare(`insert into front_invite_lookups (ip_hash, created_at)
      select ?1, ?2 where (select count(*) from front_invite_lookups where ip_hash = ?1 and created_at > ?3) < ?4
                      and (select count(*) from front_invite_lookups) < ?5`)
      .bind(ipHash, now, new Date(Date.now() - 3600e3).toISOString(), PER_HOUR, PER_DAY),
  ]);
  if (counted.meta.changes !== 1) return send({ error: 'slow_down' }, 429);

  const l = await linkByToken(env, code, 'and revoked_at is null');
  if (!l) return send({ on: true, valid: false });
  const p = await env.DB.prepare(`select id, display_name, avatar, show_avatar, is_demo from profiles
    where id = ?1 and deleted_at is null and trashed_at is null`).bind(l.owner_id).first();
  if (!p || !String(p.display_name ?? '').trim() || (p.is_demo === 1 && !(await demoOn(env)))) return send({ on: true, valid: false });
  await env.DB.prepare('update referral_links set clicks = clicks + 1 where id = ?1').bind(l.id).run();
  const photo = await inviterPhoto(env, p);
  return send(photo ? { on: true, valid: true, referrer: p.display_name, referrerPhoto: photo } : { on: true, valid: true, referrer: p.display_name });
}

/**
 * The referral a sign-up card's code earns once its person has joined (called after POST /onboarding/claim marks the card
 * Joined). Join's rules for a remembered link: the switch on, a live link, not their own, not an AI account, not referred
 * already, a new member (within billing's referral window). Answers whether a referral was recorded; never throws.
 */
export async function creditCardReferral(env, code, memberId) {
  try {
    const c = cleanReferralCode(code);
    if (!c || !memberId || !(await inviteToFrontSignupOn(env))) return false;
    const l = await linkByToken(env, c, 'and revoked_at is null');
    if (!l || l.owner_id === memberId) return false;
    const p = await env.DB.prepare('select is_ai, deleted_at, created_at from profiles where id = ?1').bind(memberId).first();
    if (!p || p.deleted_at || p.is_ai === 1) return false;
    const s = await settingsRow(env);
    if (p.created_at < new Date(Date.now() - s.referral_window_days * 86400e3).toISOString()) return false;
    const [added] = await env.DB.batch([
      env.DB.prepare(`insert into referrals (referred_id, referrer_id, link_id, joined_at) select ?1, ?2, ?3, ?4
        where not exists (select 1 from referrals where referred_id = ?1)`).bind(memberId, l.owner_id, l.id, nowIso()),
      env.DB.prepare('update referral_links set signups = signups + 1 where id = ?1 and changes() = 1').bind(l.id),
    ]);
    return added.meta.changes === 1;
  } catch (e) {
    console.error('invite_to_front_signup: referral not recorded', e?.message ?? e);
    return false;
  }
}

export const inviteFrontSignupRoutes = [
  { method: 'POST', path: '/front-site/invite', module: 'invite_to_front_signup', allow: anyone, handler: lookupInvite },
];
