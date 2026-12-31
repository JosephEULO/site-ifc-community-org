// Photos in a profile's portfolio (Headshots and Gallery; Tony, Dec 31, 2026; switch headshot_uploads, PROFILE-PHOTOS-001).
// A member uploads a photo to the media Worker (purpose portfolio, checked there: JPG, PNG or WebP by its bytes, 10 MB,
// still), which stores portfolio/{member}/{fileId}.webp and the original under originals/portfolio/{member}/. The profile
// keeps the path, {member}/{fileId}.webp, in the entry's "media" value. Saving the profile checks every new path here, and
// after the save the files of photos that left the portfolio are deleted from MEDIA. Deleting the account deletes the
// member's whole portfolio/ folder (memberActions.js mediaPrefixes), and the nightly media backup never copies these
// folders (mediaBackup.js SKIP_PREFIXES), so a photo a member removed can't outlive their choice in a backup.
import { kitModuleOn } from './entitlements.js';

export const PHOTO_SWITCH = 'headshot_uploads';
/** The path the media Worker answers for a still portfolio upload: {member}/{fileId}.webp. */
const PHOTO_PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([A-Za-z0-9_-]{8,64})\.webp$/;
export const isPhotoPath = (v) => typeof v === 'string' && PHOTO_PATH.test(v);

/** Every photo path in a portfolio ({ sectionId: [{ id, values }] }), from each entry's "media" value. */
export function photoPaths(portfolio) {
  const out = new Set();
  for (const entries of Object.values(portfolio ?? {})) {
    for (const e of Array.isArray(entries) ? entries : []) {
      const v = e?.values?.media;
      if (isPhotoPath(v)) out.add(v);
    }
  }
  return out;
}

/** Media values a save adds that weren't on the profile before (an empty value or one already there passes). */
function addedMedia(oldPortfolio, nextPortfolio) {
  const had = new Set();
  for (const entries of Object.values(oldPortfolio ?? {})) for (const e of Array.isArray(entries) ? entries : []) if (typeof e?.values?.media === 'string') had.add(e.values.media);
  const added = [];
  for (const entries of Object.values(nextPortfolio ?? {})) {
    for (const e of Array.isArray(entries) ? entries : []) {
      const v = e?.values?.media;
      if (typeof v === 'string' && v !== '' && !had.has(v)) added.push(v);
    }
  }
  return added;
}

/**
 * The problems with the photos a save adds, as refusal words (empty when there are none). A new photo needs the switch on,
 * must be a path the media Worker gave for an upload in the profile owner's own folder (only the owner uploads there, so
 * staff editing a profile can keep or remove its photos but never add one), and must be in MEDIA when it is bound.
 */
export async function photoProblems(env, target, oldPortfolio, nextPortfolio) {
  const added = addedMedia(oldPortfolio, nextPortfolio);
  if (!added.length) return [];
  if (!(await kitModuleOn(env, PHOTO_SWITCH))) return ['Photo uploads on profiles are switched off right now.'];
  if (added.some((v) => !isPhotoPath(v) || !v.startsWith(`${target}/`))) return ['That photo can’t be used. Upload it again.'];
  if (env.MEDIA) {
    for (const v of added) if (!(await env.MEDIA.head(`portfolio/${v}`))) return ['That photo can’t be found. Upload it again.'];
  }
  return [];
}

/**
 * After a save: delete the files of the owner's photos that left the portfolio (the WebP and its original). Best effort,
 * after the database batch, so a failed save never loses a photo; answers how many objects went.
 */
export async function deleteRemovedPhotos(env, target, oldPortfolio, nextPortfolio) {
  if (!env.MEDIA) return 0;
  const kept = photoPaths(nextPortfolio);
  let n = 0;
  for (const path of photoPaths(oldPortfolio)) {
    if (kept.has(path) || !path.startsWith(`${target}/`)) continue;
    const [, owner, fileId] = PHOTO_PATH.exec(path);
    try {
      const originals = (await env.MEDIA.list({ prefix: `originals/portfolio/${owner}/${fileId}.` })).objects.map((o) => o.key);
      const keys = [`portfolio/${path}`, ...originals];
      await env.MEDIA.delete(keys);
      n += keys.length;
    } catch (e) { console.error('portfolio photo delete:', e?.message ?? e); }
  }
  return n;
}
