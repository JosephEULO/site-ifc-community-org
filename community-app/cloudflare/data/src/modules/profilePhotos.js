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
import { nowIso } from '../http.js';
import { REMOVAL_MS, removalStatements, removalsNoted, removeFiles } from '../mediaRemovals.js';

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

/** An upload's two places in the storage, whatever their endings: the file that is shown, and the copy as it came in. */
const filesOf = (path) => [`portfolio/${path.replace(/webp$/, '')}`, `originals/portfolio/${path.replace(/webp$/, '')}`];

/**
 * Puts an uploaded file on its member's profile. Answers 'added'; 'full' (it holds `max` already, and the upload is deleted);
 * 'there' (that file is a photo already, from another tab say, and keeps its files); or 'gone' (its files are being deleted,
 * or have been). The limit, the file's own name and a deletion under way are all part of the one insert, so requests at the
 * same moment can't slip past each other, and a deletion still waiting for this file is crossed off with it.
 */
export async function placePhoto(env, p, max) {
  const noted = await removalsNoted(env);
  const files = filesOf(p.path);
  const at = nowIso();
  const [r] = await env.DB.batch([
    env.DB.prepare(`insert into profile_photos (id, profile_id, path, collection, description, visible_to, position, created_at, updated_at)
      select ?1, ?2, ?3, ?4, ?5, ?6, (select coalesce(max(position), -1) + 1 from profile_photos where profile_id = ?2), ?7, ?7
      where (select count(*) from profile_photos where profile_id = ?2) < ?8 and not exists (select 1 from profile_photos where path = ?3)
      ${noted ? 'and not exists (select 1 from media_removals where prefix in (?9, ?10) and started_at > ?11)' : ''}`)
      .bind(p.id, p.profileId, p.path, p.collection, p.description, p.visibleTo, at, max, ...(noted ? [...files, new Date(Date.now() - REMOVAL_MS).toISOString()] : [])),
    ...(noted ? [env.DB.prepare('delete from media_removals where prefix in (?1, ?2) and exists (select 1 from profile_photos where path = ?3)').bind(...files, p.path)] : []),
  ]);
  if (r.meta.changes) {
    // From here on nothing deletes the files, so this look is the last word on whether they are there.
    if (await photoFileStored(env, p.path)) return 'added';
    await env.DB.prepare('delete from profile_photos where id = ?1').bind(p.id).run();
    return 'gone';
  }
  if (await env.DB.prepare('select 1 from profile_photos where path = ?1').bind(p.path).first()) return 'there';
  const { n } = await env.DB.prepare('select count(*) as n from profile_photos where profile_id = ?1').bind(p.profileId).first();
  if (n < max) return 'gone';
  await dropPhotoFiles(env, p.path);
  return 'full';
}

/**
 * Deletes the files of an upload that never became a photo; what the storage refuses now, the 10-minute job deletes. When
 * it is a photo after all, its files stay (mediaRemovals.js asks just before deleting).
 */
async function dropPhotoFiles(env, path) {
  const files = filesOf(path);
  const notes = await removalStatements(env, files);
  if (notes.length) await env.DB.batch(notes);
  await removeFiles(env, files);
}
