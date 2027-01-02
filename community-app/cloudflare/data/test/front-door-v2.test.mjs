// Front door v2 (migrations/0062_front_door_v2.sql, src/modules/frontDoorV2.js; owner, Dec 18, 2026: "One front door",
// part 2). Switch front_door_v2, a feature of onboarding, off to start. The website's card can bring a photo (since Dec 19,
// 2026 in the community's own MEDIA bucket, private folder signup/), a short bio and pronouns. The copy carries them whatever the switch (PHOTO-001); on:
// the Super Admin sees them, and the claim after joining moves the photo into the new member's empty picture (the signup/
// original is deleted), fills empty bio and pronouns and marks the answered setup steps. A daily backstop deletes leftovers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker } from './helpers.mjs';
import { parseJsonc } from './jsonc.mjs';
import { sha256Hex } from '../src/actor.js';
import { syncFrontSiteSignups } from '../src/modules/frontSiteSync.js';
import { cardExtras, carryCardIntoProfile, runSignupPhotoCleanup, ORPHAN_GRACE_MS, CLAIMED_KEEP_MS } from '../src/modules/frontDoorV2.js';
import { runScheduled } from '../src/modules/senders.js';

let w; let front; let photos; let media;
let n = 0;

const FRONT_TABLE = `create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
  last_name text not null, role text not null, role_other text not null default '', country text not null, state text not null default '',
  city text not null, work_link text not null default '', why_joining text not null default '[]', created_at text not null default '2026-12-18T10:00:00.000Z',
  country_name text not null default '', place_label text not null default '', consent text not null default 'launch-v1', unsubscribed_at text,
  photo_key text, bio text, pronouns text)`;

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
const key = () => `signup/${crypto.randomUUID()}.jpg`;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const tok = (c) => c.repeat(64);

async function person({ role = 'member', email, extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'fdv2' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, email ?? `fd${n}@example.test`, 'Nia Reyes', 'fd' + n, role, '', new Date().toISOString()),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}

/** A community card with a live invite link and the v2 fields. */
async function card({ email, token, photo = null, bio = null, pronouns = null }) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, state, city, why_joining, status,
      invite_token, invite_expires_at, photo_key, bio, pronouns) values (?1, ?2, 'Nia', 'Reyes', 'Director', 'United States', 'New Jersey',
      'Newark', '[]', 'invited', ?3, ?4, ?5, ?6, ?7)`)
    .bind(id, email, token, new Date(Date.now() + 86400e3).toISOString(), photo, bio, pronouns).run();
  return id;
}

before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' },
    d1: { FRONT_DB: 'front-db-' + Math.random(), FRONT_OLD: 'front-old-' + Math.random() },
    r2: { MEDIA: 'media-' + Math.random() },
  });
  front = await w.mf.getD1Database('FRONT_DB');
  media = await w.mf.getR2Bucket('MEDIA');
  photos = media; // the sign-up photos are in MEDIA (signup/)
  await front.prepare(FRONT_TABLE).run();
  await w.db.prepare("insert or ignore into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)").run();
  await w.db.prepare("insert or ignore into roles (id, label, category_id, aliases, active, custom) values ('director', 'Director', 'crew', '[]', 1, 0)").run();
  await setModule('onboarding', true);
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off and adds the three card columns', async () => {
  assert.equal((await first("select enabled from community_modules where id = 'front_door_v2'")).enabled, 0);
  const cols = (await w.db.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  for (const c of ['photo_key', 'bio', 'pronouns']) assert.ok(cols.includes(c), c);
});

test('cardExtras: a key of the right shape, bio up to 160 and pronouns up to 40, else null', () => {
  const k = 'signup/0123abcd-0123-4567-89ab-0123456789ab.jpg';
  const kp = 'signup/0123abcd-0123-4567-89ab-0123456789ab.png';
  assert.equal(cardExtras({ photo_key: k }).photo_key, k);
  assert.equal(cardExtras({ photo_key: kp }).photo_key, kp);
  for (const bad of ['signup/../x.jpg', 'other/' + crypto.randomUUID() + '.jpg', `signup/${crypto.randomUUID()}.gif`, `signup/${crypto.randomUUID().toUpperCase()}.jpg`, 42, ''])
    assert.equal(cardExtras({ photo_key: bad }).photo_key, null, String(bad));
  assert.equal(cardExtras({ bio: ' Hi there ' }).bio, 'Hi there');
  assert.equal(cardExtras({ bio: 'x'.repeat(160) }).bio.length, 160);
  assert.equal(cardExtras({ bio: 'x'.repeat(161) }).bio, null);
  assert.equal(cardExtras({ pronouns: 'she/her' }).pronouns, 'she/her');
  assert.equal(cardExtras({ pronouns: 'y'.repeat(41) }).pronouns, null);
  assert.deepEqual(cardExtras({}), { photo_key: null, bio: null, pronouns: null });
});

let offCard = null; // the card copied while the switch was off, picked up again once it is on

test('off: the copy still carries the photo key, bio and pronouns (PHOTO-001), but the list is as before, the photo route is 404 and the claim fills nothing more', async () => {
  const k = key();
  await photos.put(k, JPEG);
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, photo_key, bio, pronouns)
    values ('off1@example.test', 'Ola', 'Fey', 'director', 'US', 'Austin', ?1, ' Makes shorts. ', 'they/them')`).bind(k).run();
  await syncFrontSiteSignups({ DB: w.db, FRONT_DB: front });
  const c = await first("select * from onboarding_signups where email = 'off1@example.test'");
  assert.equal(c.photo_key, k, 'carried while off: not lost');
  assert.equal(c.bio, 'Makes shorts.'); assert.equal(c.pronouns, 'they/them');
  offCard = { id: c.id, key: k };

  const boss = await person({ role: 'super_admin' });
  const list = await w.call('/admin/onboarding', { token: boss.token });
  const row = list.body.cards.find((x) => x.id === c.id);
  assert.ok(!('bio' in row) && !('pronouns' in row) && !('has_photo' in row) && !('photo_key' in row));
  assert.equal((await w.call(`/admin/onboarding/${c.id}/photo`, { token: boss.token })).status, 404);

  const me = await person({ email: 'offclaim@example.test' });
  await card({ email: 'offclaim@example.test', token: tok('1'), photo: k, bio: 'Hello', pronouns: 'she/her' });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('1') } })).body, true);
  const p = await first('select avatar, bio, pronouns, onboarding_done from profiles where id = ?1', me.id);
  assert.equal(p.avatar, null); assert.equal(p.bio, ''); assert.equal(p.pronouns, null);
  assert.deepEqual(JSON.parse(p.onboarding_done), []);
});

