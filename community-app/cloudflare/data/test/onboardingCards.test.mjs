// The rest of the onboarding cards (data-worker/src/modules/onboardingCards.js): the Super Admin's Remove
// (remove_onboarding_signup), the join page's look at an invite link (onboarding_invite_preview) and the claim that fills
// a new member's profile from their card (claim_my_onboarding_signup), with Supabase's words and answers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { onboardingCountryCode } from '../src/modules/onboardingCards.js';

let w;
let n = 0;

async function person(worker, { name = 'Test Person', role = 'member', email, extra = {} } = {}) {
  const id = crypto.randomUUID();
  const token = 'onb' + String(++n).padStart(4, '0') + 'k'.repeat(40);
  await worker.db.batch([
    worker.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, email ?? `ob${n}@example.test`, name, 'ob' + n, role, '', new Date(Date.now() - 1000 + n).toISOString()),
    worker.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await worker.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  return { id, token };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const errors = (r) => r.body?.errors;
const setModule = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?1, ?2)').bind(id, on ? 1 : 0).run();
const first = (sql, ...b) => w.db.prepare(sql).bind(...b).first();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const tok = (c) => c.repeat(64);

/** A card as the front site saved it, with a live invite link unless told otherwise. */
async function card({ email, role = 'Cinematographer', roleOther = null, country = 'United States', state = 'New Jersey', city = 'Newark',
  token = null, expires = later(30 * 86400e3), status = token ? 'invited' : 'new' } = {}) {
  const id = crypto.randomUUID();
  await w.db.prepare(`insert into onboarding_signups (id, email, first_name, last_name, role, role_other, country, state, city, why_joining,
      status, invite_token, invite_expires_at) values (?1, ?2, 'Nia', 'Reyes', ?3, ?4, ?5, ?6, ?7, '[]', ?8, ?9, ?10)`)
    .bind(id, email, role, roleOther, country, state, city, status, token, token ? expires : null).run();
  return id;
}

let admin; let mod; let ana;

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  admin = await person(w, { name: 'Joey Admin', role: 'super_admin' });
  mod = await person(w, { name: 'Mo Moderator', role: 'moderator' });
  ana = await person(w, { name: 'Ana Reyes', email: 'ana@example.test' });
  await w.db.batch([
    w.db.prepare("insert into role_categories (id, label, sort_order) values ('crew', 'Crew', 1)"),
    w.db.prepare(`insert into roles (id, label, category_id, aliases, active, custom) values
      ('dp', 'Cinematographer', 'crew', '["DP","Director of Photography"]', 1, 0),
      ('old', 'Projectionist', 'crew', '[]', 0, 0),
      ('mine', 'Puppeteer', 'crew', '[]', 1, 1),
      ('sound', 'Sound Mixer', 'crew', '["Location Sound"]', 1, 0)`),
  ]);
  await setModule('onboarding', true);
});
after(async () => { await w?.mf.dispose(); });

test('remove_onboarding_signup: the Super Admin’s alone, in Postgres’s words; answers whether a card was there', async () => {
  const id = await card({ email: 'gone@example.test' });
  for (const who of [null, ana, mod]) {
    const r = await post(who, '/admin/onboarding/remove', { signup: id });
    assert.equal(r.status, 400);
    assert.deepEqual(errors(r), ['permission denied for function remove_onboarding_signup']);
  }
  assert.deepEqual(errors(await post(admin, '/admin/onboarding/remove', { signup: 'nope' })), ['invalid input syntax for type uuid: "nope"']);
  const r = await post(admin, '/admin/onboarding/remove', { signup: id });
  assert.equal(r.status, 200);
  assert.equal(r.body, true);
  assert.equal(await first('select id from onboarding_signups where id = ?1', id), null);
  assert.equal((await post(admin, '/admin/onboarding/remove', { signup: id })).body, false, 'nothing left to remove');
});

