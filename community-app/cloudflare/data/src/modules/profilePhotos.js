// Who sees a member's profile photos (kit module profile_photos, PHOTOS-001). Two things ask, and must agree: the module's
// own routes (modules/profile_photos/worker/routes.js, through src/public.js), which list the photos, and the media
// service (media.js canReadPortfolioFile), which hands out the files. So the rule is written once, here.
//
//   The member            all of their own, the hidden and "Only me" ones too.
//   A visitor             photos for everyone, and only on a profile its member opened to everyone.
//   A signed-in member    photos for everyone and for members. None across a block, in either direction, and not one
//                         they reported themselves.
//   Moderators            as a member, and also a photo that is hidden or has an open report, to judge it. A block
//                         doesn't stop them.
//   The Super Admin       every photo (owner rule R-003). As a member while viewing the site as one.
//   Nobody else           a photo a moderator hid, or one kept to "Only me".
//
// While the switch is off, a photo's file is for its member and the Super Admin only.
import { profileIsPublic } from '../profiles.js';
import { kitModuleOn } from '../entitlements.js';
import { superAdminPasses } from '../policies.js';
import { blockedBetween } from './people.js';
import { shownProfile } from './bannerBlend.js';
import { removalStatements, removeFiles } from '../mediaRemovals.js';

const ID = 'profile_photos';
/** The role is already the lower one while the Super Admin views the site as someone else (actor.js applyViewAs). */
const isStaff = (actor) => Boolean(actor?.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin'));

/** Every photo row of ?2's choosing, with whether the asker (?1) reported it and whether a report is waiting. */
const ROWS = `select p.*, exists (select 1 from profile_photo_reports r where r.photo_id = p.id and r.status = 'open') as open_report,
  exists (select 1 from profile_photo_reports r where r.photo_id = p.id and r.reporter_id = ?1) as reported_by_me from profile_photos p`;

/** How this person stands to a member's photos: { mine, all, staff, visitor }, or null when they see none of them. */
async function readerOf(env, actor, ownerId) {
  if (actor?.signedIn && actor.id === ownerId) return { mine: true };
  if (!(await shownProfile(env, actor, ownerId))) return null;
  if (superAdminPasses(actor)) return { all: true, staff: true };
  if (!actor?.signedIn) return (await profileIsPublic(env, ownerId)) ? { visitor: true } : null;
  const staff = isStaff(actor);
  if (!staff && (await blockedBetween(env, actor.id, ownerId))) return null;
  return { staff };
}

/** Whether that person may see this one photo. */
function sees(reader, p) {
  if (!reader) return false;
  if (reader.mine || reader.all) return true;
  if (reader.staff && (p.hidden_at || p.open_report)) return true;
  if (p.hidden_at || p.visible_to === 'me') return false;
  if (reader.visitor) return p.visible_to === 'everyone';
  return !p.reported_by_me;
}

/** A member's photos this person may see, in the member's order; [] when there are none for them. */
export async function photosSeenBy(env, actor, ownerId) {
  const reader = await readerOf(env, actor, ownerId);
  if (!reader) return [];
  const { results } = await env.DB.prepare(`${ROWS} where p.profile_id = ?2 order by p.position, p.created_at, p.id`).bind(actor?.id ?? '', ownerId).all();
  return results.filter((p) => sees(reader, p));
}

/** One photo by its id, when this person may see it; otherwise null. */
export async function photoSeenBy(env, actor, photoId) {
  if (typeof photoId !== 'string') return null;
  const p = await env.DB.prepare(`${ROWS} where p.id = ?2`).bind(actor?.id ?? '', photoId).first();
  return p && sees(await readerOf(env, actor, p.profile_id), p) ? p : null;
}

/**
 * For the media service: may this person have this portfolio file? true or false for a profile photo, and null when the
 * file isn't one (the rule for other portfolio files stays as it was), which is also the answer before the tables exist.
 */
export async function photoFileRule(env, actor, path) {
  let p;
  try {
    p = await env.DB.prepare(`${ROWS} where p.path = ?2`).bind(actor?.id ?? '', path).first();
  } catch (e) {
    if (/no such table/i.test(String(e?.message ?? e))) return null;
    throw e;
  }
  if (!p) return null;
  const reader = await readerOf(env, actor, p.profile_id);
  if (!sees(reader, p)) return false;
  return Boolean(reader.mine || reader.all) || kitModuleOn(env, ID);
}

/** Whether this file name, whatever its ending, is already a photo on that member's profile. No before the tables exist. */
export async function photoNameTaken(env, ownerId, file) {
  try {
    return Boolean(await env.DB.prepare('select 1 from profile_photos where path = ?1').bind(`${ownerId}/${file.replace(/\.[^.]*$/, '')}.webp`).first());
  } catch (e) {
    if (/no such table/i.test(String(e?.message ?? e))) return false;
    throw e;
  }
}

/** Whether an uploaded photo is really in the media storage, as an image. Yes where the storage isn't bound (local, tests). */
export async function photoFileStored(env, path) {
  if (!env.MEDIA) return true;
  const file = await env.MEDIA.head(`portfolio/${path}`);
  return Boolean(file) && String(file.httpMetadata?.contentType ?? '').startsWith('image/');
}

/**
 * Deletes a photo's files: the one shown, and the copy as it was uploaded (originals/, any file type). Answers how many
 * files went, or null where the storage isn't bound. Throws when the storage refuses, so nothing is reported as gone that
 * isn't.
 */
export async function deletePhotoFiles(env, path) {
  if (!env.MEDIA) return null;
  const m = /^([0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64})\.webp$/.exec(path);
  if (!m) return 0;
  const keys = [`portfolio/${path}`];
  const { objects } = await env.MEDIA.list({ prefix: `originals/portfolio/${m[1]}.` });
  keys.push(...objects.map((o) => o.key));
  await env.MEDIA.delete(keys);
  return keys.length;
}

/** Deletes the files of an upload that never became a photo; what the storage refuses now, the 10-minute job deletes. */
export async function dropPhotoFiles(env, path) {
  const m = /^([0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64})\.webp$/.exec(path);
  if (!m) return;
  const files = [`portfolio/${m[1]}.`, `originals/portfolio/${m[1]}.`];
  const notes = await removalStatements(env, files);
  if (notes.length) await env.DB.batch(notes);
  await removeFiles(env, files);
}