test('turning the switch on: a photo copied while it was off shows in Admin, and the claim moves it into the avatar', async () => {
  assert.ok(offCard, 'the off test ran first');
  await setModule('front_door_v2', true);
  const boss = await person({ role: 'super_admin' });
  const row = (await w.call('/admin/onboarding', { token: boss.token })).body.cards.find((x) => x.id === offCard.id);
  assert.equal(row.has_photo, true); assert.equal(row.bio, 'Makes shorts.'); assert.equal(row.pronouns, 'they/them');
  assert.ok(!('photo_key' in row));
  const res = await w.mf.dispatchFetch(`https://data.local/admin/onboarding/${offCard.id}/photo`, { headers: { Authorization: 'Bearer ' + boss.token } });
  assert.equal(res.status, 200);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), JPEG);

  await w.db.prepare("update onboarding_signups set status = 'invited', invite_token = ?2, invite_expires_at = ?3 where id = ?1")
    .bind(offCard.id, tok('0'), new Date(Date.now() + 86400e3).toISOString()).run();
  const me = await person({ email: 'off1@example.test' });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('0') } })).body, true);
  const p = await first('select avatar, bio, pronouns from profiles where id = ?1', me.id);
  assert.ok(p.avatar, 'the photo became the avatar');
  assert.equal(p.bio, 'Makes shorts.'); assert.equal(p.pronouns, 'they/them');
  assert.equal(await photos.head(offCard.key), null, 'the sign-up original was moved, not kept twice');
  assert.equal((await first('select photo_key from onboarding_signups where id = ?1', offCard.id)).photo_key, null);
  await setModule('front_door_v2', false);
});

