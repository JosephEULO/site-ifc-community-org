// A photo on a profile keeps its files: the clean-up of uploads that never became a photo (src/mediaRemovals.js) and adding
// one (placePhoto) can meet at any moment. Made-up members and made-up bytes in a local storage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { removalStatements, removeFiles, runMediaRemovals } from '../src/mediaRemovals.js';
import { placePhoto } from '../src/public.js';

let w; let media; let n = 0;
const session = async (name, more = {}) => {
  const id = crypto.randomUUID();
  await w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, `${name}.${id.slice(0, 6)}@example.test`, name, 'h' + id.slice(0, 8), more.role ?? 'member', 'community').run();
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(hash, id, new Date(Date.now() + 864e5).toISOString()).run();
  return { id, token };
};
const go = (who, path, method, body) => w.call('/m/profile-photos' + path, { method: method ?? 'GET', token: who.token, ...(body ? { body } : {}) });
/** The two files a real upload leaves: the WebP that is shown, and the copy as it was uploaded. */
const uploaded = async (who) => {
  const file = `photo${String(++n).padStart(8, '0')}`;
  await media.put(`portfolio/${who.id}/${file}.webp`, 'webp', { httpMetadata: { contentType: 'image/webp' } });
  await media.put(`originals/portfolio/${who.id}/${file}.jpg`, 'jpg', { httpMetadata: { contentType: 'image/jpeg' } });
  return `${who.id}/${file}.webp`;
};
const add = async (who, more = {}) => {
  const r = await go(who, '/photos', 'POST', { path: await uploaded(who), collection: 'stills', description: '', visibleTo: 'members', ...more });
  assert.equal(r.status, 201, r.text);
  return r.body;
};
const list = (who, of) => go(who, `/members/${of.id}`);
const ids = async (who, of) => (await list(who, of)).body.photos.map((p) => p.id);

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: ['MEDIA'] });
  media = await w.mf.getR2Bucket('MEDIA');
  await w.db.prepare("insert into community_modules (id, enabled) values ('profile_photos', 1) on conflict (id) do update set enabled = 1").run();
});
after(() => w?.mf.dispose());

const foldersOf = (path) => [`portfolio/${path.replace('webp', '')}`, `originals/portfolio/${path.replace('webp', '')}`];
const waitFor = async (path) => { await w.db.batch(await removalStatements({ DB: w.db }, foldersOf(path))); };
const waiting = async () => (await w.db.prepare('select count(*) as n from media_removals').first()).n;
const bothThere = async (path) => Boolean(await media.head(`portfolio/${path}`)) && Boolean(await media.head(`originals/portfolio/${path.replace('.webp', '.jpg')}`));

test('an upload refused for want of a place, kept by a refusing storage, then added after all: the job leaves it alone', async () => {
  const una = await session('Una');
  const path = await uploaded(una);
  await waitFor(path);
  const refusing = { list: (o) => media.list(o), delete: async () => { throw new Error('storage says no'); } };
  assert.deepEqual(await removeFiles({ DB: w.db, MEDIA: refusing }, foldersOf(path)), { files: 0, left: 2 });
  assert.equal((await go(una, '/photos', 'POST', { path, collection: 'stills', description: '', visibleTo: 'members' })).status, 201);
  assert.equal(await waiting(), 0, 'adding it crossed both off');
  await waitFor(path); // written down again, as if the add had come from an older release
  assert.deepEqual((await runMediaRemovals({ DB: w.db, MEDIA: media })).body, { folders: 2, files: 0, left: 0 });
  assert.deepEqual([await bothThere(path), await waiting()], [true, 0]);
});

test('a photo can\'t be added from files that are being deleted at that moment, and can once that has ended', async () => {
  const vik = await session('Vik');
  const path = await uploaded(vik);
  const addIt = () => go(vik, '/photos', 'POST', { path, collection: 'stills', description: '', visibleTo: 'members' });
  await waitFor(path);
  let during;
  const slow = { list: async (o) => { during ??= (await addIt()).status; return media.list(o); }, delete: async () => { throw new Error('storage says no'); } };
  await removeFiles({ DB: w.db, MEDIA: slow }, foldersOf(path).slice(0, 1));
  assert.equal(during, 400);
  assert.equal((await addIt()).status, 201);
  assert.deepEqual([await bothThere(path), await waiting()], [true, 0]);
});

test('two adds of one upload at the same moment, one place left: one photo, with its files', async () => {
  const wim = await session('Wim');
  for (let i = 0; i < 39; i++) await add(wim);
  const path = await uploaded(wim);
  const body = { path, collection: 'stills', description: '', visibleTo: 'members' };
  const both = await Promise.all([go(wim, '/photos', 'POST', body), go(wim, '/photos', 'POST', body)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 400]);
  assert.deepEqual([await bothThere(path), (await ids(wim, wim)).length, await waiting()], [true, 40, 0]);
  // The same, step by step: the second one is past every check when the first one takes the place.
  const late = { id: crypto.randomUUID(), profileId: wim.id, path, collection: 'stills', description: '', visibleTo: 'members' };
  assert.equal(await placePhoto({ DB: w.db, MEDIA: media }, late, 40), 'there');
  assert.equal(await bothThere(path), true);
  // And the clean-up itself, had it been started for that file.
  await waitFor(path);
  assert.deepEqual(await removeFiles({ DB: w.db, MEDIA: media }, foldersOf(path)), { files: 0, left: 0 });
  assert.equal(await bothThere(path), true);
});

test('files that went between the look and the add leave no photo without a picture', async () => {
  const xia = await session('Xia');
  const path = await uploaded(xia);
  await media.delete(`portfolio/${path}`);
  const p = { id: crypto.randomUUID(), profileId: xia.id, path, collection: 'stills', description: '', visibleTo: 'members' };
  assert.equal(await placePhoto({ DB: w.db, MEDIA: media }, p, 40), 'gone');
  assert.deepEqual(await ids(xia, xia), []);
});
