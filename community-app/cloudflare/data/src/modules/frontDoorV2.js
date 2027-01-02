// Front door v2 (owner, Dec 18, 2026: "One front door", part 2; migrations/0062_front_door_v2.sql). Switch front_door_v2,
// a feature of onboarding, off to start. The website's sign-up card can bring a photo, a short bio and pronouns.
// Whatever the switch, the 10-minute copy (frontSiteSync.js) carries them into the community's card (cardExtras checks
// them), so nothing taken while it is off is lost (PHOTO-001). On:
//   * the Super Admin sees them in Admin, Members, Onboarding; the photo comes through GET /admin/onboarding/:id/photo,
//     never cached;
//   * the claim after joining (onboardingCards.js) fills the new member's empty picture, bio and pronouns from the card and
//     marks the first-run setup steps that are now answered (carryCardIntoProfile).
// Where the photos are (owner, Dec 19, 2026: "Just have the signup photo go to community's main storage, ifc-media-prod,
// with everything else members upload"): the community's own media bucket, MEDIA, under the private folder signup/
// (signup/<uuid>.jpg, written by the website's Worker). The media Worker never serves that folder: it answers only
// pictures/<path> publicly and the private folders it lists (post-images, portfolio, originals, resources, ...) through
// signed links, and signup/ is none of them (cloudflare/media/test/worker.test.ts checks this).
// Only production gets website photos. Staging, rehearsal and dev bind their own MEDIA but no website card brings them a
// photo key, and every read checks that the card has a valid key and that the object is really there, so they show
// "no photo" as before.
// The photo moves, it is never kept twice: on the claim it is copied to the member's picture folders and the signup/
// original is deleted (or just deleted when the member already has a picture; never deleted when the copy failed).
// Removing a card deletes it too, whatever the switch. A daily backstop (runSignupPhotoCleanup, while the switch is on)
// deletes the ones left behind.
import { superAdmin } from '../policies.js';
import { json, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { ONBOARDING_STEPS, btrim, chars, basicsProblems } from '../rules/profile.js';
import { autoPlace } from './chapters.js';

export const PHOTO_KEY = /^signup\/[0-9a-f-]{36}\.(jpg|png)$/;
export const BIO_MAX = 160;
export const PRONOUNS_MAX = 40;
/** The profile's own pronouns limit (basicsProblems): longer card pronouns are not carried, so the profile stays editable. */
const PROFILE_PRONOUNS_MAX = 30;
/** The website's photos are JPEG or PNG, 512 x 512, at most 300 KB. */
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
const isPng = (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
export const cardPhotoFormat = (b) => (isJpeg(b) ? { ext: 'jpg', contentType: 'image/jpeg' } : isPng(b) ? { ext: 'png', contentType: 'image/png' } : null);

/** GET /admin/onboarding/:id/photo: the card's photo for the Super Admin, never cached. 404 when there is none. */
async function cardPhoto({ env, params }) {
  const none = () => json({ error: 'not_found' }, 404);
  if (!env.MEDIA || !(await frontDoorOn(env)) || !UUID.test(params.id ?? '')) return none();
  const c = await env.DB.prepare('select photo_key from onboarding_signups where id = ?1').bind(params.id).first();
  if (!c?.photo_key || !PHOTO_KEY.test(c.photo_key)) return none();
  const obj = await env.MEDIA.get(c.photo_key);
  if (!obj) return none();
  const contentType = obj.httpMetadata?.contentType ?? (c.photo_key.endsWith('.png') ? 'image/png' : 'image/jpeg');
  return new Response(obj.body, {
    status: 200,
    headers: { 'Content-Type': contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

/**
 * Deletes a card's sign-up photo from MEDIA. Only ever a key of the signup/<uuid>.{jpg,png} shape, so nothing else in the bucket
 * can be touched from here. Never stops the caller; answers whether the delete went through.
 */
export async function deleteCardPhoto(env, key) {
  if (!env.MEDIA || typeof key !== 'string' || !PHOTO_KEY.test(key)) return false;
  try { await env.MEDIA.delete(key); return true; } catch (e) { console.error('sign-up photo delete failed', e); return false; }
}

/** Deletes the sign-up original and, once it is gone, clears the card's key (so the list no longer offers a photo). */
async function dropSignupPhoto(env, cardId, key) {
  if (!(await deleteCardPhoto(env, key))) return false;
  if (typeof cardId === 'string') await env.DB.prepare('update onboarding_signups set photo_key = null where id = ?1 and photo_key = ?2').bind(cardId, key).run();
  return true;
}

/**
 * Copies the card's sign-up photo (signup/<uuid>.{jpg,png} in MEDIA) to the member's profile picture, where a member's own upload
 * would put it (the media Worker's planOutputs, the kept-as-is case: pictures/profile/<id>/avatar/800/<file>.<ext>, and the
 * untouched original under originals/pictures/profile/<id>/avatar/<file>.<ext>). Answers the avatar JSON, or null.
 */
async function copyPhoto(env, me, key) {
  if (!env.MEDIA || !PHOTO_KEY.test(key ?? '')) return null;
  const obj = await env.MEDIA.get(key);
  if (!obj) return null;
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const fmt = bytes.length > 0 && bytes.length <= PHOTO_MAX_BYTES ? cardPhotoFormat(bytes) : null;
  if (!fmt) return null;
  const file = crypto.randomUUID();
  const path = `profile/${me}/avatar/800/${file}.${fmt.ext}`;
  const meta = { httpMetadata: { contentType: fmt.contentType } };
  const original = `originals/pictures/profile/${me}/avatar/${file}.${fmt.ext}`;
  await env.MEDIA.put(original, bytes, meta);
  await env.MEDIA.put(`pictures/${path}`, bytes, meta);
  return { avatar: { path, focusX: 50, focusY: 50, zoom: 1 }, copies: [original, `pictures/${path}`] };
}

/**
 * After this very call claimed the card (onboardingCards.js claimCard), while front_door_v2 is on: the photo becomes the
 * member's picture only if they have none, the bio and pronouns fill only empty ones, and the setup steps now answered
 * (photo, name and place, roles, bio) are marked done so the member isn't asked again. Answers what it did.
 * The sign-up photo then goes: once copied into the picture folders, or at once when the member already has a picture
 * (it is not used). When the copy fails or finds nothing usable, nothing is deleted (the daily backstop sees to it later).
 */
export async function carryCardIntoProfile(env, me, card) {
  const did = { photo: false, photoDeleted: false, bio: false, pronouns: false, steps: [] };
  if (!(await frontDoorOn(env))) return did;
  const extras = cardExtras(card);
  const p = await env.DB.prepare('select avatar, bio, pronouns from profiles where id = ?1 and deleted_at is null').bind(me).first();
  if (!p) return did;

  if (extras.photo_key && p.avatar === null) {
    try {
      const copied = await copyPhoto(env, me, extras.photo_key);
      if (copied) {
        const r = await env.DB.prepare('update profiles set avatar = ?2 where id = ?1 and avatar is null').bind(me, JSON.stringify(copied.avatar)).run();
        did.photo = r.meta.changes > 0;
        // Another picture arrived in between: the two copies are not used by anyone, so they go at once.
        if (!did.photo) await env.MEDIA.delete(copied.copies);
        // Either way the sign-up original is no longer needed: copied and in use (a move), or the member has a picture.
        did.photoDeleted = await dropSignupPhoto(env, card?.id, extras.photo_key);
      }
    } catch (e) { console.error('sign-up photo copy failed', e); }
  } else if (extras.photo_key) {
    // They already have a picture: the sign-up photo is not used, so it goes now.
    did.photoDeleted = await dropSignupPhoto(env, card?.id, extras.photo_key);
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

// The daily backstop ------------------------------------------------------------------------------------------------

export const SIGNUP_PREFIX = 'signup/';
/** A photo with no card yet may still be on its way (the website saves the card after the photo; the copy runs every 10
 *  minutes): it is left alone for this long. */
export const ORPHAN_GRACE_MS = 2 * 86400e3;
/** A claimed card's photo is normally gone at the claim; one still there this long after it is deleted. */
export const CLAIMED_KEEP_MS = 30 * 86400e3;
const MAX_DELETES = 200; // per run; the rest wait for the next day
const IN_CHUNK = 50; // keys per "in (...)" read (D1 allows 100 bound values)

/**
 * The job signup-photos (cron '0 9 * * *'), only while front_door_v2 is on: deletes signup/<uuid>.jpg objects in MEDIA that
 * (a) no card has, no website card names for someone who isn't yet a member of more than CLAIMED_KEEP_MS (FRONT_DB, when
 * bound; this keeps photos of cards not copied yet and of cards copied while the switch was off), and that are older than
 * ORPHAN_GRACE_MS; or (b) belong only to cards claimed more than CLAIMED_KEEP_MS ago. Nothing outside signup/ is listed,
 * and only keys of the exact shape are deleted. Answers counts only (no keys).
 */
export async function runSignupPhotoCleanup(env, at = new Date()) {
  if (!(await frontDoorOn(env))) return { status: 200, body: { off: true } };
  if (!env.MEDIA) return { status: 503, body: { error: 'MEDIA is not bound' } };
  const now = at.getTime();
  const objects = [];
  let cursor;
  do {
    const page = await env.MEDIA.list({ prefix: SIGNUP_PREFIX, cursor, limit: 1000 });
    for (const o of page.objects) if (PHOTO_KEY.test(o.key)) objects.push({ key: o.key, uploaded: o.uploaded ? new Date(o.uploaded).getTime() : now });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const cards = new Map(); // key -> [{ id, status, joined_at }]
  // Keys a website card still names for someone who hasn't been a member for 30 days yet (no community card, or one not
  // joined, or joined recently). Covers cards the 10-minute copy hasn't brought over and cards copied while the switch was
  // off (the copy carries photo_key only while it's on): their photos aren't on a community card but are still wanted.
  const held = new Set();
  const isOld = (r) => r.status === 'joined' && r.joined_at && now - Date.parse(r.joined_at) > CLAIMED_KEEP_MS;
  let frontCols = null;
  if (env.FRONT_DB) frontCols = (await env.FRONT_DB.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  for (let i = 0; i < objects.length; i += IN_CHUNK) {
    const keys = objects.slice(i, i + IN_CHUNK).map((o) => o.key);
    const marks = keys.map((_, j) => `?${j + 1}`).join(', ');
    const { results } = await env.DB.prepare(`select id, photo_key, status, joined_at from onboarding_signups where photo_key in (${marks})`).bind(...keys).all();
    for (const r of results) cards.set(r.photo_key, [...(cards.get(r.photo_key) ?? []), r]);
    if (frontCols?.includes('photo_key')) {
      const web = (await env.FRONT_DB.prepare(`select photo_key, email from onboarding_signups where photo_key in (${marks})`).bind(...keys).all()).results;
      const emails = [...new Set(web.map((r) => String(r.email ?? '')).filter(Boolean))];
      const members = new Map();
      if (emails.length) {
        const em = emails.map((_, j) => `?${j + 1}`).join(', ');
        for (const r of (await env.DB.prepare(`select email, status, joined_at from onboarding_signups where email in (${em})`).bind(...emails).all()).results) members.set(r.email, r);
      }
      for (const r of web) { const m = members.get(String(r.email ?? '')); if (!m || !isOld(m)) held.add(r.photo_key); }
    }
  }

  let orphans = 0, claimed = 0, kept = 0, failed = 0;
  const cleared = []; // claimed cards' keys whose photo went: their photo_key is cleared in batches below
  for (const o of objects) {
    if (orphans + claimed >= MAX_DELETES) break;
    const rows = cards.get(o.key) ?? [];
    let why = null;
    if (rows.length === 0) why = !held.has(o.key) && now - o.uploaded > ORPHAN_GRACE_MS ? 'orphan' : null;
    else if (rows.every(isOld)) why = 'claimed';
    if (!why) { kept++; continue; }
    if (!(await deleteCardPhoto(env, o.key))) { failed++; continue; }
    if (why === 'orphan') orphans++;
    else { claimed++; cleared.push(o.key); }
  }
  for (let i = 0; i < cleared.length; i += IN_CHUNK) {
    const keys = cleared.slice(i, i + IN_CHUNK);
    await env.DB.prepare(`update onboarding_signups set photo_key = null where photo_key in (${keys.map((_, j) => `?${j + 1}`).join(', ')})`).bind(...keys).run();
  }
  return { status: 200, body: { seen: objects.length, deletedOrphans: orphans, deletedClaimed: claimed, kept, failed } };
}

export const frontDoorRoutes = [
  { method: 'GET', path: '/admin/onboarding/:id/photo', module: 'onboarding', allow: superAdmin, handler: cardPhoto },
];
