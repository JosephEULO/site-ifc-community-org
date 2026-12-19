// Front door v2 (owner, Dec 18, 2026: "One front door", part 2; migrations/0062_front_door_v2.sql). Switch front_door_v2,
// a feature of onboarding, off to start. The website's sign-up card can bring a photo, a short bio and pronouns. On:
//   * the 10-minute copy (frontSiteSync.js) carries them into the community's card (cardExtras checks them);
//   * the Super Admin sees them in Admin, Members, Onboarding; the photo comes through GET /admin/onboarding/:id/photo,
//     never cached, from the website's private bucket (FRONT_PHOTOS, production only);
//   * the claim after joining (onboardingCards.js) fills the new member's empty picture, bio and pronouns from the card and
//     marks the first-run setup steps that are now answered (carryCardIntoProfile).
// Without FRONT_PHOTOS bound (staging, rehearsal, dev) there is simply no photo; everything else works.
// Removing a card deletes its photo from FRONT_PHOTOS too (deleteCardPhoto), whatever the switch, so no photo outlives its card.
import { superAdmin } from '../policies.js';
import { json, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { ONBOARDING_STEPS, btrim, chars, basicsProblems } from '../rules/profile.js';
import { autoPlace } from './chapters.js';

export const PHOTO_KEY = /^signup\/[0-9a-f-]{36}\.jpg$/;
export const BIO_MAX = 160;
export const PRONOUNS_MAX = 40;
/** The profile's own pronouns limit (basicsProblems): longer card pronouns are not carried, so the profile stays editable. */
const PROFILE_PRONOUNS_MAX = 30;
/** The website's photos are JPEG, 512 x 512, at most 300 KB. */
export const PHOTO_MAX_BYTES = 300 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clean = (v, max) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t === '' || [...t].length > max ? null : t;
};

/** The card's photo key, bio and pronouns as the community keeps them: each one null unless it meets the rules. */
export function cardExtras(row) {
  const key = typeof row?.photo_key === 'string' ? row.photo_key.trim() : '';
  return { photo_key: PHOTO_KEY.test(key) ? key : null, bio: clean(row?.bio, BIO_MAX), pronouns: clean(row?.pronouns, PRONOUNS_MAX) };
}

/**
 * The switch: on only when its row says so (it starts off, so a missing row reads as off) and its gate is open. A Worker
 * deployed before migration 0062 (no row, none of the three card columns) then never reads or writes those columns.
 */
export const frontDoorOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'front_door_v2'").first())?.enabled === 1
  && (await gateOpen(env, 'front_door_v2'));

