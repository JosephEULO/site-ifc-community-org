// Badges on the data service (src/modules/badges.js; file 68) and the Luminary badge (migrations/0027_luminary_badge.sql;
// Joey, Nov 30, 2026: a badge for a SparkScore of 100, in the festival laurel style). Both switches start off.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';

let w;
let n = 0;
async function person({ name, extra = {}, signIn = true } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-bd' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  const out = [w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, 'member', '')").bind(id, `bd${n}@example.test`, name, 'bd' + n)];
  if (signIn) out.push(w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()));
  await w.db.batch(out);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const ids = (list) => list.map((b) => b.id);
const luminaryRow = (who) => w.db.prepare("select earned_at from member_badges where profile_id = ?1 and badge = 'luminary'").bind(who.id).first();

/** Gives `who` a full SparkScore with only the always-on parts: photo, bio, role, place, 5 answered posts, 10 comments. */
async function fillScore(who, helper) {
  const out = [
    w.db.prepare("update profiles set avatar = ?2, bio = 'I shoot docs.', location = 'Brooklyn, NY' where id = ?1").bind(who.id, JSON.stringify({ url: 'https://img.test/a.webp' })),
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'sound', 1)").bind(who.id),
  ];
  for (let i = 0; i < 5; i++) {
    const p = crypto.randomUUID();
    out.push(w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Mine')").bind(p, who.id));
    out.push(w.db.prepare("insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, 'Great')").bind(crypto.randomUUID(), p, helper.id));
  }
  const theirs = crypto.randomUUID();
  out.push(w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Theirs')").bind(theirs, helper.id));
  for (let i = 0; i < 10; i++) out.push(w.db.prepare("insert into comments (id, post_id, author_id, body) values (?1, ?2, ?3, 'Notes')").bind(crypto.randomUUID(), theirs, who.id));
  await w.db.batch(out);
}

let ana; let ben; let cy; let bot;
before(async () => {
  w = await startWorker();
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare("insert into roles (id, label, category_id) values ('sound', 'Sound Mixer', 'crew')"),
  ]);
  ana = await person({ name: 'Ana Reyes' });
  ben = await person({ name: 'Ben Ito' });
  cy = await person({ name: 'Cy Long' });
  bot = await person({ name: 'Guide Bot', extra: { is_ai: 1 } });
  // Keep the SparkScore to its always-on parts, so a full score is easy to set up.
  for (const m of ['connections', 'projects', 'member_projects', 'challenges', 'events']) await setModule(m, false);
  await setModule('member_score', true);
});
after(async () => { await w?.mf.dispose(); });

test('both switches start off; badges answer nothing while theirs is off', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'badges'").first()).enabled, 0);
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'luminary_badge'").first()).enabled, 0);
  assert.deepEqual((await get(null, '/badges/mine')).body.errors, ['permission denied for function my_badges']);
  assert.equal((await get(ana, '/badges/mine')).body, null);
  assert.equal((await post(ana, '/badges/pin', { badge: 'first_post', pin: true })).body, false);
  assert.deepEqual((await get(null, `/badges/pinned/${ana.id}`)).body, []);
});

test('badges: earned from what a member did, private until pinned, shown on the profile once pinned', async () => {
  await setModule('badges', true);
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Hello')").bind(crypto.randomUUID(), ana.id).run();
  const mine = (await get(ana, '/badges/mine')).body;
  assert.deepEqual(ids(mine), ['profile_ready', 'first_post', 'ten_comments'], 'features that are off hide their badges, Luminary included');
  assert.ok(mine.find((b) => b.id === 'first_post').earnedAt);
  assert.equal(mine.find((b) => b.id === 'profile_ready').earnedAt, null);
  assert.equal((await post(ana, '/badges/pin', { badge: 'ten_comments', pin: true })).body, false, 'not earned: nothing to pin');
  assert.deepEqual((await get(ben, `/badges/pinned/${ana.id}`)).body, []);
  assert.equal((await post(ana, '/badges/pin', { badge: 'first_post', pin: true })).body, true);
  const pinned = (await get(ben, `/badges/pinned/${ana.id}`)).body;
  assert.deepEqual(ids(pinned), ['first_post']);
  assert.deepEqual((await get(null, `/badges/pinned/${ana.id}`)).body, [], 'visitors see them only on a public profile');
  assert.equal((await get(bot, '/badges/mine')).status, 400, 'AI accounts never sign in, so they have no badges');
  assert.equal((await post(ana, '/badges/pin', { badge: 'first_post', pin: false })).body, true);
  assert.deepEqual((await get(ben, `/badges/pinned/${ana.id}`)).body, []);
});

