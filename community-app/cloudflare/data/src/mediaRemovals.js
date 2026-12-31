// Emptying folders of the media storage (R2, binding MEDIA) for something that was deleted. The folders are written down
// in the same database batch as the deletion (removalStatements), emptied right after it (removeFiles), and whatever the
// storage refused is tried again by the 10-minute job until it is gone (runMediaRemovals, table media_removals).
//
// Before the table exists (migration 0078) nothing is written down, and removeFiles still does its one attempt.
import { nowIso } from './http.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** One member's (or one project's pictures') folder, or one file in it whatever its ending. Never anything wider. */
const FOLDER = new RegExp(`^(originals/)?(portfolio|post-images|project-files|feedback-files|pictures/profile|pictures/project)/${UUID}/([A-Za-z0-9_-]{8,64}\\.)?$`);
const PER_RUN = 60;

/** The folders of a member's portfolio files, the photos on their profile among them: as shown, and as uploaded. */
export const portfolioFolders = (id) => [`portfolio/${id}/`, `originals/portfolio/${id}/`];

const tableThere = async (env) => Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'media_removals'").first());
/** Only folders of that shape are ever written down or emptied; anything else is left alone, and says so in the log. */
const allowed = (folders) => folders.filter((f) => FOLDER.test(f) || console.error('media removal: left a folder alone, not one of a member or project'));

/** Statements that write the folders down, for the same batch as the deletion. None before the table exists. */
export async function removalStatements(env, folders) {
  const list = allowed(folders);
  if (!list.length || !(await tableThere(env))) return [];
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
 * Empties these folders now and crosses off the ones that worked. Never throws: a folder that couldn't be emptied stays
 * written down for the job. Answers { files, left }: files deleted, folders not emptied.
 */
export async function removeFiles(env, folders) {
  let files = 0; let left = 0;
  if (!env.MEDIA || !folders.length) return { files, left: folders.length };
  const noted = await tableThere(env).catch(() => false);
  for (const f of allowed(folders)) {
    try {
      files += await emptyFolder(env.MEDIA, f);
      if (noted) await env.DB.prepare('delete from media_removals where prefix = ?1').bind(f).run();
    } catch (e) {
      left += 1;
      console.error('media removal:', e?.message ?? e);
      if (noted) await env.DB.prepare('update media_removals set tries = tries + 1, tried_at = ?2 where prefix = ?1').bind(f, nowIso()).run().catch(() => null);
    }
  }
  return { files, left };
}

/** The 10-minute job: what is still written down, the least tried first. Answers counts only, never a folder's name. */
export async function runMediaRemovals(env) {
  if (!env.MEDIA) return { status: 503, body: { error: 'MEDIA is not bound' } };
  if (!(await tableThere(env))) return { status: 200, body: { skipped: 'no table yet' } };
  const { results } = await env.DB.prepare('select prefix from media_removals order by tries, queued_at limit ?1').bind(PER_RUN).all();
  const folders = results.map((r) => r.prefix).filter((f) => FOLDER.test(f));
  const r = folders.length ? await removeFiles(env, folders) : { files: 0, left: 0 };
  return { status: 200, body: { folders: folders.length, ...r } };
}