test('on: the copy carries the photo key, bio and pronouns, and drops a bad key or text that is too long', async () => {
  await setModule('front_door_v2', true);
  const good = key();
  await front.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, photo_key, bio, pronouns) values
    ('on1@example.test', 'Ana', 'Lu', 'director', 'US', 'Austin', ?1, ' Shoots docs. ', 'she/her'),
    ('on2@example.test', 'Ben', 'Ko', 'director', 'US', 'Austin', 'signup/../../etc.jpg', ?2, ?3)`).bind(good, 'z'.repeat(161), 'q'.repeat(41)).run();
  const r = await syncFrontSiteSignups({ DB: w.db, FRONT_DB: front });
  assert.equal(r.body.copied, 2);
  const a = await first("select photo_key, bio, pronouns from onboarding_signups where email = 'on1@example.test'");
  assert.deepEqual({ ...a }, { photo_key: good, bio: 'Shoots docs.', pronouns: 'she/her' });
  const b = await first("select photo_key, bio, pronouns from onboarding_signups where email = 'on2@example.test'");
  assert.deepEqual({ ...b }, { photo_key: null, bio: null, pronouns: null });
});

test('on: a front table without the new columns still copies; its cards come without them', async () => {
  const old = await w.mf.getD1Database('FRONT_OLD');
  await old.prepare(`create table onboarding_signups ( id integer primary key autoincrement, email text not null unique, first_name text not null,
    last_name text not null, role text not null, role_other text not null default '', country text not null, state text not null default '',
    city text not null, work_link text not null default '', why_joining text not null default '[]', created_at text, country_name text not null default '',
    place_label text not null default '', consent text not null default 'launch-v1', unsubscribed_at text)`).run();
  await old.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city) values ('older@example.test', 'Old', 'Site', 'director', 'US', 'Austin')`).run();
  const keep = (await first('select last_front_id as n from front_site_sync where id = 1')).n;
  await w.db.prepare('update front_site_sync set last_front_id = 0 where id = 1').run();
  const r = await syncFrontSiteSignups({ DB: w.db, FRONT_DB: old });
  await w.db.prepare('update front_site_sync set last_front_id = ?1 where id = 1').bind(keep).run();
  assert.equal(r.status, 200);
  const c = await first("select photo_key, bio, pronouns from onboarding_signups where email = 'older@example.test'");
  assert.deepEqual({ ...c }, { photo_key: null, bio: null, pronouns: null });
});

test('the photo route: Super Admin only; streams the photo uncached; 404 with no photo, an unknown card or a missing file', async () => {
  const boss = await person({ role: 'super_admin' });
  const mod = await person({ role: 'moderator' });
  const k = key();
  await photos.put(k, JPEG);
  const id = await card({ email: 'route@example.test', token: tok('2'), photo: k });
  const none = await card({ email: 'route2@example.test', token: tok('3') });
  const missing = await card({ email: 'route3@example.test', token: tok('4'), photo: key() });

  assert.equal((await w.call(`/admin/onboarding/${id}/photo`)).status, 401);
  assert.equal((await w.call(`/admin/onboarding/${id}/photo`, { token: mod.token })).status, 403);
  const res = await w.mf.dispatchFetch(`https://data.local/admin/onboarding/${id}/photo`, { headers: { Authorization: 'Bearer ' + boss.token } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), JPEG);
  for (const x of [none, missing, crypto.randomUUID(), 'not-a-uuid']) assert.equal((await w.call(`/admin/onboarding/${x}/photo`, { token: boss.token })).status, 404, x);

  const list = await w.call('/admin/onboarding', { token: boss.token });
  const row = list.body.cards.find((c) => c.id === id);
  assert.equal(row.has_photo, true);
  assert.ok(!('photo_key' in row), 'the key itself never leaves the data service');
});

test('remove deletes the card’s sign-up photo from MEDIA', async () => {
  const boss = await person({ role: 'super_admin' });
  const k = key();
  await photos.put(k, JPEG);
  const id = await card({ email: 'gone@example.test', token: tok('5'), photo: k });
  const r = await w.call('/admin/onboarding/remove', { method: 'POST', token: boss.token, body: { signup: id } });
  assert.equal(r.body, true);
  assert.equal(await photos.head(k), null);
  assert.equal((await w.call('/admin/onboarding/remove', { method: 'POST', token: boss.token, body: { signup: id } })).body, false);
});

