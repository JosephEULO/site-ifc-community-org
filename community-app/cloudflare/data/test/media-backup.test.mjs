// Incremental media backup (DEV-OPS-007): the diff (new, changed, unchanged, deleted), nights in a row against an
// in-memory R2, and the real Worker (miniflare R2 and D1) through the 10-minute cron, including the freshness email.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { diffMedia, runMediaBackup } from '../src/modules/mediaBackup.js';
import { JOBS } from '../src/modules/senders.js';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { readFileSync } from 'node:fs';
import { parseJsonc } from './jsonc.mjs';

// ---------- the diff ----------

test('diff: new, changed (etag or size), unchanged, deleted', () => {
  const index = {
    'a.jpg': { etag: 'e1', size: 10 },
    'b.jpg': { etag: 'e2', size: 20 },
    'c.jpg': { etag: 'e3', size: 30 },
    'd.jpg': { etag: 'e4', size: 40 },
    'gone-before.jpg': { etag: 'e5', size: 50, gone: '2026-12-01' },
  };
  const source = [
    { key: 'a.jpg', etag: 'e1', size: 10 }, // unchanged
    { key: 'b.jpg', etag: 'e2-new', size: 20 }, // changed: etag
    { key: 'c.jpg', etag: 'e3', size: 31 }, // changed: size
    { key: 'new.jpg', etag: 'e9', size: 5 }, // new
  ];
  assert.deepEqual(diffMedia(source, index), {
    added: ['new.jpg'], changed: ['b.jpg', 'c.jpg'], unchanged: ['a.jpg'],
    removed: ['d.jpg'], // deleted from the source; gone-before.jpg was reported already and is not listed again
    returned: [],
  });
});

test('diff: an object deleted earlier that comes back is returned (same) or changed (different)', () => {
  const index = { 'x.jpg': { etag: 'e1', size: 1, gone: '2026-12-01' }, 'y.jpg': { etag: 'e2', size: 2, gone: '2026-12-01' } };
  const d = diffMedia([{ key: 'x.jpg', etag: 'e1', size: 1 }, { key: 'y.jpg', etag: 'other', size: 2 }], index);
  assert.deepEqual(d.returned, ['x.jpg']);
  assert.deepEqual(d.changed, ['y.jpg']);
  assert.deepEqual([d.added, d.removed, d.unchanged], [[], [], []]);
});

test('diff: empty source and empty index', () => {
  assert.deepEqual(diffMedia([], {}), { added: [], changed: [], unchanged: [], removed: [], returned: [] });
  assert.deepEqual(diffMedia([], { 'a': { etag: 'e', size: 1 } }).removed, ['a'], 'a source that lost everything: all removed');
});

// ---------- nights in a row, in-memory R2 ----------

// A small R2 stand-in: list (prefix, cursor, limit), get (body, text, metadata), put (string or stream), delete (recorded).
function memBucket() {
  const objs = new Map();
  const deletes = [];
  const etagOf = (buf) => createHash('md5').update(buf).digest('hex');
  const bodyOf = (buf) => new Response(buf).body;
  return {
    objs, deletes,
    async put(key, value, opts = {}) {
      const buf = typeof value === 'string' ? Buffer.from(value) : Buffer.from(await new Response(value).arrayBuffer());
      const o = { key, buf, size: buf.length, etag: etagOf(buf), uploaded: new Date(), httpMetadata: opts.httpMetadata ?? {}, customMetadata: opts.customMetadata ?? {} };
      objs.set(key, o);
      return { key, size: o.size, etag: o.etag };
    },
    async get(key) {
      const o = objs.get(key);
      if (!o) return null;
      return { ...o, body: bodyOf(o.buf), text: async () => o.buf.toString() };
    },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const keys = [...objs.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + limit).map((k) => { const o = objs.get(k); return { key: k, size: o.size, etag: o.etag, uploaded: o.uploaded }; });
      const truncated = start + limit < keys.length;
      return { objects: page, truncated, cursor: truncated ? String(start + limit) : undefined };
    },
    async delete(key) { deletes.push(key); objs.delete(key); },
  };
}
const at = (iso) => new Date(iso);
const text = async (b, key) => (await b.get(key))?.text();
const json = async (b, key) => JSON.parse(await text(b, key));

