// Incremental nightly backup of uploaded media (DEV-OPS-007): R2 bucket MEDIA (ifc-media-prod) into MEDIA_BACKUP
// (ifc-media-backup). Restore runbook: community-app/scripts/backup/MEDIA-BACKUP.md.
//
// Layout of the backup bucket:
//   current/<key>                 the latest copy of every object ever seen. Never deleted, also after the source loses it.
//   versions/<YYYY-MM-DD>/<key>   the copy that current/<key> held before that day's run replaced it (overwrites).
//   manifests/<YYYY-MM-DD>.json   what that night's run did: counts, and the keys added, changed and removed.
//   state/index.json              what the backup holds: { key: { etag, size, uploaded, gone? } }, compared each night.
//   state/run.json                the run in progress or the last one: { day, status, startedAt, finishedAt,
//                                  lastSuccessAt, added, changed, removed }.
//
// The job runs from the 10-minute cron. A night's run starts at 07:40 UTC (or at once, the first time) and each call
// does at most MAX_COPIES copies and stops taking new ones after MAX_MS, so a big night (or a failed call) simply
// continues on the next tick. Nothing here deletes anything, in either bucket. The output is counts only: no keys are
// logged; the manifests (in the private backup bucket) list them.

const MAX_COPIES = 150; // each copy is 2 to 4 R2 calls; well under 1,000 per invocation
const MAX_MS = 240_000; // stop starting copies after 4 minutes, so a call never runs into the next 10-minute tick
/** The website's sign-up photos in MEDIA (frontDoorV2.js): never backed up. */
export const SKIP_PREFIX = 'signup/';
/**
 * Never copied into the backup, which deletes nothing: the website's sign-up photos, and members' profile photos
 * (Headshots and Gallery, PROFILE-PHOTOS-001) with their originals, which are deleted when the member removes one or
 * deletes the account, so a copy here would outlive that.
 */
export const SKIP_PREFIXES = [SKIP_PREFIX, 'portfolio/', 'originals/portfolio/'];
const START_UTC_MINUTES = 7 * 60 + 40; // 07:40 UTC, after the 07:37 D1 backup dispatch
const STALE_MS = 26 * 3600e3;
const INDEX = 'state/index.json';
const RUN = 'state/run.json';
const MANIFEST = (day) => `manifests/${day}.json`;
const CURRENT = (key) => `current/${key}`;
const VERSION = (day, key) => `versions/${day}/${key}`;
// Our own notes on each copy, kept apart from the object's own custom metadata.
const META_ETAG = 'ifc-backup-src-etag';
const META_SIZE = 'ifc-backup-src-size';
const META_UPLOADED = 'ifc-backup-src-uploaded';

/**
 * Compare the source listing with the backup index. Pure: no I/O.
 * source: [{ key, etag, size, uploaded? }]. index: { [key]: { etag, size, uploaded?, gone? } }.
 * Answers { added, changed, unchanged, removed, returned }, each a sorted list of keys:
 *   added      in the source, never backed up;
 *   changed    in the source and backed up, with another etag or size (also an object that came back changed);
 *   unchanged  in the source with the same etag and size;
 *   returned   back in the source, unchanged, after it was marked gone (its copy is still in current/);
 *   removed    backed up and not gone yet, but no longer in the source.
 * An object marked gone that is still missing is in none of the lists: it was reported the night it went.
 */
export function diffMedia(source, index) {
  const out = { added: [], changed: [], unchanged: [], removed: [], returned: [] };
  const seen = new Set();
  for (const o of source) {
    seen.add(o.key);
    const had = Object.hasOwn(index, o.key) ? index[o.key] : null;
    if (!had) out.added.push(o.key);
    else if (had.etag !== o.etag || Number(had.size) !== Number(o.size)) out.changed.push(o.key);
    else if (had.gone) out.returned.push(o.key);
    else out.unchanged.push(o.key);
  }
  for (const key of Object.keys(index)) if (!seen.has(key) && !index[key].gone) out.removed.push(key);
  for (const list of Object.values(out)) list.sort();
  return out;
}

const dayOf = (at) => at.toISOString().slice(0, 10);
const minutesOf = (at) => at.getUTCHours() * 60 + at.getUTCMinutes();
const readJson = async (bucket, key, fallback) => {
  const o = await bucket.get(key);
  if (!o) return fallback;
  return JSON.parse(await o.text());
};
const writeJson = (bucket, key, value) =>
  bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } });

async function listAll(bucket, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const o of page.objects) out.push({ key: o.key, etag: o.etag, size: o.size, uploaded: o.uploaded?.toISOString?.() ?? null });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

// Copy one source object into current/<key>, keeping its HTTP and custom metadata plus our source notes. Answers the
// source's { etag, size, uploaded } as copied, or null if the object vanished between the list and the copy.
async function copyIn(env, key) {
  const src = await env.MEDIA.get(key);
  if (!src) return null;
  const put = await env.MEDIA_BACKUP.put(CURRENT(key), src.body, {
    httpMetadata: src.httpMetadata,
    customMetadata: {
      ...(src.customMetadata ?? {}),
      [META_ETAG]: src.etag, [META_SIZE]: String(src.size), [META_UPLOADED]: src.uploaded?.toISOString?.() ?? '',
    },
  });
  if (!put || put.size !== src.size) throw new Error(`copy of one object came out ${put?.size} bytes, expected ${src.size}`);
  return { etag: src.etag, size: src.size, uploaded: src.uploaded?.toISOString?.() ?? null };
}

// Before current/<key> is replaced, keep what it held under versions/<day>/<key>.
async function keepPrevious(env, day, key) {
  const old = await env.MEDIA_BACKUP.get(CURRENT(key));
  if (!old) return false;
  await env.MEDIA_BACKUP.put(VERSION(day, key), old.body, { httpMetadata: old.httpMetadata, customMetadata: old.customMetadata });
  return true;
}

