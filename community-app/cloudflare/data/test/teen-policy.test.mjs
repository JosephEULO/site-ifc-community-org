// Teen (13-17) membership, module 01: the policy core (switch teen_membership; migrations/0070_teen_membership.sql).
// The beta stays 18+: off, nothing changes for anyone. The rule is one shared function; unknown bands fail closed; the
// interlock keeps the switch off until its safety modules exist and keeps those on while teen accounts exist.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { teenRule, normalizeBand, isTeenBand, AGE_BANDS, TEEN_ACTIONS, TEEN_PREREQUISITES } from '../src/rules/teen.js';

// The rule, on its own ----------------------------------------------------------------------------------------------

test('bands: no row is an adult; an unknown stored value is a teen (fail closed)', () => {
  assert.equal(normalizeBand(undefined), 'adult');
  assert.equal(normalizeBand('adult'), 'adult');
  assert.equal(normalizeBand('something_else'), 'teen');
  assert.equal(normalizeBand(null), 'teen');
  for (const b of AGE_BANDS) assert.equal(isTeenBand(b), b !== 'adult');
});

test('no private messages or tags between adults and teens, either way; teen to teen is fine', () => {
  for (const action of ['message', 'tag']) {
    assert.equal(teenRule(action, 'adult', 'adult').allowed, true);
    assert.equal(teenRule(action, 'teen', 'teen').allowed, true);
    assert.equal(teenRule(action, 'teen_aging_out', 'teen').allowed, true);
    assert.deepEqual(teenRule(action, 'adult', 'teen'), { allowed: false, reason: 'adult_teen' });
    assert.deepEqual(teenRule(action, 'teen', 'adult'), { allowed: false, reason: 'adult_teen' });
    // Staff and vetted mentors get no exception for private messages.
    assert.equal(teenRule(action, 'adult', 'teen', { staff: true, vetted: true, sharedTeenSpace: true }).allowed, false);
  }
});

test('a locked (pending) account can do nothing but use the waiting page', () => {
  for (const action of TEEN_ACTIONS) {
    assert.equal(teenRule(action, 'teen_pending', 'adult').allowed, action === 'use_site', action);
  }
  assert.equal(teenRule('message', 'adult', 'teen_pending').reason, 'pending_guardian');
});

test('teen profiles are private and out of search for adults', () => {
  assert.equal(teenRule('see_profile', 'adult', 'teen').allowed, false);
  assert.equal(teenRule('see_profile', 'adult', 'teen', { vetted: true }).allowed, false);
  assert.equal(teenRule('see_profile', 'adult', 'teen', { vetted: true, sharedTeenSpace: true }).allowed, true);
  assert.equal(teenRule('see_profile', 'adult', 'teen', { staff: true }).allowed, true);
  assert.equal(teenRule('see_profile', 'teen', 'teen').allowed, true);
  assert.equal(teenRule('appear_in_search', 'adult', 'teen').allowed, false);
  assert.equal(teenRule('appear_in_search', 'adult', 'teen', { vetted: true, sharedTeenSpace: true }).allowed, false);
  assert.equal(teenRule('appear_in_search', 'teen', 'teen').allowed, true);
  assert.equal(teenRule('appear_in_search', 'adult', 'adult').allowed, true);
});

test('no paid work, casting or agreements for teens', () => {
  for (const action of ['apply_paid_work', 'post_paid_work', 'sign_agreement']) {
    assert.equal(teenRule(action, 'teen').allowed, false);
    assert.equal(teenRule(action, 'teen_aging_out').allowed, false);
    assert.equal(teenRule(action, 'adult').allowed, true);
  }
});

test('events: all-ages or teen events only, never alcohol (unknown counts as alcohol), in person needs a guardian', () => {
  const ok = { audience: 'teens', hasAlcohol: false, online: true };
  assert.equal(teenRule('attend_event', 'teen', 'adult', ok).allowed, true);
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, audience: 'adults' }).reason, 'event_adults_only');
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, audience: undefined }).reason, 'event_adults_only');
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, hasAlcohol: true }).reason, 'event_alcohol');
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, hasAlcohol: undefined }).reason, 'event_alcohol');
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, online: false }).reason, 'needs_guardian');
  assert.equal(teenRule('attend_event', 'teen', 'adult', { ...ok, online: false, guardianConfirmed: true }).allowed, true);
  assert.equal(teenRule('attend_event', 'adult', 'adult', { audience: 'adults', hasAlcohol: true }).allowed, true);
});

