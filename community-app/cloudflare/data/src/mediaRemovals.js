// Emptying folders of the media storage (R2, binding MEDIA) for something that was deleted. The folders are written down
// in the same database batch as the deletion (removalStatements), emptied right after it (removeFiles), and whatever the
// storage refused is tried again by the 10-minute job until it is gone (runMediaRemovals, table media_removals).
//
// Before the table exists (migration 0078) nothing is written down, and removeFiles still does its one attempt.
import { nowIso } from './http.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** One member's (or one project's pictures') folder, or one photo of a profile, whatever its ending. Never anything wider. */
const FOLDER = new RegExp(`^(originals/)?(portfolio|post-images|project-files|feedback-files|pictures/profile|pictures/project)/(${UUID})/([A-Za-z0-9_-]{8,64}\\.)?$`);
const shape = (folder) => { const m = FOLDER.exec(folder); return m && (!m[4] || m[2] === 'portfolio') ? m : null; };
const PER_RUN = 60;

/** The folders of a member's portfolio files, the photos on their profile among them: as shown, and as uploaded. */
export const portfolioFolders = (id) => [`portfolio/${id}/`, `originals/portfolio/${id}/`];

const tableThere = async (env, name) => Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = ?1").bind(name).first());
/** Whether folders can be written down (migration 0078 ran). */
export const removalsNoted = (env) => tableThere(env, 'media_removals');
/** Whether it can be asked if a file is a photo on a profile (migration 0480 ran). Until then no single file is removed. */
const photosThere = (env) => tableThere(env, 'profile_photos');
/** A deletion that started this long ago has ended, whatever became of it. */
export const REMOVAL_MS = 5 * 60e3;
/** Only folders of that shape are ever written down or emptied; anything else is left alone, and says so in the log. */
const allowed = (folders) => folders.filter((f) => shape(f) || console.error('media removal: left a folder alone, not one of a member or project'));

/** Statements that write the folders down, for the same batch as the deletion. None before the table exists. */
export async function removalStatements(env, folders) {
  let list = allowed(folders);
  if (list.some((f) => shape(f)[4]) && !(await photosThere(env))) list = list.filter((f) => !shape(f)[4]);
  if (!list.length || !(await removalsNoted(env))) return [];
  const at = nowIso();
  return list.map((f) => env.DB.prepare('insert into media_removals (prefix, queued_at) values (?1, ?2) on conflict (prefix) do nothing').bind(f, at));
}

async function emptyFolder(bucket, prefix) {
  let n = 0;
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) { await bucket.delete(keys); n += keys.length; }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return n;
}

/**
 * What makes a folder off limits right now, as a condition for SQL (its value is ?2). A deletion can't be undone, so this is
 * asked again just before every one: a member whose account is there (their rows put back by hand, say) keeps their
 * folders, a project that is there keeps its pictures, and a file that is a photo on a profile stays. Without the photos'
 * table (profile_photos, PHOTOS-001) that can't be asked, so the file stays.
 */
async function inUse(env, folder) {
  const [, , root, id, file] = shape(folder);
  if (file) return { sql: (await photosThere(env)) ? 'exists (select 1 from profile_photos where path = ?2)' : '?2 is not null', value: `${id}/${file}webp` };
  if (root === 'pictures/project') return { sql: 'exists (select 1 from projects where id = ?2)', value: id };
  return { sql: 'exists (select 1 from profiles where id = ?2 and deleted_at is null)', value: id };
}

/**
 * Whether this folder may be emptied now. With the table, only one that is still written down: in one step, a folder in use
 * is crossed off, and any other gets the time this try began, which keeps a photo from being added from it (placePhoto).
 */
async function mayEmpty(env, folder, noted, at) {
  const use = await inUse(env, folder);
  if (!noted) return !(await env.DB.prepare(`select 1 where ?1 <> '' and ${use.sql}`).bind(folder, use.value).first());
  const res = await env.DB.batch([
    env.DB.prepare(`delete from media_removals where prefix = ?1 and ${use.sql}`).bind(folder, use.value),
    env.DB.prepare('update media_removals set tries = tries + 1, started_at = ?2 where prefix = ?1').bind(folder, at),
  ]);
  return (res.at(-1).meta.changes ?? 0) > 0;
}

/**
 * Empties these folders now and crosses off the ones that worked. Never throws: a folder that couldn't be emptied stays
 * written down for the job. A folder in use is left alone. Answers { files, left }: files deleted, folders not emptied.
 */
export async function removeFiles(env, folders) {
  let files = 0; let left = 0;
  if (!env.MEDIA || !folders.length) return { files, left: folders.length };
  for (const f of allowed(folders)) {
    let noted = false;
    const at = nowIso();
    try {
      noted = await removalsNoted(env);
      if (!(await mayEmpty(env, f, noted, at))) continue;
      files += await emptyFolder(env.MEDIA, f);
      if (noted) await env.DB.prepare('delete from media_removals where prefix = ?1').bind(f).run();
    } catch (e) {
      left += 1;
      console.error('media removal:', e?.message ?? e);
      // Only this try's own mark: another one may be under way.
      if (noted) await env.DB.prepare('update media_removals set started_at = null where prefix = ?1 and started_at = ?2').bind(f, at).run().catch(() => null);
    }
  }
  return { files, left };
}

/** The 10-minute job: what is still written down, the least tried first. Answers counts only, never a folder's name. */
export async function runMediaRemovals(env) {
  if (!env.MEDIA) return { status: 503, body: { error: 'MEDIA is not bound' } };
  if (!(await removalsNoted(env))) return { status: 200, body: { skipped: 'no table yet' } };
  const { results } = await env.DB.prepare('select prefix from media_removals order by tries, queued_at limit ?1').bind(PER_RUN).all();
  const folders = results.map((r) => r.prefix).filter((f) => shape(f));
  const r = folders.length ? await removeFiles(env, folders) : { files: 0, left: 0 };
  return { status: 200, body: { folders: folders.length, ...r } };
}