/**
 * The cron job. Answers { status, body } with counts only (no keys). 503 when the buckets are not bound (every
 * environment but production).
 */
export async function runMediaBackup(env, at = new Date(), { maxCopies = MAX_COPIES, maxMs = MAX_MS, now = () => Date.now() } = {}) {
  if (!env.MEDIA || !env.MEDIA_BACKUP) return { status: 503, body: { error: 'MEDIA and MEDIA_BACKUP are not both bound' } };
  const day = dayOf(at);
  const run = await readJson(env.MEDIA_BACKUP, RUN, null);
  if (run?.day === day && run.status === 'done') return { status: 200, body: { skipped: 'done today', day } };
  const continuing = run?.day === day && run.status === 'running';
  if (!continuing && run && (run.day > day || minutesOf(at) < START_UTC_MINUTES)) return { status: 200, body: { skipped: 'not due', day } };

  const started = now();
  const state = continuing ? run : {
    day, status: 'running', startedAt: at.toISOString(), finishedAt: null,
    lastSuccessAt: run?.lastSuccessAt ?? null, added: [], changed: [], removed: [],
  };
  const index = await readJson(env.MEDIA_BACKUP, INDEX, {});
  // Website sign-up photos (signup/, frontDoorV2.js) and profile photos (portfolio/) are left out (SKIP_PREFIXES): they are
  // deleted with their card or by their member, and this backup never deletes, so a copy here would outlive that.
  const source = (await listAll(env.MEDIA, '')).filter((o) => !SKIP_PREFIXES.some((p) => o.key.startsWith(p)));
  const d = diffMedia(source, index);

  // Gone since the last run: keep the copy, mark it, list it in tonight's manifest. Back again unchanged: unmark.
  for (const key of d.removed) { index[key] = { ...index[key], gone: day }; if (!state.removed.includes(key)) state.removed.push(key); }
  for (const key of d.returned) { const { gone, ...rest } = index[key]; index[key] = rest; }

  let copies = 0; let versions = 0; let vanished = 0;
  const work = [...d.added.map((key) => [key, false]), ...d.changed.map((key) => [key, true])];
  let left = 0;
  for (let i = 0; i < work.length; i++) {
    if (copies >= maxCopies || now() - started > maxMs) { left = work.length - i; break; }
    const [key, isChange] = work[i];
    if (isChange && await keepPrevious(env, day, key)) versions++;
    const copied = await copyIn(env, key);
    copies++;
    if (!copied) { vanished++; continue; } // listed, then deleted before the copy: the next run sees it as removed
    index[key] = copied; // a fresh entry: drops any earlier gone mark
    const list = isChange ? state.changed : state.added;
    if (!list.includes(key)) list.push(key);
  }
  await writeJson(env.MEDIA_BACKUP, INDEX, index);

  if (left > 0) {
    await writeJson(env.MEDIA_BACKUP, RUN, state);
    return { status: 200, body: { day, status: 'running', copied: copies - vanished, versions, removed: d.removed.length, left } };
  }
  const finishedAt = new Date(Math.max(at.getTime(), now())).toISOString();
  const manifest = {
    day, startedAt: state.startedAt, finishedAt, source: { objects: source.length, bytes: source.reduce((n, o) => n + Number(o.size || 0), 0) },
    counts: { added: state.added.length, changed: state.changed.length, removed: state.removed.length },
    added: state.added.sort(), changed: state.changed.sort(), removed: state.removed.sort(),
    versionsPrefix: `versions/${day}/`, removedCopiesStayIn: 'current/',
  };
  await writeJson(env.MEDIA_BACKUP, MANIFEST(day), manifest);
  await writeJson(env.MEDIA_BACKUP, RUN, { ...state, status: 'done', finishedAt, lastSuccessAt: finishedAt });
  return { status: 200, body: { day, status: 'done', copied: copies - vanished, versions, ...manifest.counts, objects: source.length } };
}

/**
 * Freshness: if the last finished media backup is more than 26 hours old (or there has never been one), queue one
 * health_alert to the Super Admins; no repeat until a newer success. The caller passes the outbox helpers so this
 * module needs no imports from the email code.
 */
export async function checkMediaBackup(env, at = new Date(), { queueEmailStatement }) {
  if (!env.MEDIA_BACKUP) return { status: 503, body: { error: 'MEDIA_BACKUP is not bound' } };
  const run = await readJson(env.MEDIA_BACKUP, RUN, null);
  const last = run?.lastSuccessAt ?? null;
  const stale = last == null || at.getTime() - Date.parse(last) > STALE_MS;
  if (!stale) return { status: 200, body: { stale: false, lastOk: last, alerted: false } };
  if (await env.DB.prepare("select 1 from email_outbox where template = 'health_alert' and json_extract(data, '$.kind') = 'media_backup_stale' and created_at > ?1")
    .bind(last ?? '').first()) return { status: 200, body: { stale: true, lastOk: last, alerted: false } };
  const alerts = [last == null ? 'No nightly media backup has finished yet.'
    : `The last nightly media backup finished at ${last}, more than 26 hours ago.`];
  if (run?.status === 'running') alerts.push(`A media backup for ${run.day} started at ${run.startedAt} and has not finished.`);
  const admins = (await env.DB.prepare("select id from profiles where platform_role = 'super_admin' and deleted_at is null").all()).results;
  if (admins.length) await env.DB.batch(admins.map((a) => queueEmailStatement(env, 'health_alert', a.id, { kind: 'media_backup_stale', alerts })));
  return { status: 200, body: { stale: true, lastOk: last, alerted: admins.length > 0 } };
}