test('spaces: teens only in teen spaces; adults in teen spaces only when vetted or staff', () => {
  assert.equal(teenRule('join_space', 'teen', 'adult', { spaceKind: 'teen' }).allowed, true);
  assert.equal(teenRule('join_space', 'teen', 'adult', { spaceKind: 'lounge' }).allowed, false);
  assert.equal(teenRule('join_space', 'adult', 'adult', { spaceKind: 'teen' }).allowed, false);
  assert.equal(teenRule('join_space', 'adult', 'adult', { spaceKind: 'teen', vetted: true }).allowed, true);
  assert.equal(teenRule('join_space', 'adult', 'adult', { spaceKind: 'teen', staff: true }).allowed, true);
  assert.equal(teenRule('join_space', 'adult', 'adult', { spaceKind: 'lounge' }).allowed, true);
});

test('no marketing to teens; unknown actions are refused', () => {
  assert.equal(teenRule('receive_marketing', 'teen').allowed, false);
  assert.equal(teenRule('receive_marketing', 'adult').allowed, true);
  assert.equal(teenRule('sell_data', 'adult').reason, 'unknown_action');
});

// In the Worker ------------------------------------------------------------------------------------------------------

let w;
let n = 0;
async function person(role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-tn' + String(++n).padStart(4, '0') + 'e'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')")
      .bind(id, `teen${n}@example.test`, `Teen Test ${n}`, `teentester${n}`, role),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path) => w.call(path, { token: who?.token });
const put = (who, path, body) => w.call(path, { method: 'POST', token: who?.token, body });
const setRow = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const enabled = async (id) => (await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled;

let boss; let adult;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  adult = await person();
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off and an empty member_age table', async () => {
  assert.equal(await enabled('teen_membership'), 0);
  assert.equal((await w.db.prepare('select count(*) as n from member_age').first()).n, 0);
});

test('off: /teen/me is switched off for members; the Super Admin overview works for setup, counts only', async () => {
  const me = await get(adult, '/teen/me');
  assert.equal(me.status, 404);
  assert.equal(me.body.error, 'module_off');
  assert.equal((await get(adult, '/admin/teen/overview')).status, 403);
  const o = await get(boss, '/admin/teen/overview');
  assert.equal(o.status, 200);
  assert.equal(o.body.on, false);
  assert.deepEqual(o.body.counts, { pending: 0, teens: 0, agingOut: 0 });
  assert.ok(o.body.blockers.length >= TEEN_PREREQUISITES.length);
  assert.ok(!JSON.stringify(o.body).includes('@example.test'), 'no member data in the overview');
});