test('claim: the photo becomes the avatar in MEDIA, bio and pronouns fill empty ones, the answered steps are done', async () => {
  const k = key();
  await photos.put(k, JPEG);
  const me = await person({ email: 'carry@example.test' });
  await card({ email: 'carry@example.test', token: tok('6'), photo: k, bio: 'Writer and editor.', pronouns: 'she/her' });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('6') } })).body, true);
  const p = await first('select avatar, bio, pronouns, location, onboarding_done from profiles where id = ?1', me.id);
  const avatar = JSON.parse(p.avatar);
  assert.match(avatar.path, new RegExp(`^profile/${me.id}/avatar/800/[0-9a-f-]{36}\\.jpg$`));
  assert.deepEqual({ ...avatar, path: 'x' }, { path: 'x', focusX: 50, focusY: 50, zoom: 1 });
  const stored = await media.get('pictures/' + avatar.path);
  assert.deepEqual(new Uint8Array(await stored.arrayBuffer()), JPEG);
  assert.equal(stored.httpMetadata.contentType, 'image/jpeg');
  const file = avatar.path.split('/').pop();
  assert.ok(await media.head(`originals/pictures/profile/${me.id}/avatar/${file}`));
  assert.equal(p.bio, 'Writer and editor.');
  assert.equal(p.pronouns, 'she/her');
  assert.equal(p.location, 'Newark, New Jersey');
  assert.deepEqual(JSON.parse(p.onboarding_done).sort(), ['basics', 'bio', 'photo', 'roles']);
  // A move: the signup/ original is gone and the card no longer points at it.
  assert.equal(await photos.head(k), null, 'the sign-up original is deleted once copied');
  assert.equal((await first("select photo_key from onboarding_signups where email = 'carry@example.test'")).photo_key, null);
  // Claimed once: a second call does nothing.
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('6') } })).body, false);
});

test('claim: never replaces an avatar, a bio or pronouns the member already has; long pronouns are not carried', async () => {
  const k = key();
  await photos.put(k, JPEG);
  const mine = JSON.stringify({ path: 'profile/x/avatar/800/mine.webp', focusX: 50, focusY: 50, zoom: 1 });
  const me = await person({ email: 'keep@example.test', extra: { avatar: mine, bio: 'My own words.', pronouns: 'he/him' } });
  await card({ email: 'keep@example.test', token: tok('7'), photo: k, bio: 'Card words.', pronouns: 'they/them' });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('7') } })).body, true);
  const p = await first('select avatar, bio, pronouns, onboarding_done from profiles where id = ?1', me.id);
  assert.equal(p.avatar, mine); assert.equal(p.bio, 'My own words.'); assert.equal(p.pronouns, 'he/him');
  assert.ok(!JSON.parse(p.onboarding_done).includes('photo'), 'no photo was copied');
  assert.equal((await media.list({ prefix: `pictures/profile/${me.id}/` })).objects.length, 0);
  // Not used, so the sign-up original goes at the claim, and the card forgets it.
  assert.equal(await photos.head(k), null, 'the unused sign-up original is deleted');
  assert.equal((await first("select photo_key from onboarding_signups where email = 'keep@example.test'")).photo_key, null);

  const you = await person({ email: 'longpro@example.test' });
  await card({ email: 'longpro@example.test', token: tok('8'), pronouns: 'p'.repeat(35) });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: you.token, body: { invite: tok('8') } })).body, true);
  assert.equal((await first('select pronouns from profiles where id = ?1', you.id)).pronouns, null);
});

test('claim: a valid PNG photo is copied; a photo that is not a JPEG/PNG or is too big is not used', async () => {
  const pngKey = `signup/${crypto.randomUUID()}.png`;
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  await photos.put(pngKey, pngBytes, { httpMetadata: { contentType: 'image/png' } });
  const pngUser = await person({ email: 'validpng@example.test' });
  await card({ email: 'validpng@example.test', token: tok('p'), photo: pngKey });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: pngUser.token, body: { invite: tok('p') } })).body, true);
  const pngAvatar = JSON.parse((await first('select avatar from profiles where id = ?1', pngUser.id)).avatar);
  assert.match(pngAvatar.path, new RegExp(`^profile/${pngUser.id}/avatar/800/[0-9a-f-]{36}\\.png$`));
  assert.equal(await photos.head(pngKey), null, 'copied and deleted');

  const k = key();
  await photos.put(k, new TextEncoder().encode('GIF89a...'));
  const me = await person({ email: 'gif@example.test' });
  await card({ email: 'gif@example.test', token: tok('9'), photo: k });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('9') } })).body, true);
  assert.equal((await first('select avatar from profiles where id = ?1', me.id)).avatar, null);
  assert.ok(await photos.head(k), 'not copied, so not deleted');
  const big = key();
  const bytes = new Uint8Array(300 * 1024 + 1); bytes.set([0xff, 0xd8, 0xff]);
  await photos.put(big, bytes);
  const you = await person({ email: 'big@example.test' });
  await card({ email: 'big@example.test', token: tok('b'), photo: big });
  assert.equal((await w.call('/onboarding/claim', { method: 'POST', token: you.token, body: { invite: tok('b') } })).body, true);
  assert.equal((await first('select avatar from profiles where id = ?1', you.id)).avatar, null);
  assert.ok(await photos.head(big), 'not copied, so not deleted');
});

