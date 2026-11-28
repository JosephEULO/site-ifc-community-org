// Images on job posts (Joey, Nov 28, 2026: "Allow Jobs to have images attached", then "have it on"). Up to 5 of the
// poster's own uploads, in the order they set; anyone who may see the job may read them. Behind the job_images switch,
// which starts ON (Joey's exception for this module); with it off, jobs show no images and none can be added.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name = 'Test Person', handle, role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  handle ??= 'ji' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, tier, location) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(id, `${handle}@example.test`, name, handle, role, tier, ''),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const errors = (r) => r.body?.errors;
const canRead = async (who, path) => (await post(who, '/media/can-read', { bucket: 'post-images', path })).body.allowed;
const job = (over = {}) => ({ title: 'Gaffer for a music video', kind: 'gig', department: 'Lighting', rate: '$350/day', dates: 'April 3', location: 'Newark', remote: false,
  description: 'One day, small package, we provide the truck.', applyBy: null, ...over });
const img = (who, ext = 'webp') => `${who.id}/${crypto.randomUUID()}.${ext}`;

let admin; let fil; let fil2; let ana;
before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person({ name: 'Sue Admin', handle: 'sueadmin2', role: 'super_admin' });
  fil = await person({ name: 'Fin Filmmaker', handle: 'finfilm2', tier: 'filmmaker' });
  fil2 = await person({ name: 'Flo Filmmaker', handle: 'flofilm', tier: 'filmmaker' });
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes2' });
});
after(() => w?.mf.dispose());

test('the switch starts on (Joey: "have it on")', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'job_images'").first()).enabled, 1);
});

test('a poster adds up to 5 of their own images, in order; everyone who sees the job gets them', async () => {
  const a = img(fil); const b = img(fil, 'png'); const c = img(fil, 'jpg');
  const id = (await post(fil, '/jobs/save', { job: null, d: job({ images: [a, b, c] }) })).body;
  assert.equal(typeof id, 'string');
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [a, b, c]);
  assert.deepEqual((await get(ana, '/jobs')).body.find((j) => j.id === id).images, [a, b, c]);
  // Reorder and remove one; leaving images out of a save keeps them.
  await post(fil, '/jobs/save', { job: id, d: job({ images: [c, a] }) });
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [c, a]);
  await post(fil, '/jobs/save', { job: id, d: job({ title: 'Gaffer, two days' }) });
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [c, a]);
  // A job with none answers an empty list.
  const bare = (await post(fil, '/jobs/save', { job: null, d: job() })).body;
  assert.deepEqual((await get(ana, `/jobs/${bare}`)).body.images, []);
});

test('the checks: 5 at most, no repeats, images only, your own uploads', async () => {
  const six = Array.from({ length: 6 }, () => img(fil));
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: null, d: job({ images: six }) })), ['Add up to 5 images.']);
  const a = img(fil);
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: null, d: job({ images: [a, a] }) })), ['Those images can\'t be used.']);
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: null, d: job({ images: [`${fil.id}/${crypto.randomUUID()}.pdf`] }) })), ['Those images can\'t be used.']);
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: null, d: job({ images: 'nope' }) })), ['Those images can\'t be used.']);
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: null, d: job({ images: [img(fil2)] }) })), ['That image isn\'t yours.']);
});

test('a team edit keeps the poster\'s images and may reorder them', async () => {
  const a = img(fil); const b = img(fil);
  const id = (await post(fil, '/jobs/save', { job: null, d: job({ images: [a, b] }) })).body;
  await post(admin, '/jobs/save', { job: id, d: job({ images: [b, a] }) });
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [b, a]);
  assert.deepEqual(errors(await post(fil2, '/jobs/save', { job: id, d: job({ images: [a] }) })), ['That job isn\'t yours to edit.']);
});

test('reading the files: whoever may see the job; nobody once the job is gone or the switch is off', async () => {
  const a = img(fil);
  const id = (await post(fil, '/jobs/save', { job: null, d: job({ images: [a] }) })).body;
  assert.equal(await canRead(ana, a), true, 'a member who sees the job');
  assert.equal(await canRead(null, a), false, 'a visitor (the Job board is for members)');
  assert.equal(await canRead(ana, img(fil)), false, 'an upload on no job');
  await setModule('job_images', false);
  assert.equal(await canRead(ana, a), false, 'switch off');
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [], 'switch off: no images on the job');
  assert.deepEqual(errors(await post(fil, '/jobs/save', { job: id, d: job({ images: [a] }) })), ['Job images are switched off right now.']);
  await post(fil, '/jobs/save', { job: id, d: job({ images: [] }) });
  await setModule('job_images', true);
  assert.deepEqual((await get(ana, `/jobs/${id}`)).body.images, [a], 'an empty list with the switch off changes nothing');
  // An archived job follows the listing archive: its images go with it.
  await setModule('listing_archive', true);
  await post(fil, '/jobs/save', { job: id, d: job({ status: 'closed' }) });
  await w.db.prepare('update jobs set archived_at = ?2 where id = ?1').bind(id, new Date().toISOString()).run();
  assert.equal(await canRead(ana, a), false, 'archived: hidden from browsing members');
  assert.equal(await canRead(fil, a), true, 'archived: still the poster\'s');
  assert.equal(await canRead(admin, a), true, 'archived: the team');
  await post(fil, `/jobs/${id}/delete`);
  assert.equal((await w.db.prepare('select count(*) as n from job_images where job_id = ?1').bind(id).first()).n, 0, 'deleting the job takes its images');
  assert.equal(await canRead(admin, a), false);
  await setModule('listing_archive', false);
});