test('onboarding_invite_preview: a live link’s name and email for anyone; null for a bad, used, expired or unknown link or while Onboarding is off', async () => {
  await card({ email: 'live@example.test', token: tok('a') });
  await card({ email: 'old@example.test', token: tok('b'), expires: later(-60e3) });
  await card({ email: 'done@example.test', token: tok('c'), status: 'joined' });
  const look = (token, who = null) => post(who, '/onboarding/invite-preview', { token });
  assert.deepEqual((await look(tok('a'))).body, { email: 'live@example.test', firstName: 'Nia', lastName: 'Reyes' });
  assert.deepEqual((await look(tok('a'), ana)).body, { email: 'live@example.test', firstName: 'Nia', lastName: 'Reyes' });
  for (const t of [tok('b'), tok('c'), tok('d'), tok('A'), 'short', null, 42]) {
    const r = await look(t);
    assert.equal(r.status, 200);
    assert.equal(r.body, null, `no preview for ${t}`);
  }
  await setModule('onboarding', false);
  assert.equal((await look(tok('a'))).body, null);
  await setModule('onboarding', true);
});

test('claim_my_onboarding_signup: signed-in members only; false for a bad, unknown, expired, used or someone else’s link, a deleted account or while Onboarding is off', async () => {
  const r = await post(null, '/onboarding/claim', { invite: tok('e') });
  assert.equal(r.status, 400);
  assert.deepEqual(errors(r), ['permission denied for function claim_my_onboarding_signup']);

  const cara = await person(w, { name: 'Cara Diaz', email: 'Cara@Example.test' });
  const id = await card({ email: 'cara@example.test', token: tok('e') });
  await card({ email: 'cara2@example.test', token: tok('f') });
  const claim = (invite, who = cara) => post(who, '/onboarding/claim', { invite });
  for (const bad of ['short', tok('E'), null, tok('9')]) assert.equal((await claim(bad)).body, false);
  assert.equal((await claim(tok('f'))).body, false, 'another person’s card (the email must match)');
  assert.equal((await claim(tok('e'), ana)).body, false, 'not Ana’s email');

  await setModule('onboarding', false);
  assert.equal((await claim(tok('e'))).body, false);
  await setModule('onboarding', true);

  await w.db.prepare('update onboarding_signups set invite_expires_at = ?2 where id = ?1').bind(id, later(-1000)).run();
  assert.equal((await claim(tok('e'))).body, false, 'expired');
  await w.db.prepare('update onboarding_signups set invite_expires_at = ?2 where id = ?1').bind(id, later(86400e3)).run();

  const gone = await person(w, { name: 'Gone Gus', email: 'gus@example.test', extra: { deleted_at: new Date().toISOString() } });
  await card({ email: 'gus@example.test', token: tok('1') });
  assert.equal((await claim(tok('1'), gone)).body, false, 'a deleted account');
  assert.equal((await first('select status from onboarding_signups where email = ?1', 'gus@example.test')).status, 'invited');
  assert.equal((await first('select status from onboarding_signups where id = ?1', id)).status, 'invited', 'nothing claimed yet');
});

test('claim_my_onboarding_signup: fills the empty place and first role from the card, then the card turns Joined and its link stops working', async () => {
  const dee = await person(w, { name: 'Dee Park', email: 'dee@example.test' });
  const id = await card({ email: 'dee@example.test', token: tok('2'), role: 'director of photography', country: ' united states ', state: 'New Jersey', city: 'Newark' });
  const r = await post(dee, '/onboarding/claim', { invite: tok('2') });
  assert.equal(r.status, 200);
  assert.equal(r.body, true);
  const c = await first('select * from onboarding_signups where id = ?1', id);
  assert.equal(c.status, 'joined');
  assert.equal(c.profile_id, dee.id);
  assert.ok(c.joined_at);
  assert.equal(c.invite_token, null);
  assert.equal(c.invite_expires_at, null);
  assert.deepEqual({ ...(await first('select country_code, region, city, from_list, updated_by from member_places where profile_id = ?1', dee.id)) },
    { country_code: 'US', region: 'New Jersey', city: 'Newark', from_list: 0, updated_by: dee.id });
  assert.equal((await first('select location from profiles where id = ?1', dee.id)).location, 'Newark, New Jersey');
  assert.deepEqual({ ...(await first('select role_id, rank from profile_roles where profile_id = ?1', dee.id)) }, { role_id: 'dp', rank: 1 });
  // Used once: the link no longer previews or claims.
  assert.equal((await post(dee, '/onboarding/claim', { invite: tok('2') })).body, false);
  assert.equal((await post(null, '/onboarding/invite-preview', { token: tok('2') })).body, null);
});

