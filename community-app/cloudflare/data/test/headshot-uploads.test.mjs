// Photo uploads in Headshots and Gallery (PROFILE-PHOTOS-001, switch headshot_uploads, Tony Dec 31, 2026): saving a profile
// checks each new photo (switch on, the owner's own upload, really stored), removing one deletes its files, and staff can
// keep or remove a member's photos but never add one. The real Worker, with miniflare D1 and R2.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { isPhotoPath, photoPaths } from '../src/portfolioPhotos.js';

let w; let media; let n = 0;
const MOD = '00000000-0000-4000-8000-00000000b002';

async function person({ id = crypto.randomUUID(), role = 'member' } = {}) {
  const token = 'tok' + String(++n).padStart(4, '0') + 'h'.repeat(40);
  const handle = 'photo' + n;
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `${handle}@example.test`, 'Ana Reyes', handle, role, 'Newark, NJ'),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const profile = (headshots) => ({ displayName: 'Ana Reyes', pronouns: '', location: 'Newark, NJ', bio: '', openToCollaborate: true, links: [],
  portfolio: { headshots }, roles: [{ roleId: 'actor', rank: 1 }] });
const shot = (media, extra = {}) => ({ id: 'e-' + Math.random().toString(36).slice(2, 10), values: { media, ...extra } });
const save = (who, headshots, member) => w.call('/profile/save', { method: 'POST', token: who.token, body: { profile: profile(headshots), ...(member ? { member: member.id } : {}) } });
const stored = async (who) => JSON.parse((await w.db.prepare('select portfolio from profiles where id = ?1').bind(who.id).first()).portfolio).headshots ?? [];
const setSwitch = (on) => w.db.prepare("insert into community_modules (id, enabled) values ('headshot_uploads', ?1) on conflict (id) do update set enabled = ?1").bind(on ? 1 : 0).run();
/** What the media Worker stores for one upload: the WebP and its original. */
async function upload(who, fileId) {
  await media.put(`portfolio/${who.id}/${fileId}.webp`, 'webp');
  await media.put(`originals/portfolio/${who.id}/${fileId}.jpg`, 'jpg');
  return `${who.id}/${fileId}.webp`;
}
const has = async (key) => Boolean(await media.head(key));

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: { MEDIA: 'media-' + Math.random() } });
  media = await w.mf.getR2Bucket('MEDIA');
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('actor', 'Actor', 1)"),
    w.db.prepare(`insert into roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active) values
      ('actor', 'Actor', 'actor', null, '[]', '[]', '["headshots"]', 1)`),
  ]);
  await person({ id: MOD, role: 'moderator' });
});
after(() => w?.mf.dispose());

test('paths: only {member}/{fileId}.webp counts as a photo', () => {
  const me = '0123abcd-0123-4567-89ab-0123456789ab';
  assert.equal(isPhotoPath(`${me}/abcdefgh12.webp`), true);
  for (const bad of [`${me}/abc.webp`, `${me}/abcdefgh12.png`, `../${me}/abcdefgh12.webp`, 'blob:https://x/1', '', null]) assert.equal(isPhotoPath(bad), false, String(bad));
  assert.deepEqual([...photoPaths({ headshots: [{ values: { media: `${me}/abcdefgh12.webp` } }, { values: { media: '' } }], gallery: 'x' })], [`${me}/abcdefgh12.webp`]);
});

test('switch off: no new photo can be saved, and the upload check refuses the folder', async () => {
  await setSwitch(false);
  const ana = await person();
  const path = await upload(ana, 'offphoto01');
  const r = await save(ana, [shot(path)]);
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.errors, ['Photo uploads on profiles are switched off right now.']);
  const can = await w.call('/media/can-upload', { method: 'POST', token: ana.token, body: { path: `${ana.id}/portfolio/offphoto02.jpg` } });
  assert.equal(can.body.allowed, false);
  // Words only, no photo, still save as before.
  assert.equal((await save(ana, [shot('', { caption: 'Theatrical, 2026' })])).status, 200);
});

