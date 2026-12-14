// Collective Fellow badges (src/modules/badges.js, migrations/0050): Usher at 10 people "Invited" (invite_requests), and
// Collective Fellow I to IV at 5, 10, 20 and 50 people who "Became members" (referrals). Switch collective_fellow starts
// off and needs Badges on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
const FELLOW = ['fellow_starter', 'collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3', 'collective_fellow_4'];

async function person(name) {
  const id = crypto.randomUUID();
  const token = 'tok-cfb' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')")
      .bind(id, `cfb${n}@example.test`, name, `cfb${n}`),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
  ]);
  return { id, token };
}
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const mine = async (who) => (await w.call('/badges/mine', { token: who.token })).body;
const earned = async (who) => new Set((await mine(who)).filter((b) => b.earnedAt).map((b) => b.id));
let t = 0;
/** Each row a minute after the last, so the order is clear. */
const next = () => new Date(Date.UTC(2026, 0, 1) + (++t) * 60e3).toISOString();

/** `count` people who became members through `who`'s link. */
async function joins(who, count) {
  let last = null;
  for (let i = 0; i < count; i++) {
    const p = await person('Joiner');
    last = next();
    await w.db.prepare('insert into referrals (referred_id, referrer_id, joined_at) values (?1, ?2, ?3)').bind(p.id, who.id, last).run();
  }
  return last;
}
/** `count` sign-up cards sent through `who`'s link. */
async function invites(who, count) {
  for (let i = 0; i < count; i++) {
    const id = crypto.randomUUID();
    await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, country, city, why_joining, referral_code)
      values (?1, ?2, 'Ola', 'Kim', 'Editor', 'US', 'Newark', '[]', 'code')`).bind(id, `card-${id}@example.test`).run();
    await w.db.prepare('insert into invite_requests (signup_id, referrer_id, created_at) values (?1, ?2, ?3)').bind(id, who.id, next()).run();
  }
}

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  await setModule('badges', true);
});
after(async () => { await w?.mf.dispose(); });

test('the switch starts off: nobody earns or sees the badges', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'collective_fellow'").first()).enabled, 0);
  const m = await person('Mia Cole');
  await joins(m, 5);
  await invites(m, 10);
  assert.equal((await mine(m)).some((b) => FELLOW.includes(b.id)), false, 'not shown while off');
  assert.equal(await w.db.prepare("select 1 as x from member_badges where profile_id = ?1 and badge like '%fellow%'").bind(m.id).first(), null, 'and not earned');
});

test('Collective Fellow I: 4 joins is not enough, 5 is', async () => {
  await setModule('collective_fellow', true);
  const m = await person('Rae Ortiz');
  await joins(m, 4);
  const shown = await mine(m);
  assert.deepEqual(shown.filter((b) => FELLOW.includes(b.id)).map((b) => b.id), FELLOW, 'all five show, in order, before Luminary');
  assert.equal((await earned(m)).has('collective_fellow_1'), false, '4 joins');
  const fifth = await joins(m, 1);
  const e = await earned(m);
  assert.equal(e.has('collective_fellow_1'), true, '5 joins');
  assert.equal(e.has('collective_fellow_2'), false);
  assert.equal((await mine(m)).find((b) => b.id === 'collective_fellow_1').earnedAt, fifth, 'dated when the fifth joined');
});

test('Usher: 9 invited is not enough, 10 is', async () => {
  const m = await person('Jo Lane');
  await invites(m, 9);
  assert.equal((await earned(m)).has('fellow_starter'), false, '9 invited');
  await invites(m, 1);
  assert.equal((await earned(m)).has('fellow_starter'), true, '10 invited');
  assert.equal((await earned(m)).has('collective_fellow_1'), false, 'invites alone are not joins');
});

test('50 joins earns every level, kept once earned', async () => {
  const m = await person('Bea Moon');
  await joins(m, 49);
  let e = await earned(m);
  assert.deepEqual(['collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3'].map((b) => e.has(b)), [true, true, true]);
  assert.equal(e.has('collective_fellow_4'), false, '49 joins');
  await joins(m, 1);
  e = await earned(m);
  assert.equal(e.has('collective_fellow_4'), true, '50 joins');
  await w.db.prepare('delete from referrals where referrer_id = ?1').bind(m.id).run();
  e = await earned(m);
  assert.deepEqual(['collective_fellow_1', 'collective_fellow_2', 'collective_fellow_3', 'collective_fellow_4'].map((b) => e.has(b)), [true, true, true, true], 'levels are kept');
});

test('needs Badges on too', async () => {
  const m = await person('Cy Hale');
  await setModule('badges', false);
  assert.equal(await mine(m), null);
  await setModule('badges', true);
});