test('nights in a row: first full copy, then only new and changed; deleted kept; overwrites versioned', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket(); const env = { MEDIA, MEDIA_BACKUP };
  await MEDIA.put('avatars/a.jpg', 'A1', { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { owner: 'x' } });
  await MEDIA.put('avatars/b.jpg', 'B1', { httpMetadata: { contentType: 'image/jpeg' } });
  await MEDIA.put('covers/c.webp', 'C1');

  // Night 1: no state yet, so it starts at once (03:00), copies all three and finishes.
  const n1 = await runMediaBackup(env, at('2026-12-14T03:00:00Z'));
  assert.equal(n1.status, 200);
  assert.deepEqual([n1.body.status, n1.body.copied, n1.body.added, n1.body.changed, n1.body.removed], ['done', 3, 3, 0, 0]);
  assert.equal(await text(MEDIA_BACKUP, 'current/avatars/a.jpg'), 'A1');
  const a = MEDIA_BACKUP.objs.get('current/avatars/a.jpg');
  assert.equal(a.httpMetadata.contentType, 'image/jpeg', 'HTTP metadata kept');
  assert.equal(a.customMetadata.owner, 'x', 'the object\'s own custom metadata kept');
  assert.equal(a.customMetadata['ifc-backup-src-etag'], MEDIA.objs.get('avatars/a.jpg').etag, 'the source etag noted');
  assert.deepEqual((await json(MEDIA_BACKUP, 'manifests/2026-12-14.json')).counts, { added: 3, changed: 0, removed: 0 });
  assert.equal((await json(MEDIA_BACKUP, 'state/run.json')).status, 'done');

  // Again the same day: nothing to do.
  assert.equal((await runMediaBackup(env, at('2026-12-14T07:50:00Z'))).body.skipped, 'done today');
  // The next day before 07:40 UTC: not due yet.
  assert.equal((await runMediaBackup(env, at('2026-12-15T07:30:00Z'))).body.skipped, 'not due');

  // Night 2: b changed, c deleted, d new, a untouched.
  await MEDIA.put('avatars/b.jpg', 'B2-longer');
  MEDIA.objs.delete('covers/c.webp');
  await MEDIA.put('docs/d.pdf', 'D1');
  const putsBefore = MEDIA_BACKUP.objs.get('current/avatars/a.jpg').uploaded;
  const n2 = await runMediaBackup(env, at('2026-12-15T07:40:00Z'));
  assert.deepEqual([n2.body.status, n2.body.copied, n2.body.versions, n2.body.added, n2.body.changed, n2.body.removed], ['done', 2, 1, 1, 1, 1]);
  assert.equal(MEDIA_BACKUP.objs.get('current/avatars/a.jpg').uploaded, putsBefore, 'the unchanged object is not copied again');
  assert.equal(await text(MEDIA_BACKUP, 'current/avatars/b.jpg'), 'B2-longer', 'current holds the new version');
  assert.equal(await text(MEDIA_BACKUP, 'versions/2026-12-15/avatars/b.jpg'), 'B1', 'the overwritten version is kept under the day');
  assert.equal(await text(MEDIA_BACKUP, 'current/covers/c.webp'), 'C1', 'a deleted object stays in the backup');
  const m2 = await json(MEDIA_BACKUP, 'manifests/2026-12-15.json');
  assert.deepEqual([m2.added, m2.changed, m2.removed], [['docs/d.pdf'], ['avatars/b.jpg'], ['covers/c.webp']]);
  assert.equal((await json(MEDIA_BACKUP, 'state/index.json'))['covers/c.webp'].gone, '2026-12-15');

  // Night 3: c still missing (not listed again); then it comes back unchanged (no copy, mark cleared).
  const n3 = await runMediaBackup(env, at('2026-12-16T08:00:00Z'));
  assert.deepEqual([n3.body.copied, n3.body.removed], [0, 0], 'an object reported gone is not reported again');
  await MEDIA.put('covers/c.webp', 'C1');
  const n4 = await runMediaBackup(env, at('2026-12-17T08:00:00Z'));
  assert.equal(n4.body.copied, 0, 'it came back unchanged: the copy in current/ is already right');
  assert.equal((await json(MEDIA_BACKUP, 'state/index.json'))['covers/c.webp'].gone, undefined);

  assert.deepEqual([MEDIA.deletes, MEDIA_BACKUP.deletes], [[], []], 'nothing is ever deleted, in either bucket');
});

