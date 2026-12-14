// The warmer invite page (migrations/0046_invite_page_welcome.sql; owner, Dec 14, 2026): with the switch
// invite_page_welcome on, /billing/referral-click also sends the inviter's photo at 400px (referrerPhoto), only when they
// have one and their profile is visible to everyone. The switch starts off, and off the answer is unchanged.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { avatarAt } from '../src/profiles.js';

let w;
let n = 0;
async function person({ name, handle, avatar = null, visibleTo = 'members' }) {
  const id = crypto.randomUUID();
  const token = 'tok-ip' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, avatar) values (?1, ?2, ?3, ?4, 'member', '', ?5)")
      .bind(id, `ip${n}@example.test`, name, handle, avatar ? JSON.stringify(avatar) : null),
    w.db.prepare('insert into account_settings (profile_id, profile_visible_to) values (?1, ?2)').bind(id, visibleTo),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'invite_page_welcome'").bind(on ? 1 : 0).run();
const linkOf = async (who) => (await post(who, '/billing/referral-link')).body.token;
const click = (token, as = null) => post(as, '/billing/referral-click', { token });

const PHOTO_URL = 'https://img.example.test/member/x/avatar/800/face.webp';
let pub; let path; let priv; let none; let gone;
const links = {};
before(async () => {
  w = await startWorker();
  if (!(await w.db.prepare('select 1 from billing_settings where id = 1').first())) {
    await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  }
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  pub = await person({ name: 'Ana Reyes', handle: 'anareyes', avatar: { url: PHOTO_URL, focusX: 40 }, visibleTo: 'everyone' });
  path = await person({ name: 'Ben Ito', handle: 'benito', avatar: { path: 'member/b/avatar/160/b.webp', zoom: 2 }, visibleTo: 'everyone' });
  priv = await person({ name: 'Cy Long', handle: 'cylong', avatar: { url: PHOTO_URL }, visibleTo: 'members' });
  none = await person({ name: 'Dee Park', handle: 'deepark', visibleTo: 'everyone' });
  gone = await person({ name: 'Eve Gone', handle: 'evegone', avatar: { url: PHOTO_URL }, visibleTo: 'everyone' });
  for (const [k, who] of Object.entries({ pub, path, priv, none, gone })) links[k] = await linkOf(who);
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off, and off the answer is exactly as before: no photo for anyone', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'invite_page_welcome'").first()).enabled, 0);
  assert.deepEqual((await click(links.pub)).body, { valid: true, referrer: 'Ana Reyes' });
  assert.deepEqual((await click(links.path)).body, { valid: true, referrer: 'Ben Ito' });
  assert.deepEqual((await click(links.none)).body, { valid: true, referrer: 'Dee Park' });
  assert.deepEqual((await click('nobody-here')).body, { valid: false });
});

test('a missing switch row also reads as off', async () => {
  await w.db.prepare("delete from community_modules where id = 'invite_page_welcome'").run();
  assert.deepEqual((await click(links.pub)).body, { valid: true, referrer: 'Ana Reyes' });
  await w.db.prepare("insert into community_modules (id, enabled) values ('invite_page_welcome', 0)").run();
});

test('on, with a photo and a public profile: the 400px photo, and nothing else about the inviter', async () => {
  await switchTo(true);
  const got = (await click(links.pub)).body;
  assert.deepEqual(got, { valid: true, referrer: 'Ana Reyes', referrerPhoto: 'https://img.example.test/member/x/avatar/400/face.webp' });
  assert.ok(!JSON.stringify(got).includes('@example.test'), 'no email');
  // Signed in or not, the same answer.
  assert.deepEqual((await click(links.pub, none)).body, got);
  // A picture stored as a path comes back as its 400px path, for the app to turn into the address.
  assert.deepEqual((await click(links.path)).body, { valid: true, referrer: 'Ben Ito', referrerPhoto: 'member/b/avatar/400/b.webp' });
});

test('on, without a photo: the answer has no photo', async () => {
  assert.deepEqual((await click(links.none)).body, { valid: true, referrer: 'Dee Park' });
});

test('on, but the inviter’s profile is for members only, or deleted: no photo', async () => {
  assert.deepEqual((await click(links.priv)).body, { valid: true, referrer: 'Cy Long' });
  assert.deepEqual((await click(links.priv, pub)).body, { valid: true, referrer: 'Cy Long' }, 'not even for a signed-in member');
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(gone.id, new Date().toISOString()).run();
  const got = (await click(links.gone)).body;
  assert.equal(got.referrerPhoto, undefined);
});

test('clicks still count with the switch on', async () => {
  const row = await w.db.prepare('select clicks from referral_links where owner_id = ?1 and revoked_at is null').bind(pub.id).first();
  assert.equal(row.clicks, 4);
});

test('avatarAt: only an https address or a safe path, resized to a kept width', () => {
  assert.equal(avatarAt({ url: 'https://a.test/m/1/avatar/160/z.webp' }, 400), 'https://a.test/m/1/avatar/400/z.webp');
  assert.equal(avatarAt({ url: 'https://a.test/face.jpg' }, 400), 'https://a.test/face.jpg');
  assert.equal(avatarAt({ url: 'http://a.test/m/1/avatar/160/z.webp' }, 400), null);
  assert.equal(avatarAt({ url: 'blob:abc' }, 400), null);
  assert.equal(avatarAt({ path: '../secret/avatar/800/z.webp' }, 400), null);
  assert.equal(avatarAt(null, 400), null);
  assert.equal(avatarAt({}, 400), null);
});