test('claim: when the copy fails, the sign-up original is never deleted (a retry or the backstop can still use it)', async () => {
  const k = key();
  await photos.put(k, JPEG);
  const me = await person({ email: 'copyfail@example.test' });
  const cid = await card({ email: 'copyfail@example.test', token: tok('c'), photo: k });
  const deleted = [];
  // MEDIA whose writes fail (the copy into the picture folders), reads and deletes recorded.
  const broken = { get: (x) => media.get(x), head: (x) => media.head(x), put: async () => { throw new Error('R2 write failed'); }, delete: async (x) => { deleted.push(x); } };
  const card0 = await first('select * from onboarding_signups where id = ?1', cid);
  const did = await carryCardIntoProfile({ ...w.env, DB: w.db, MEDIA: broken }, me.id, card0);
  assert.equal(did.photo, false);
  assert.equal(did.photoDeleted, false);
  assert.deepEqual(deleted, []);
  assert.ok(await photos.head(k));
  assert.equal((await first('select photo_key from onboarding_signups where id = ?1', cid)).photo_key, k);
  assert.equal((await first('select avatar from profiles where id = ?1', me.id)).avatar, null);
});

test('staging, rehearsal, dev: their own MEDIA has no sign-up photos, so no photo anywhere, but bio, pronouns and steps still carry', async () => {
  const w2 = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, r2: { MEDIA: 'media2-' + Math.random() } });
  try {
    await w2.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1), ('front_door_v2', 1)").run();
    const mk = async (email, role) => {
      const id = crypto.randomUUID(); const token = 'nofp' + email.length + 'k'.repeat(44) + role.length;
      await w2.db.batch([
        w2.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, email, 'Pat Lee', 'h' + email.length + role.length, role, ''),
        w2.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
      ]);
      return { id, token };
    };
    const boss = await mk('boss@example.test', 'super_admin');
    const me = await mk('np@example.test', 'member');
    const cid = crypto.randomUUID();
    await w2.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, invite_token,
      invite_expires_at, photo_key, bio, pronouns) values (?1, 'np@example.test', 'Pat', 'Lee', 'Editor', 'United States', 'Austin', '[]', 'invited', ?2, ?3, ?4, 'Edits.', 'he/him')`)
      .bind(cid, tok('a'), new Date(Date.now() + 86400e3).toISOString(), key()).run();
    assert.equal((await w2.call(`/admin/onboarding/${cid}/photo`, { token: boss.token })).status, 404);
    const list = await w2.call('/admin/onboarding', { token: boss.token });
    // The card has a key but the object is not in this MEDIA: the list may offer it (a key and a bucket), the route answers
    // 404 and the screen keeps the initials (CardAvatar.tsx); the claim copies nothing and deletes nothing.
    assert.equal(list.body.cards.find((c) => c.id === cid).has_photo, true);
    assert.equal((await w2.call('/onboarding/claim', { method: 'POST', token: me.token, body: { invite: tok('a') } })).body, true);
    const p = await w2.db.prepare('select avatar, bio, pronouns, onboarding_done from profiles where id = ?1').bind(me.id).first();
    assert.equal(p.avatar, null); assert.equal(p.bio, 'Edits.'); assert.equal(p.pronouns, 'he/him');
    assert.deepEqual(JSON.parse(p.onboarding_done).sort(), ['basics', 'bio']);
    const other = crypto.randomUUID();
    await w2.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, photo_key)
      values (?1, 'x@example.test', 'X', 'Y', 'Director', 'US', 'Austin', '[]', ?2)`).bind(other, key()).run();
    assert.equal((await w2.call('/admin/onboarding/remove', { method: 'POST', token: boss.token, body: { signup: other } })).body, true);
  } finally { await w2.mf.dispose(); }
});

