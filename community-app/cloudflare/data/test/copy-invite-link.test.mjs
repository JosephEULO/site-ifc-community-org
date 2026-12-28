// The "Copy my invite link" page (migrations/0051_copy_invite_link.sql; owner, Dec 14, 2026): POST
// /billing/invite-link-check says only whether a code is a live invite link. The switch copy_invite_link starts off, and off
// the answer is { on: false } for every code. On, it never counts a click and never sends anything about the member.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name, handle }) {
  const id = crypto.randomUUID();
  const token = 'tok-cl' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')")
      .bind(id, `cl${n}@example.test`, name, handle),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name, handle };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (on) => w.db.prepare("update community_modules set enabled = ?1 where id = 'copy_invite_link'").bind(on ? 1 : 0).run();
const check = (code, as = null) => post(as, '/billing/invite-link-check', { code });
const clicksOf = async (who) => (await w.db.prepare('select clicks from referral_links where owner_id = ?1 and revoked_at is null').bind(who.id).first()).clicks;

let ana; let ben; let cy; let dee;
const links = {};
before(async () => {
  w = await startWorker();
  if (!(await w.db.prepare('select 1 from billing_settings where id = 1').first())) {
    await w.db.prepare("insert into billing_settings (id, referral_links_for) values (1, 'everyone')").run();
  }
  await w.db.prepare("update billing_settings set referral_links_for = 'everyone' where id = 1").run();
  ana = await person({ name: 'Ana Reyes', handle: 'anareyes' });
  ben = await person({ name: 'Ben Ito', handle: 'benito' });
  cy = await person({ name: 'Cy Long', handle: 'cylong' });
  dee = await person({ name: 'Dee Park', handle: 'deepark' });
  // Long-token links, then Ana's link also gets her handle as its short code (as short_referral_links gives it).
  for (const [k, who] of Object.entries({ ana, ben, cy, dee })) links[k] = (await post(who, '/billing/referral-link')).body.token;
  await w.db.prepare("update referral_links set short_code = 'anareyes' where owner_id = ?1 and revoked_at is null").bind(ana.id).run();
  links.anaShort = 'anareyes';
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off, and off every code gets { on: false }', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'copy_invite_link'").first()).enabled, 0);
  assert.deepEqual((await check(links.ana)).body, { on: false });
  assert.deepEqual((await check(links.anaShort)).body, { on: false });
  assert.deepEqual((await check('nobody-here')).body, { on: false });
});

test('a missing switch row also reads as off', async () => {
  await w.db.prepare("delete from community_modules where id = 'copy_invite_link'").run();
  assert.deepEqual((await check(links.ana)).body, { on: false });
  await w.db.prepare("insert into community_modules (id, enabled) values ('copy_invite_link', 0)").run();
});

test('on: a live link, by its short code (any case) or its long token, is valid; nothing about the member is sent', async () => {
  await switchTo(true);
  assert.equal(links.ben.length, 43);
  for (const code of [links.anaShort, 'AnaReyes', links.ben]) {
    const r = await check(code);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { on: true, valid: true });
    assert.ok(!JSON.stringify(r.body).includes('Ana') && !JSON.stringify(r.body).includes('@'), 'no name, no email');
  }
  // Signed in or not, the same answer.
  assert.deepEqual((await check(links.anaShort, dee)).body, { on: true, valid: true });
});

test('on: it counts no click', async () => {
  const before = await clicksOf(ana);
  await check(links.anaShort); await check(links.anaShort);
  assert.equal(await clicksOf(ana), before);
});

test('on: malformed codes are refused by shape before any lookup', async () => {
  for (const code of ['', 'ab', 'a'.repeat(31), 'a'.repeat(42), 'a'.repeat(44), 'ana reyes', 'ana/reyes', '../etc', 'ana%20', 'ánareyes', '<script>']) {
    assert.deepEqual((await check(code)).body, { on: true, valid: false }, JSON.stringify(code));
  }
  for (const body of [{}, { code: 123 }, { code: null }, { code: ['anareyes'] }]) {
    assert.deepEqual((await post(null, '/billing/invite-link-check', body)).body, { on: true, valid: false });
  }
});

test('on: an unknown code, a turned-off link, a deleted or trashed member are all invalid', async () => {
  assert.deepEqual((await check('nobody-here')).body, { on: true, valid: false });
  assert.deepEqual((await check('Z'.repeat(43))).body, { on: true, valid: false });
  await post(ben, '/billing/referral-link/revoke');
  assert.deepEqual((await check(links.ben)).body, { on: true, valid: false });
  await w.db.prepare('update profiles set deleted_at = ?2 where id = ?1').bind(cy.id, new Date().toISOString()).run();
  assert.deepEqual((await check(links.cy)).body, { on: true, valid: false });
  await w.db.prepare('update profiles set trashed_at = ?2 where id = ?1').bind(dee.id, new Date().toISOString()).run();
  assert.deepEqual((await check(links.dee)).body, { on: true, valid: false });
});

test('on: a hidden demo profile is invalid', async () => {
  const demoRow = await w.db.prepare("select enabled from community_modules where id = 'demo_content'").first();
  if (demoRow?.enabled === 1) return;
  await w.db.prepare('update profiles set is_demo = 1 where id = ?1').bind(ana.id).run();
  assert.deepEqual((await check(links.anaShort)).body, { on: true, valid: false });
  await w.db.prepare('update profiles set is_demo = 0 where id = ?1').bind(ana.id).run();
});