const isJpeg = (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** GET /admin/onboarding/:id/photo: the card's photo for the Super Admin, never cached. 404 when there is none. */
async function cardPhoto({ env, params }) {
  const none = () => json({ error: 'not_found' }, 404);
  if (!env.FRONT_PHOTOS || !(await frontDoorOn(env)) || !UUID.test(params.id ?? '')) return none();
  const c = await env.DB.prepare('select photo_key from onboarding_signups where id = ?1').bind(params.id).first();
  if (!c?.photo_key || !PHOTO_KEY.test(c.photo_key)) return none();
  const obj = await env.FRONT_PHOTOS.get(c.photo_key);
  if (!obj) return none();
  return new Response(obj.body, {
    status: 200,
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

/** Deletes a card's photo from the website's bucket, when it is bound. Never stops the caller. */
export async function deleteCardPhoto(env, key) {
  if (!env.FRONT_PHOTOS || typeof key !== 'string' || !PHOTO_KEY.test(key)) return false;
  try { await env.FRONT_PHOTOS.delete(key); return true; } catch (e) { console.error('front photo delete failed', e); return false; }
}

/**
 * Copies the card's photo into the community's MEDIA bucket as the member's profile picture, where a member's own upload
 * would put it (the media Worker's planOutputs, the kept-as-is case: pictures/profile/<id>/avatar/800/<file>.<ext>, and the
 * untouched original under originals/pictures/profile/<id>/avatar/<file>.<ext>). Answers the avatar JSON, or null.
 */
async function copyPhoto(env, me, key) {
  if (!env.FRONT_PHOTOS || !env.MEDIA || !PHOTO_KEY.test(key ?? '')) return null;
  const obj = await env.FRONT_PHOTOS.get(key);
  if (!obj) return null;
  const bytes = new Uint8Array(await obj.arrayBuffer());
  if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES || !isJpeg(bytes)) return null;
  const file = crypto.randomUUID();
  const path = `profile/${me}/avatar/800/${file}.jpg`;
  const meta = { httpMetadata: { contentType: 'image/jpeg' } };
  await env.MEDIA.put(`originals/pictures/profile/${me}/avatar/${file}.jpg`, bytes, meta);
  await env.MEDIA.put(`pictures/${path}`, bytes, meta);
  return { path, focusX: 50, focusY: 50, zoom: 1 };
}

/**
 * After this very call claimed the card (onboardingCards.js claimCard), while front_door_v2 is on: the photo becomes the
 * member's picture only if they have none, the bio and pronouns fill only empty ones, and the setup steps now answered
 * (photo, name and place, roles, bio) are marked done so the member isn't asked again. Answers what it did.
 */
export async function carryCardIntoProfile(env, me, card) {
  const did = { photo: false, bio: false, pronouns: false, steps: [] };
  if (!(await frontDoorOn(env))) return did;
  const extras = cardExtras(card);
  const p = await env.DB.prepare('select avatar, bio, pronouns from profiles where id = ?1 and deleted_at is null').bind(me).first();
  if (!p) return did;

  if (p.avatar === null && extras.photo_key) {
    try {
      const avatar = await copyPhoto(env, me, extras.photo_key);
      if (avatar) {
        const r = await env.DB.prepare('update profiles set avatar = ?2 where id = ?1 and avatar is null').bind(me, JSON.stringify(avatar)).run();
        did.photo = r.meta.changes > 0;
      }
    } catch (e) { console.error('front photo copy failed', e); }
  }
  const stmts = [];
  if (extras.bio && btrim(p.bio ?? '') === '') {
    stmts.push(env.DB.prepare("update profiles set bio = ?2 where id = ?1 and trim(bio) = ''").bind(me, extras.bio));
    did.bio = true;
  }
  if (extras.pronouns && chars(extras.pronouns) <= PROFILE_PRONOUNS_MAX && btrim(p.pronouns ?? '') === '') {
    stmts.push(env.DB.prepare("update profiles set pronouns = ?2 where id = ?1 and (pronouns is null or trim(pronouns) = '')").bind(me, extras.pronouns));
    did.pronouns = true;
  }
  if (stmts.length) await env.DB.batch(stmts);

  // The steps the profile now answers.
  const now = await env.DB.prepare(`select display_name, location, pronouns, bio, onboarding_done, onboarding_skipped, onboarding_finished_at,
      (select count(*) from profile_roles r where r.profile_id = profiles.id) as roles from profiles where id = ?1`).bind(me).first();
  const answered = [];
  if (did.photo) answered.push('photo');
  if (basicsProblems({ displayName: now.display_name, location: now.location, pronouns: now.pronouns ?? '' }).length === 0) answered.push('basics');
  if (now.roles > 0) answered.push('roles');
  if (btrim(now.bio ?? '') !== '') answered.push('bio');
  const done0 = JSON.parse(now.onboarding_done || '[]');
  const fresh = answered.filter((s) => ONBOARDING_STEPS.includes(s) && !done0.includes(s));
  if (fresh.length) {
    const done = [...done0, ...fresh];
    const skipped = JSON.parse(now.onboarding_skipped || '[]').filter((s) => !fresh.includes(s));
    const finished = now.onboarding_finished_at ?? (ONBOARDING_STEPS.every((s) => done.includes(s) || skipped.includes(s)) ? nowIso() : null);
    await env.DB.prepare('update profiles set onboarding_done = ?2, onboarding_skipped = ?3, onboarding_finished_at = ?4, updated_at = ?5 where id = ?1')
      .bind(me, JSON.stringify(done), JSON.stringify(skipped), finished, nowIso()).run();
    // Sign-up just finished: the same follow-up as the setup's own last step (chapter auto-join, when that switch is on).
    if (finished && !now.onboarding_finished_at) await autoPlace(env, me);
  }
  did.steps = fresh;
  return did;
}

export const frontDoorRoutes = [
  { method: 'GET', path: '/admin/onboarding/:id/photo', module: 'onboarding', allow: superAdmin, handler: cardPhoto },
];