test('switch on: a member saves their own uploaded photo with a photographer credit', async () => {
  await setSwitch(true);
  const ana = await person();
  const path = await upload(ana, 'onphoto001');
  const r = await save(ana, [shot(path, { photographer: 'Jane Doe', caption: 'Theatrical, 2026' })]);
  assert.equal(r.status, 200, r.text);
  const [e] = await stored(ana);
  assert.deepEqual([e.values.media, e.values.photographer], [path, 'Jane Doe']);
  const can = await w.call('/media/can-upload', { method: 'POST', token: ana.token, body: { path: `${ana.id}/portfolio/onphoto002.jpg` } });
  assert.equal(can.body.allowed, true);
});

test('refused: someone else’s photo, a made-up path, or a file that was never stored', async () => {
  await setSwitch(true);
  const ana = await person(); const ben = await person();
  const bens = await upload(ben, 'benphoto01');
  assert.deepEqual((await save(ana, [shot(bens)])).body.errors, ['That photo can’t be used. Upload it again.']);
  assert.deepEqual((await save(ana, [shot('https://example.com/me.jpg')])).body.errors, ['That photo can’t be used. Upload it again.']);
  assert.deepEqual((await save(ana, [shot(`${ana.id}/neverstored.webp`)])).body.errors, ['That photo can’t be found. Upload it again.']);
  assert.deepEqual(await stored(ana), []);
});

test('replace and remove: the old photo’s files are deleted after the save, the kept ones stay', async () => {
  await setSwitch(true);
  const ana = await person();
  const a = await upload(ana, 'firstshot1'); const b = await upload(ana, 'secondshot');
  assert.equal((await save(ana, [shot(a), shot(b)])).status, 200);
  const c = await upload(ana, 'thirdshot1');
  // Replace a with c, keep b.
  assert.equal((await save(ana, [shot(c), shot(b)])).status, 200);
  assert.equal(await has(`portfolio/${a}`), false, 'the replaced photo is gone');
  assert.equal(await has(`originals/portfolio/${ana.id}/firstshot1.jpg`), false, 'its original too');
  assert.equal(await has(`portfolio/${b}`), true);
  assert.equal(await has(`portfolio/${c}`), true);
  // Remove every photo.
  assert.equal((await save(ana, [])).status, 200);
  assert.equal(await has(`portfolio/${b}`), false);
  assert.equal(await has(`portfolio/${c}`), false);
});

test('switch turned off later: the photos already saved stay, and the profile still saves', async () => {
  await setSwitch(true);
  const ana = await person();
  const a = await upload(ana, 'keepshot01');
  assert.equal((await save(ana, [shot(a, { photographer: 'Jane Doe' })])).status, 200);
  await setSwitch(false);
  const kept = await stored(ana);
  assert.equal((await save(ana, kept)).status, 200);
  assert.equal(await has(`portfolio/${a}`), true);
});

test('staff editing a member’s profile can keep or remove a photo but never add one', async () => {
  await setSwitch(true);
  const mod = { id: MOD, token: null };
  const t = 'tok-mod-headshots' + 'z'.repeat(30);
  await w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(t), MOD, new Date(Date.now() + 86400e3).toISOString()).run();
  mod.token = t;
  const ana = await person();
  const a = await upload(ana, 'staffshot1');
  assert.equal((await save(ana, [shot(a)])).status, 200);
  const mods = await upload(mod, 'modsphoto1');
  assert.deepEqual((await save(mod, [...(await stored(ana)), shot(mods)], ana)).body.errors, ['That photo can’t be used. Upload it again.']);
  assert.equal((await save(mod, await stored(ana), ana)).status, 200, 'keeping is fine');
  assert.equal((await save(mod, [], ana)).status, 200, 'removing is fine');
  assert.equal(await has(`portfolio/${a}`), false, 'and deletes the file');
});