test('claim_my_onboarding_signup: keeps what the profile already has, and skips a country or role that isn’t on offer', async () => {
  // A place and a role already: neither changes, the card still turns Joined.
  const eve = await person(w, { name: 'Eve Lin', email: 'eve@example.test', extra: { location: 'Lyon, France' } });
  await w.db.batch([
    w.db.prepare("insert into member_places (profile_id, country_code, region, city, from_list) values (?1, 'FR', '', 'Lyon', 1)").bind(eve.id),
    w.db.prepare("insert into profile_roles (profile_id, role_id, rank) values (?1, 'sound', 1)").bind(eve.id),
  ]);
  const eveCard = await card({ email: 'eve@example.test', token: tok('3'), role: 'Cinematographer', country: 'Canada', state: null, city: 'Toronto' });
  assert.equal((await post(eve, '/onboarding/claim', { invite: tok('3') })).body, true);
  assert.equal((await first('select country_code from member_places where profile_id = ?1', eve.id)).country_code, 'FR');
  assert.equal((await first('select location from profiles where id = ?1', eve.id)).location, 'Lyon, France');
  assert.deepEqual((await w.db.prepare('select role_id from profile_roles where profile_id = ?1').bind(eve.id).all()).results.map((x) => x.role_id), ['sound']);
  assert.equal((await first('select status from onboarding_signups where id = ?1', eveCard)).status, 'joined');

  // A country the city list doesn't know, an old role, a member's own role, "other": nothing filled, still Joined.
  for (const [i, extra] of [
    [4, { country: 'Atlantis', role: 'Cinematographer' }],
    [5, { role: 'Projectionist' }],
    [6, { role: 'Puppeteer' }],
    [7, { role: 'other', roleOther: 'Foley artist' }],
  ]) {
    const who = await person(w, { email: `fill${i}@example.test` });
    await card({ email: `fill${i}@example.test`, token: tok(String(i)), ...extra });
    assert.equal((await post(who, '/onboarding/claim', { invite: tok(String(i)) })).body, true);
    const place = await first('select country_code from member_places where profile_id = ?1', who.id);
    const roles = (await w.db.prepare('select role_id from profile_roles where profile_id = ?1').bind(who.id).all()).results;
    if (extra.country === 'Atlantis') { assert.equal(place, null); assert.equal((await first('select location from profiles where id = ?1', who.id)).location, ''); assert.equal(roles[0].role_id, 'dp'); }
    else { assert.equal(place.country_code, 'US'); assert.deepEqual(roles, [], `no role from ${extra.role}`); }
  }

  // No state: the location line uses the country's name; a location already typed stays.
  const fay = await person(w, { email: 'fay@example.test', extra: { location: 'Somewhere' } });
  await card({ email: 'fay@example.test', token: tok('8'), country: 'ca', state: null, city: 'Toronto', role: 'location sound' });
  assert.equal((await post(fay, '/onboarding/claim', { invite: tok('8') })).body, true);
  assert.deepEqual({ ...(await first('select country_code, region, city from member_places where profile_id = ?1', fay.id)) }, { country_code: 'CA', region: '', city: 'Toronto' });
  assert.equal((await first('select location from profiles where id = ?1', fay.id)).location, 'Somewhere');
  assert.equal((await first('select role_id from profile_roles where profile_id = ?1', fay.id)).role_id, 'sound');
  const gil = await person(w, { email: 'gil@example.test' });
  await card({ email: 'gil@example.test', token: tok('0'), country: 'Canada', state: null, city: 'Toronto' });
  assert.equal((await post(gil, '/onboarding/claim', { invite: tok('0') })).body, true);
  assert.equal((await first('select location from profiles where id = ?1', gil.id)).location, 'Toronto, Canada');
});

test('private.onboarding_country_code: codes and names, either case, trimmed', () => {
  assert.equal(onboardingCountryCode('us'), 'US');
  assert.equal(onboardingCountryCode(' France '), 'FR');
  assert.equal(onboardingCountryCode('ÅLAND ISLANDS'), 'AX');
  assert.equal(onboardingCountryCode('ZZ'), null);
  assert.equal(onboardingCountryCode('Atlantis'), null);
});