test('interlock: teen_membership cannot be turned on until its safety modules exist', async () => {
  const res = await put(boss, '/admin/modules/teen_membership', { on: true });
  assert.equal(res.status, 400);
  assert.match(res.body.errors.join(' '), /can't be turned on yet/);
  assert.equal(await enabled('teen_membership'), 0);
  // Even with every prerequisite switch on, a reviewed place rule and the checklist are still needed.
  for (const id of TEEN_PREREQUISITES) await setRow(id, true);
  const still = await put(boss, '/admin/modules/teen_membership', { on: true });
  assert.equal(still.status, 400);
  assert.match(still.body.errors.join(' '), /place rule/);
  for (const id of TEEN_PREREQUISITES) await w.db.prepare('delete from community_modules where id = ?1').bind(id).run();
});

test('interlock: while a teen account exists, the safety switches cannot be turned off', async () => {
  const kid = await person();
  await setRow('teen_safe_messaging', true);
  await w.db.prepare("insert into member_age (profile_id, age_band) values (?1, 'teen')").bind(kid.id).run();
  const res = await put(boss, '/admin/modules/teen_safe_messaging', { on: false });
  assert.equal(res.status, 400);
  assert.match(res.body.errors.join(' '), /while teen accounts exist/);
  assert.equal(await enabled('teen_safe_messaging'), 1);
  // Other switches are unaffected.
  assert.equal((await put(boss, '/admin/modules/polls', { on: false })).status, 200);
  await w.db.prepare('delete from member_age where profile_id = ?1').bind(kid.id).run();
  assert.equal((await put(boss, '/admin/modules/teen_safe_messaging', { on: false })).status, 200);
  await setRow('polls', true);
});

test('interlock: no switch row (before migration 0070) or a row already on cannot skip the check', async () => {
  const lines = async (summary) => (await w.db.prepare("select count(*) as n from audit_log where area = 'module' and summary = ?1").bind(summary).first()).n;
  // A missing row reads as off for a seeded switch, so "on" is a change: refused, and no row is written.
  await w.db.prepare("delete from community_modules where id = 'teen_membership'").run();
  const res = await put(boss, '/admin/modules/teen_membership', { on: true });
  assert.equal(res.status, 400);
  assert.match(res.body.errors.join(' '), /can't be turned on yet/);
  assert.equal(await enabled('teen_membership'), undefined, 'no row written');
  assert.equal(await lines('Turned on teen_membership'), 0);
  // A row already on (set outside Admin) is checked again on every "on" save, not waved through as no change.
  await setRow('teen_membership', true);
  const again = await put(boss, '/admin/modules/teen_membership', { on: true });
  assert.equal(again.status, 400);
  assert.match(again.body.errors.join(' '), /can't be turned on yet/);
  await setRow('teen_membership', false);
});

test('a seeded-off switch with no row: turning it on is a change and gets its audit line', async () => {
  const lines = async (summary) => (await w.db.prepare("select count(*) as n from audit_log where area = 'module' and summary = ?1").bind(summary).first()).n;
  await w.db.prepare("delete from community_modules where id = 'link_hints'").run();
  // Off from no row is no change (the gate already reads it as off): saved, nothing audited.
  assert.equal((await put(boss, '/admin/modules/link_hints', { on: false })).status, 200);
  assert.equal(await enabled('link_hints'), 0);
  assert.equal(await lines('Turned off link_hints'), 0);
  await w.db.prepare("delete from community_modules where id = 'link_hints'").run();
  const before = await lines('Turned on link_hints');
  assert.equal((await put(boss, '/admin/modules/link_hints', { on: true })).status, 200);
  assert.equal(await enabled('link_hints'), 1);
  assert.equal(await lines('Turned on link_hints'), before + 1);
  const line = await w.db.prepare("select actor_id, before, after from audit_log where area = 'module' and summary = 'Turned on link_hints' order by created_at desc limit 1").first();
  assert.equal(line.actor_id, boss.id);
  assert.deepEqual(JSON.parse(line.before), { module: 'link_hints', on: false });
  assert.deepEqual(JSON.parse(line.after), { module: 'link_hints', on: true });
  await setRow('link_hints', false);
});

test('on (forced in the database for the test): /teen/me answers the band, never the birth date', async () => {
  await setRow('teen_membership', true);
  const kid = await person();
  await w.db.prepare("insert into member_age (profile_id, birth_date, age_band, place_country) values (?1, '2011-03-04', 'teen', 'US')").bind(kid.id).run();
  const mine = await get(kid, '/teen/me');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.band, 'teen');
  assert.equal(mine.body.teen, true);
  assert.ok(!JSON.stringify(mine.body).includes('2011'), 'no birth date');
  const grown = await get(adult, '/teen/me');
  assert.deepEqual(grown.body, { band: 'adult', teen: false, limits: [] });
  const o = await get(boss, '/admin/teen/overview');
  assert.deepEqual(o.body.counts, { pending: 0, teens: 1, agingOut: 0 });
  assert.ok(!JSON.stringify(o.body).includes('2011'));
  await w.db.prepare('delete from member_age where profile_id = ?1').bind(kid.id).run();
  await setRow('teen_membership', false);
});

// A missing switch row (the Worker deployed before migration 0070) is covered with the other seeded-off switches in
// test/pre-migration-switches.test.mjs: every teen route answers 404 module_off, for the Super Admin too.