test('a big night is done over several calls, and its manifest lists everything', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket(); const env = { MEDIA, MEDIA_BACKUP };
  for (let i = 0; i < 5; i++) await MEDIA.put(`f/${i}.bin`, `x${i}`);
  const first = await runMediaBackup(env, at('2026-12-14T07:40:00Z'), { maxCopies: 2 });
  assert.deepEqual([first.body.status, first.body.copied, first.body.left], ['running', 2, 3]);
  assert.equal(await MEDIA_BACKUP.get('manifests/2026-12-14.json'), null, 'no manifest until the night is finished');
  const second = await runMediaBackup(env, at('2026-12-14T07:50:00Z'), { maxCopies: 2 });
  assert.deepEqual([second.body.status, second.body.left], ['running', 1]);
  const third = await runMediaBackup(env, at('2026-12-14T08:00:00Z'), { maxCopies: 2 });
  assert.equal(third.body.status, 'done');
  assert.deepEqual((await json(MEDIA_BACKUP, 'manifests/2026-12-14.json')).added, ['f/0.bin', 'f/1.bin', 'f/2.bin', 'f/3.bin', 'f/4.bin']);
  assert.equal([...MEDIA_BACKUP.objs.keys()].filter((k) => k.startsWith('current/')).length, 5);
});

test('the time budget stops a call early and the next call carries on', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket(); const env = { MEDIA, MEDIA_BACKUP };
  for (let i = 0; i < 3; i++) await MEDIA.put(`t/${i}`, `y${i}`);
  let clock = 0;
  const r = await runMediaBackup(env, at('2026-12-14T07:40:00Z'), { maxMs: 100, now: () => (clock += 60) });
  assert.equal(r.body.status, 'running');
  assert.ok(r.body.left > 0);
  const r2 = await runMediaBackup(env, at('2026-12-14T07:50:00Z'));
  assert.equal(r2.body.status, 'done');
});

test('an object deleted between the listing and its copy is skipped, not an error', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket();
  await MEDIA.put('keep', 'k'); await MEDIA.put('vanish', 'v');
  const realGet = MEDIA.get.bind(MEDIA);
  MEDIA.get = async (key) => (key === 'vanish' ? null : realGet(key));
  const r = await runMediaBackup({ MEDIA, MEDIA_BACKUP }, at('2026-12-14T07:40:00Z'));
  assert.deepEqual([r.status, r.body.status, r.body.copied], [200, 'done', 1]);
  assert.equal(await MEDIA_BACKUP.get('current/vanish'), null);
});

test('the website sign-up photos (signup/) are never copied into the backup, which never deletes', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket();
  await MEDIA.put('pictures/profile/x/avatar/800/a.jpg', 'P');
  await MEDIA.put('signup/0123abcd-0123-4567-89ab-0123456789ab.jpg', 'S');
  await MEDIA.put('signupish/x.jpg', 'Q');
  const r = await runMediaBackup({ MEDIA, MEDIA_BACKUP }, at('2026-12-14T07:40:00Z'));
  assert.deepEqual([r.body.status, r.body.copied], ['done', 2]);
  assert.ok(![...MEDIA_BACKUP.objs.keys()].some((k) => k.includes('signup/')), 'no sign-up photo in the backup');
  assert.ok(!JSON.stringify(await json(MEDIA_BACKUP, 'state/index.json')).includes('signup/'));
  assert.equal(await text(MEDIA_BACKUP, 'current/signupish/x.jpg'), 'Q', 'only the exact signup/ folder is left out');
});

test('members’ profile photos (portfolio/ and their originals) are never copied into the backup (PROFILE-PHOTOS-001)', async () => {
  const MEDIA = memBucket(); const MEDIA_BACKUP = memBucket();
  const me = '0123abcd-0123-4567-89ab-0123456789ab';
  await MEDIA.put('post-images/' + me + '/p1234567.webp', 'P');
  await MEDIA.put('portfolio/' + me + '/h1234567.webp', 'H');
  await MEDIA.put('originals/portfolio/' + me + '/h1234567.jpg', 'O');
  await MEDIA.put('originals/post-images/' + me + '/p1234567.jpg', 'Q');
  const r = await runMediaBackup({ MEDIA, MEDIA_BACKUP }, at('2026-12-14T07:40:00Z'));
  assert.deepEqual([r.body.status, r.body.copied], ['done', 2]);
  assert.ok(![...MEDIA_BACKUP.objs.keys()].some((k) => k.includes('portfolio/')), 'no profile photo in the backup');
  assert.ok(!JSON.stringify(await json(MEDIA_BACKUP, 'state/index.json')).includes('portfolio/'));
  assert.equal(await text(MEDIA_BACKUP, 'current/originals/post-images/' + me + '/p1234567.jpg'), 'Q', 'other originals are still copied');
});

test('without both buckets the job does nothing (503)', async () => {
  assert.equal((await runMediaBackup({}, new Date())).status, 503);
  assert.equal((await runMediaBackup({ MEDIA: memBucket() }, new Date())).status, 503);
});