test('config: no separate photo bucket anywhere; production reads sign-up photos from its own MEDIA (ifc-media-prod)', () => {
  const cfg = parseJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  for (const [name, env] of Object.entries({ dev: cfg, ...cfg.env })) {
    assert.ok(!(env.r2_buckets ?? []).some((b) => b.binding === 'FRONT_PHOTOS' || b.bucket_name === 'ifc-front-signup-photos'), `${name} must not bind the old photo bucket`);
  }
  assert.ok(cfg.env.production.r2_buckets.some((b) => b.binding === 'MEDIA' && b.bucket_name === 'ifc-media-prod'));
});

test('backstop: does nothing while front_door_v2 is off, and only the daily cron runs it', async () => {
  await setModule('front_door_v2', false);
  const old = key();
  await media.put(old, JPEG);
  const later = new Date(Date.now() + 365 * 86400e3);
  const r = await runSignupPhotoCleanup({ ...w.env, DB: w.db, MEDIA: media }, later);
  assert.deepEqual(r.body, { off: true });
  assert.ok(await media.head(old), 'off: nothing deleted');
  const jobs = await runScheduled({ ...w.env, DB: w.db, MEDIA: media }, '0 9 * * *', later);
  assert.equal(jobs.find((j) => j.job === 'signup-photos')?.status, 200);
  assert.ok(await media.head(old), 'off through the cron too');
  assert.deepEqual((await runSignupPhotoCleanup({ DB: w.db }, later)).body, { off: true }, 'off comes first, MEDIA or not');
  await media.delete(old);
  await setModule('front_door_v2', true);
  assert.equal((await runSignupPhotoCleanup({ DB: w.db }, later)).status, 503, 'on without MEDIA: nothing to do');
});

test('backstop on: orphans past the grace go, cards and recent or pending photos stay, claimed over 30 days go, nothing outside signup/ is touched', async () => {
  await setModule('front_door_v2', true);
  const at = new Date(Date.now() + ORPHAN_GRACE_MS + 3600e3); // every object uploaded now is past the grace at this time
  const orphan = key(), withCard = key(), claimedOld = key(), claimedNew = key(), waiting = key();
  for (const k of [orphan, withCard, claimedOld, claimedNew, waiting]) await media.put(k, JPEG);
  const others = ['pictures/profile/x/avatar/800/a.jpg', 'originals/pictures/profile/x/avatar/a.jpg', 'signup/readme.txt', 'signupx/' + crypto.randomUUID() + '.jpg'];
  for (const k of others) await media.put(k, JPEG);
  await card({ email: 'bs-card@example.test', token: tok('d'), photo: withCard });
  const old = await card({ email: 'bs-old@example.test', token: tok('e'), photo: claimedOld });
  const young = await card({ email: 'bs-new@example.test', token: tok('f'), photo: claimedNew });
  await w.db.prepare("update onboarding_signups set status = 'joined', joined_at = ?2 where id = ?1").bind(old, new Date(at.getTime() - CLAIMED_KEEP_MS - 86400e3).toISOString()).run();
  await w.db.prepare("update onboarding_signups set status = 'joined', joined_at = ?2 where id = ?1").bind(young, new Date(at.getTime() - 86400e3).toISOString()).run();
  // A website card not copied yet (its id is past the copy's place) still holds its photo.
  await front.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, photo_key)
    values (900000, 'bs-wait@example.test', 'Wai', 'Ting', 'director', 'US', 'Austin', ?1)`).bind(waiting).run();
  // Cards copied while the switch was off have no photo_key here, but the website card still names the photo: kept until
  // the person has been a member for 30 days, then it goes.
  const copiedOff = key(), copiedOffOld = key();
  for (const k of [copiedOff, copiedOffOld]) await media.put(k, JPEG);
  await card({ email: 'bs-off@example.test', token: tok('g') });
  const offOld = await card({ email: 'bs-offold@example.test', token: tok('h') });
  await w.db.prepare("update onboarding_signups set status = 'joined', joined_at = ?2 where id = ?1").bind(offOld, new Date(at.getTime() - CLAIMED_KEEP_MS - 86400e3).toISOString()).run();
  await front.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, photo_key)
    values (900001, 'bs-off@example.test', 'Off', 'Line', 'editor', 'US', 'Austin', ?1), (900002, 'bs-offold@example.test', 'Old', 'Line', 'editor', 'US', 'Austin', ?2)`)
    .bind(copiedOff, copiedOffOld).run();
  const env = { ...w.env, DB: w.db, MEDIA: media, FRONT_DB: front };
  const r = await runSignupPhotoCleanup(env, at);
  assert.equal(r.status, 200);
  assert.equal(await media.head(orphan), null, 'orphan past the grace deleted');
  assert.equal(await media.head(claimedOld), null, 'claimed over 30 days ago deleted');
  assert.equal((await first('select photo_key from onboarding_signups where id = ?1', old)).photo_key, null);
  for (const k of [withCard, claimedNew, waiting, copiedOff]) assert.ok(await media.head(k), k);
  assert.equal(await media.head(copiedOffOld), null, 'website card of a member of over 30 days: deleted');
  for (const k of others) assert.ok(await media.head(k), 'never touched: ' + k);
  assert.ok(!JSON.stringify(r.body).includes('signup/'), 'counts only, no keys');
  // A photo with no card yet, uploaded just now, is kept while inside its grace.
  const recent = key(); await media.put(recent, JPEG);
  const soon = await runSignupPhotoCleanup(env, new Date());
  assert.equal(soon.status, 200);
  assert.ok(await media.head(recent), 'inside the grace: kept');
  await front.prepare('delete from onboarding_signups where id in (900000, 900001, 900002)').run();
});