test('Luminary: off by default, so nobody earns it, even at a SparkScore of 100', async () => {
  await fillScore(ben, cy);
  assert.equal((await get(ben, '/member-score')).body.score, 100);
  assert.equal(ids((await get(ben, '/badges/mine')).body).includes('luminary'), false);
  assert.equal(await luminaryRow(ben), null, 'nothing recorded while the switch is off');
});

test('Luminary: switched on, it shows as not yet earned, then is kept from the first time the score reaches 100', async () => {
  await setModule('luminary_badge', true);
  const before = (await get(ana, '/badges/mine')).body;
  assert.equal(ids(before).at(-1), 'luminary', 'the top badge comes last');
  assert.equal(before.at(-1).earnedAt, null);
  // Ben is already at 100: opening Your badges gives it to him.
  const benBadges = (await get(ben, '/badges/mine')).body;
  const lum = benBadges.find((b) => b.id === 'luminary');
  assert.ok(lum.earnedAt, 'earned');
  // Cy reaches 100 and only opens the SparkScore: that's enough too.
  await fillScore(cy, ana);
  assert.equal((await get(cy, '/member-score')).body.score, 100);
  const first = (await luminaryRow(cy)).earned_at;
  assert.ok(first);
  // The score dips: the badge stays, with its first date.
  await w.db.prepare('delete from comments where author_id = ?1').bind(cy.id).run();
  assert.ok((await get(cy, '/member-score')).body.score < 100);
  const cyBadges = (await get(cy, '/badges/mine')).body;
  assert.equal(cyBadges.find((b) => b.id === 'luminary').earnedAt, first);
  // Pinned, it shows on the profile after the other pinned badges.
  assert.equal((await post(cy, '/badges/pin', { badge: 'luminary', pin: true })).body, true);
  assert.equal((await post(cy, '/badges/pin', { badge: 'first_post', pin: true })).body, true);
  assert.deepEqual(ids((await get(ana, `/badges/pinned/${cy.id}`)).body), ['first_post', 'luminary']);
});

test('Luminary hides (but stays earned) while the SparkScore or its own switch is off', async () => {
  await setModule('member_score', false);
  assert.equal(ids((await get(cy, '/badges/mine')).body).includes('luminary'), false);
  assert.deepEqual(ids((await get(ana, `/badges/pinned/${cy.id}`)).body), ['first_post']);
  await setModule('member_score', true);
  await setModule('luminary_badge', false);
  assert.deepEqual(ids((await get(ana, `/badges/pinned/${cy.id}`)).body), ['first_post']);
  assert.ok(await luminaryRow(cy), 'still earned');
  await setModule('luminary_badge', true);
  assert.deepEqual(ids((await get(ana, `/badges/pinned/${cy.id}`)).body), ['first_post', 'luminary']);
});

test('deleting an account forgets its badges', async () => {
  const dee = await person({ name: 'Dee Gone' });
  await w.db.prepare("insert into posts (id, author_id, visibility, body) values (?1, ?2, 'members', 'Bye')").bind(crypto.randomUUID(), dee.id).run();
  await get(dee, '/badges/mine');
  assert.ok(await w.db.prepare('select 1 from member_badges where profile_id = ?1').bind(dee.id).first());
  const handle = (await w.db.prepare('select handle from profiles where id = ?1').bind(dee.id).first()).handle;
  const r = await post(dee, '/account/delete', { confirmHandle: handle });
  assert.equal(r.status, 200, r.text);
  assert.equal(await w.db.prepare('select 1 from member_badges where profile_id = ?1').bind(dee.id).first(), null);
});

test('View as changes nothing: a Super Admin viewing as a level earns no badges, Luminary included', async () => {
  const joey = await person({ name: 'Joey Admin', extra: { platform_role: 'super_admin' } });
  await setModule('view_as', true);
  await fillScore(joey, ana);
  const as = { 'X-View-As': 'filmmaker' };
  assert.equal((await w.call('/member-score', { token: joey.token, headers: as })).body.score, 100);
  const mine = (await w.call('/badges/mine', { token: joey.token, headers: as })).body;
  assert.equal(mine.every((b) => b.earnedAt === null), true, 'shown, nothing awarded');
  assert.equal(await w.db.prepare('select 1 from member_badges where profile_id = ?1').bind(joey.id).first(), null);
  // Back as themselves, they get what they've earned.
  assert.ok((await get(joey, '/badges/mine')).body.find((b) => b.id === 'luminary').earnedAt);
  await setModule('view_as', false);
});