test('the jobs are on the 10-minute cron, after the database backup check', () => {
  const ten = JOBS['*/10 * * * *'];
  assert.ok(ten.indexOf('media-backup') > ten.indexOf('backup-check'));
  assert.ok(ten.indexOf('media-backup-check') > ten.indexOf('media-backup'));
});

test('config: only production binds the backup bucket, next to its own media bucket', () => {
  const cfg = parseJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(cfg.env.production.r2_buckets, [
    { binding: 'MEDIA', bucket_name: 'ifc-media-prod' },
    { binding: 'MEDIA_BACKUP', bucket_name: 'ifc-media-backup' },
    // No separate sign-up photo bucket (owner, Dec 19, 2026): they are in MEDIA under signup/, and never backed up.
  ]);
  for (const [name, env] of Object.entries({ dev: cfg, ...cfg.env })) {
    if (name === 'production') continue;
    assert.ok(!(env.r2_buckets ?? []).some((b) => b.binding === 'MEDIA_BACKUP' || b.bucket_name === 'ifc-media-backup'), `${name} must not touch the backup`);
  }
});

// ---------- the real Worker: miniflare R2 and D1 through the cron ----------

let w; let admin;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: { MEDIA: 'mb-src-' + Math.random(), MEDIA_BACKUP: 'mb-dst-' + Math.random() } });
  const id = crypto.randomUUID(); const token = 'mbk' + 'q'.repeat(44);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'sa@example.test', 'Test Admin', 'mbkadmin', 'super_admin')").bind(id),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  admin = { id, token };
});
after(async () => { await w?.mf.dispose(); });
const tick = () => w.call('/senders/run', { method: 'POST', token: admin.token, body: { cron: '*/10 * * * *' } });
const job = (r, name) => r.body.jobs.find((j) => j.job === name);
const mediaAlerts = async () => (await w.db.prepare("select data from email_outbox where template = 'health_alert' and json_extract(data, '$.kind') = 'media_backup_stale'").all()).results;

test('real Worker: the first tick copies the bucket; the check stays quiet while fresh', async () => {
  const src = await w.mf.getR2Bucket('MEDIA'); const dst = await w.mf.getR2Bucket('MEDIA_BACKUP');
  await src.put('avatars/one.jpg', 'one', { httpMetadata: { contentType: 'image/jpeg' } });
  await src.put('covers/two.webp', 'two-two');
  const r = await tick();
  assert.equal(r.status, 200);
  assert.equal(job(r, 'media-backup').status, 200);
  assert.equal(job(r, 'media-backup-check').status, 200);
  assert.equal(await (await dst.get('current/avatars/one.jpg')).text(), 'one');
  assert.equal((await dst.get('current/avatars/one.jpg')).httpMetadata.contentType, 'image/jpeg');
  assert.equal((await dst.list({ prefix: 'manifests/' })).objects.length, 1);
  assert.equal((await mediaAlerts()).length, 0, 'just finished: no alert');
});

test('real Worker: more than 26 hours since the last finish -> one alert, then no repeat', async () => {
  const dst = await w.mf.getR2Bucket('MEDIA_BACKUP');
  // A run state far ahead (so the job is not due) whose last success is 30 hours old.
  const old = new Date(Date.now() - 30 * 3600e3).toISOString();
  await dst.put('state/run.json', JSON.stringify({ day: '9999-12-31', status: 'done', lastSuccessAt: old, startedAt: old, finishedAt: old, added: [], changed: [], removed: [] }));
  await tick();
  const first = await mediaAlerts();
  assert.equal(first.length, 1);
  assert.match(JSON.parse(first[0].data).alerts[0], /more than 26 hours ago/);
  await tick();
  assert.equal((await mediaAlerts()).length, 1, 'no repeat until a newer success');
});

test('real Worker: without the backup bucket both jobs answer 503 (staging, dev, rehearsal)', async () => {
  const bare = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  try {
    const id = crypto.randomUUID(); const token = 'mbz' + 'q'.repeat(44);
    await bare.db.batch([
      bare.db.prepare("insert into profiles (id, email, display_name, handle, platform_role) values (?1, 'sb@example.test', 'Test Admin', 'mbzadmin', 'super_admin')").bind(id),
      bare.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
      bare.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const r = await bare.call('/senders/run', { method: 'POST', token, body: { cron: '*/10 * * * *' } });
    assert.equal(job(r, 'media-backup').status, 503);
    assert.equal(job(r, 'media-backup-check').status, 503);
  } finally { await bare.mf.dispose(); }
});