test('a Worker deployed before migration 0062: no switch row and none of the card columns read as off, nothing fails', async () => {
  const pre = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' }, d1: { FRONT_DB: 'front-pre-' + Math.random() } });
  try {
    const preFront = await pre.mf.getD1Database('FRONT_DB');
    await preFront.prepare(FRONT_TABLE).run();
    await pre.db.batch([
      pre.db.prepare("delete from community_modules where id = 'front_door_v2'"),
      pre.db.prepare("insert or replace into community_modules (id, enabled) values ('onboarding', 1)"),
      ...['photo_key', 'bio', 'pronouns'].map((c) => pre.db.prepare(`alter table onboarding_signups drop column ${c}`)),
    ]);
    await preFront.prepare(`insert into onboarding_signups (email, first_name, last_name, role, country, city, photo_key, bio, pronouns)
      values ('pre1@example.test', 'Ira', 'Moss', 'director', 'US', 'Austin', ?1, 'Cuts trailers.', 'he/him')`).bind(key()).run();
    const r = await syncFrontSiteSignups({ DB: pre.db, FRONT_DB: preFront });
    assert.equal(r.body.copied, 1);
    const id = crypto.randomUUID();
    const token = 'fdpre' + crypto.randomUUID().replace(/-/g, '') + 'p'.repeat(12);
    await pre.db.batch([
      pre.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, 'boss.fdpre@example.test', 'Nia Reyes', 'fdpreboss', 'super_admin', '', ?2)").bind(id, new Date().toISOString()),
      pre.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    ]);
    const list = await pre.call('/admin/onboarding', { token });
    assert.equal(list.status, 200);
    const row = list.body.cards.find((x) => x.email === 'pre1@example.test');
    assert.ok(row && !('bio' in row) && !('has_photo' in row));
    const removed = await pre.call('/admin/onboarding/remove', { method: 'POST', token, body: { signup: row.id } });
    assert.equal(removed.status, 200);
    assert.equal(removed.body, true);
  } finally { await pre.mf.dispose(); }
});

test('claim race: an avatar set between the read and the update means both copies and the sign-up original go at once', async () => {
  await setModule('front_door_v2', true);
  const k = key();
  await photos.put(k, JPEG);
  const me = await person({ email: 'race@example.test' });
  const cid = await card({ email: 'race@example.test', token: 'f'.repeat(63) + '1', photo: k });
  const card0 = await first('select * from onboarding_signups where id = ?1', cid);
  // The member sets a picture of their own after carryCardIntoProfile read the profile: the read is served stale.
  const mine = JSON.stringify({ path: `profile/${me.id}/avatar/800/own.jpg`, focusX: 50, focusY: 50, zoom: 1 });
  await w.db.prepare('update profiles set avatar = ?2 where id = ?1').bind(me.id, mine).run();
  const stale = { ...w.db, prepare: (sql) => {
    const st = w.db.prepare(sql);
    if (!sql.startsWith('select avatar, bio, pronouns from profiles')) return st;
    return { bind: (...a) => ({ first: async () => ({ ...(await st.bind(...a).first()), avatar: null }) }) };
  }, batch: (s) => w.db.batch(s) };
  const did = await carryCardIntoProfile({ ...w.env, DB: stale, MEDIA: media }, me.id, card0);
  assert.equal(did.photo, false, 'the update changed no row');
  assert.equal(did.photoDeleted, true);
  assert.equal((await first('select avatar from profiles where id = ?1', me.id)).avatar, mine, 'their own picture is kept');
  for (const prefix of [`pictures/profile/${me.id}/`, `originals/pictures/profile/${me.id}/`])
    assert.equal((await media.list({ prefix })).objects.length, 0, 'no unused copy left under ' + prefix);
  assert.equal(await photos.head(k), null, 'the sign-up original went too');
  assert.equal((await first('select photo_key from onboarding_signups where id = ?1', cid)).photo_key, null);
  await setModule('front_door_v2', false);
});

