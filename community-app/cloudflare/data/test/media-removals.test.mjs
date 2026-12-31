// Files of something that was deleted (src/mediaRemovals.js): they go with an account, whoever deletes it, and what the
// storage refuses is written down and tried again. The real Worker with every migration; made-up members and files.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { eraseStatements } from '../src/modules/operations.js';
import { portfolioFolders, removalStatements, removeFiles, runMediaRemovals } from '../src/mediaRemovals.js';

let w; let media; let boss; let theo;
const session = async (name, role = 'member') => {
  const id = crypto.randomUUID();
  const handle = 'r' + id.slice(0, 8);
  await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, 'community')").bind(id, `${handle}@example.test`, name, handle, role).run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token, handle };
};
const FILE = 'picture00001';
const store = async (who, file = FILE) => {
  await media.put(`portfolio/${who.id}/${file}.webp`, 'x', { httpMetadata: { contentType: 'image/webp' } });
  await media.put(`originals/portfolio/${who.id}/${file}.jpg`, 'x', { httpMetadata: { contentType: 'image/jpeg' } });
};
const stored = async (who) => (await media.list({ prefix: `portfolio/${who.id}/` })).objects.length + (await media.list({ prefix: `originals/portfolio/${who.id}/` })).objects.length;
const mayRead = async (who, of) => (await w.call('/media/can-read', { method: 'POST', ...(who ? { token: who.token } : {}), body: { bucket: 'portfolio', path: `${of.id}/${FILE}.webp` } })).body.allowed;
const noted = async () => (await w.db.prepare('select prefix, tries from media_removals order by prefix').all()).results;
const leave = (who) => w.call('/account/delete', { method: 'POST', token: who.token, body: { confirmHandle: who.handle } });
/** The storage on a bad day: it lists, and refuses to delete. */
const refusing = () => ({ list: (o) => media.list(o), delete: async () => { throw new Error('storage says no'); } });

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: ['MEDIA'] });
  media = await w.mf.getR2Bucket('MEDIA');
  boss = await session('Boss', 'super_admin');
  theo = await session('Theo');
});
after(() => w?.mf.dispose());

test('a member who deletes their account takes their portfolio files along, and nobody else’s', async () => {
  const una = await session('Una');
  await store(una); await store(theo);
  assert.equal(await mayRead(theo, una), true);
  assert.equal((await leave(una)).status, 200);
  assert.deepEqual([await stored(una), await stored(theo)], [0, 2]);
  assert.deepEqual(await noted(), [], 'nothing left to do');
});

test('a deleted member’s file that is still in the storage opens for the Super Admin only', async () => {
  const vic = await session('Vic');
  await w.db.prepare("insert into account_settings (profile_id, profile_visible_to) values (?1, 'everyone')").bind(vic.id).run();
  await store(vic);
  assert.deepEqual([await mayRead(theo, vic), await mayRead(null, vic)], [true, true]);
  assert.equal((await leave(vic)).status, 200);
  await store(vic); // as if the storage had kept it
  assert.deepEqual([await mayRead(theo, vic), await mayRead(null, vic), await mayRead(boss, vic)], [false, false, true]);
});

test('the trash purge takes the files along too', async () => {
  const wes = await session('Wes');
  await store(wes);
  const entry = (await w.call('/trash', { method: 'POST', token: boss.token, body: { kind: 'member', item: wes.id } })).body;
  assert.equal((await w.call(`/trash/${entry}/purge`, { method: 'POST', token: boss.token })).status, 200);
  assert.equal(await stored(wes), 0);
  assert.deepEqual(await noted(), []);
});

test('what the storage refuses stays written down and is tried again until it is gone', async () => {
  const xan = await session('Xan');
  await store(xan);
  const folders = portfolioFolders(xan.id);
  await w.db.batch(await removalStatements({ DB: w.db }, folders));
  assert.deepEqual(await removeFiles({ DB: w.db, MEDIA: refusing() }, folders), { files: 0, left: 2 });
  assert.deepEqual((await noted()).map((r) => r.tries), [1, 1]);
  assert.deepEqual((await runMediaRemovals({ DB: w.db, MEDIA: refusing() })).body, { folders: 2, files: 0, left: 2 });
  assert.equal(await stored(xan), 2);
  const run = await w.call('/senders/run', { method: 'POST', token: boss.token, body: { cron: '*/10 * * * *' } });
  assert.equal(run.body.jobs.find((j) => j.job === 'media-removals').status, 200);
  assert.deepEqual([await stored(xan), await noted()], [0, []]);
});

test('the folders are written down in the same batch as the erase, so a run cut short is finished by the job', async () => {
  const zed = await session('Zed');
  await store(zed);
  await w.db.batch(await eraseStatements({ DB: w.db }, zed.id));
  assert.deepEqual((await noted()).map((r) => r.prefix), portfolioFolders(zed.id).sort((a, b) => (a < b ? -1 : 1)));
  assert.equal(await mayRead(theo, zed), false, 'closed already, before the files are gone');
  assert.deepEqual((await runMediaRemovals({ DB: w.db, MEDIA: media })).body, { folders: 2, files: 2, left: 0 });
  assert.deepEqual([await stored(zed), await noted()], [0, []]);
});

test('only a member’s or a project’s own folder is ever emptied', async () => {
  await store(theo);
  const before = await stored(theo);
  for (const wide of ['', 'portfolio/', 'originals/', `portfolio/${theo.id}`, `resources/${theo.id}/`, `portfolio/${theo.id}/../`]) {
    assert.deepEqual(await removalStatements({ DB: w.db }, [wide]), [], wide);
    assert.deepEqual(await removeFiles({ DB: w.db, MEDIA: media }, [wide]), { files: 0, left: 0 }, wide);
  }
  await w.db.prepare("insert into media_removals (prefix, queued_at) values ('portfolio/                                        ', '2026-01-01')").run();
  assert.deepEqual((await runMediaRemovals({ DB: w.db, MEDIA: media })).body, { folders: 0, files: 0, left: 0 });
  await w.db.prepare('delete from media_removals').run();
  assert.equal(await stored(theo), before);
});

test('before its table exists, deleting an account still works and still deletes the files', async () => {
  await w.db.exec('drop table media_removals');
  const yan = await session('Yan');
  await store(yan);
  assert.equal((await leave(yan)).status, 200);
  assert.equal(await stored(yan), 0);
  assert.deepEqual((await runMediaRemovals({ DB: w.db, MEDIA: media })).body, { skipped: 'no table yet' });
});