test('backstop: pages through more than 1,000 objects, deletes at most 200 a run, and clears claimed keys in batches', async () => {
  await setModule('front_door_v2', true);
  const at = new Date(Date.now() + ORPHAN_GRACE_MS + CLAIMED_KEEP_MS + 86400e3);
  // An in-memory MEDIA that pages like R2 (at most `limit` a page, a cursor while truncated) and records its calls.
  const store = new Map();
  const lists = [];
  const fake = {
    async list({ prefix = '', cursor, limit = 1000 }) {
      lists.push({ prefix, cursor: cursor ?? null });
      const all = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = cursor ? Number(cursor) : 0;
      const page = all.slice(from, from + Math.min(limit, 1000));
      const next = from + page.length;
      return { objects: page.map((k) => ({ key: k, uploaded: store.get(k) })), truncated: next < all.length, cursor: next < all.length ? String(next) : undefined };
    },
    async delete(k) { for (const x of [k].flat()) store.delete(x); },
    async head(k) { return store.has(k) ? { key: k } : null; },
  };
  const long = new Date(Date.now() - 86400e3);
  for (let i = 0; i < 1050; i++) store.set(key(), long);
  const claimedKeys = [];
  for (let i = 0; i < 60; i++) { const k = key(); claimedKeys.push(k); store.set(k, long); }
  const joined = new Date(at.getTime() - CLAIMED_KEEP_MS - 86400e3).toISOString();
  await w.db.batch(claimedKeys.map((k, i) => w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, status, joined_at, photo_key)
    values (?1, ?2, 'Pat', 'Ng', 'Director', 'United States', 'Newark', '[]', 'joined', ?3, ?4)`).bind(crypto.randomUUID(), `bulk${i}@example.test`, joined, k)));
  const env = { ...w.env, DB: w.db, MEDIA: fake };
  const statements = [];
  const counted = { ...w.db, prepare: (sql) => { if (/^update onboarding_signups set photo_key = null/.test(sql)) statements.push(sql); return w.db.prepare(sql); }, batch: (s) => w.db.batch(s) };
  const r = await runSignupPhotoCleanup({ ...env, DB: counted }, at);
  assert.equal(r.status, 200);
  assert.equal(r.body.seen, 1110, 'every object on every page was seen');
  assert.ok(lists.length >= 2 && lists.every((l) => l.prefix === 'signup/'), 'paged, signup/ only');
  assert.equal(lists[1].cursor, '1000');
  assert.equal(r.body.deletedOrphans + r.body.deletedClaimed, 200, 'capped at 200');
  assert.equal(store.size, 1110 - 200);
  assert.ok(statements.length <= Math.ceil(r.body.deletedClaimed / 50), `claimed keys cleared in batches (${statements.length} updates for ${r.body.deletedClaimed})`);
  const leftWithKey = (await w.db.prepare("select count(*) as n from onboarding_signups where email like 'bulk%@example.test' and photo_key is not null").first()).n;
  assert.equal(leftWithKey, 60 - r.body.deletedClaimed);
  // The rest go on later runs.
  for (let run = 0; run < 6 && store.size; run++) await runSignupPhotoCleanup(env, at);
  assert.equal(store.size, 0);
  assert.equal((await w.db.prepare("select count(*) as n from onboarding_signups where email like 'bulk%@example.test' and photo_key is not null").first()).n, 0);
  await w.db.prepare("delete from onboarding_signups where email like 'bulk%@example.test'").run();
  await setModule('front_door_v2', false);
});
