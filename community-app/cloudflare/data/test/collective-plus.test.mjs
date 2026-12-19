// Collective+ levels (migrations/0060_collective_plus.sql, src/modules/collectivePlus.js; owner, Dec 18, 2026: "Separate
// options"). Switch collective_plus, off to start. Off: every level check is the ladder it always was. On: Talent and
// Creator are separate, neither includes the other; Emerging is the base both build on; Studio includes everything; an
// extra adds the other option for a set time, which makes Talent & Creator. The Super Admin gives and takes away extras,
// each audited, and can view the site as Talent & Creator only while the switch is on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { heldMeets, heldAllows, ladderMeets, optionOf } from '../src/modules/collectivePlus.js';

// The rules, on their own ------------------------------------------------------------------------------------------

test('the ladder is unchanged: each level includes the ones below it', () => {
  assert.equal(ladderMeets('filmmaker', 'talent'), true);
  assert.equal(ladderMeets('talent', 'filmmaker'), false);
  assert.equal(ladderMeets('storyteller', 'storyteller'), true);
  assert.equal(ladderMeets('community', 'storyteller'), false);
  assert.equal(ladderMeets('studio', 'filmmaker'), true);
  assert.equal(ladderMeets('community', null), true);
});

test('separate options: Talent and Creator do not include each other; Emerging is the base; Studio has everything', () => {
  assert.equal(heldMeets(['filmmaker'], 'talent'), false);
  assert.equal(heldMeets(['talent'], 'filmmaker'), false);
  assert.equal(heldMeets(['talent'], 'storyteller'), true);
  assert.equal(heldMeets(['filmmaker'], 'storyteller'), true);
  assert.equal(heldMeets(['storyteller'], 'talent'), false);
  assert.equal(heldMeets(['community'], 'storyteller'), false);
  assert.equal(heldMeets(['community'], 'community'), true);
  assert.equal(heldMeets(['talent', 'filmmaker'], 'talent'), true);
  assert.equal(heldMeets(['talent', 'filmmaker'], 'filmmaker'), true);
  assert.equal(heldMeets(['talent', 'filmmaker'], 'studio'), false);
  for (const need of ['storyteller', 'talent', 'filmmaker', 'studio']) assert.equal(heldMeets(['studio'], need), true);
});

test('a picked list of levels lets in anyone holding one of them', () => {
  const rule = { kind: 'pick', tiers: ['talent'], below: 'locked' };
  assert.equal(heldAllows(['filmmaker'], rule), false);
  assert.equal(heldAllows(['filmmaker', 'talent'], rule), true);
  assert.equal(heldAllows(['talent'], { kind: 'min', tier: 'storyteller', below: 'view' }), true);
  assert.equal(heldAllows(['studio'], { kind: 'pick', tiers: [], below: 'locked' }), false); // Admins only
});

test('what a member is called', () => {
  assert.equal(optionOf(['community']), 'community');
  assert.equal(optionOf(['storyteller']), 'emerging');
  assert.equal(optionOf(['talent']), 'talent');
  assert.equal(optionOf(['filmmaker']), 'creator');
  assert.equal(optionOf(['talent', 'filmmaker']), 'talent_creator');
  assert.equal(optionOf(['filmmaker', 'talent']), 'talent_creator');
  assert.equal(optionOf(['studio', 'talent']), 'studio');
});

// In the Worker -----------------------------------------------------------------------------------------------------

let w;
let n = 0;
async function person(role = 'member', tier = 'community') {
  const id = crypto.randomUUID();
  const token = 'tok-cp' + String(++n).padStart(4, '0') + 'f'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, '', ?6)")
      .bind(id, `cp${n}@example.test`, `Plus ${n}`, `plustester${n}`, role, tier),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token };
}
const get = (who, path, headers = {}) => w.call(path, { token: who?.token, headers });
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
const access = async (who, headers) => (await get(who, '/talent/access', headers)).body;
const auditCount = async (action) => (await w.db.prepare('select count(*) as n from audit_log where action = ?1').bind(action).first()).n;
const later = (days) => new Date(Date.now() + days * 86400e3).toISOString();

let boss; let talent; let creator; let both; let emerging; let studio; let free;
before(async () => {
  w = await startWorker();
  boss = await person('super_admin');
  talent = await person('member', 'talent');
  creator = await person('member', 'filmmaker');
  both = await person('member', 'filmmaker');
  emerging = await person('member', 'storyteller');
  studio = await person('member', 'studio');
  free = await person();
  await switchTo('talent', true);
  // Actors & Crew: a listing needs Talent (others may look around); searching needs Creator (community.js).
  await w.db.prepare("insert or replace into module_access (module_id, rule) values ('talent', ?1)")
    .bind(JSON.stringify({ kind: 'min', tier: 'talent', below: 'view' })).run();
});
after(async () => { await w?.mf.dispose(); });

test('the migration seeds the switch off and the extras table', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'collective_plus'").first()).enabled, 0);
  assert.equal((await w.db.prepare('select count(*) as n from collective_plus_extras').first()).n, 0);
});

test('off: the ladder decides, as before (Creator can list and search; Talent can list only)', async () => {
  assert.deepEqual(await access(creator), { canList: true, canSearch: true });
  assert.deepEqual(await access(talent), { canList: true, canSearch: false });
  assert.deepEqual(await access(emerging), { canList: false, canSearch: false });
  assert.deepEqual(await access(studio), { canList: true, canSearch: true });
});

test('off: members do not see Collective+; the Super Admin can set up extras ahead of launch', async () => {
  const me = await get(talent, '/collective-plus/me');
  assert.equal(me.status, 404);
  assert.equal(me.body.error, 'module_off');
  assert.equal((await get(boss, '/admin/collective-plus/extras')).status, 200);
  assert.equal((await get(talent, '/admin/collective-plus/extras')).status, 403);
});

test('off: an extra changes nothing', async () => {
  await w.db.prepare(`insert into collective_plus_extras (id, profile_id, tier, starts_at, granted_at) values (?1, ?2, 'filmmaker', ?3, ?3)`)
    .bind(crypto.randomUUID(), talent.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.deepEqual(await access(talent), { canList: true, canSearch: false });
  await w.db.prepare('delete from collective_plus_extras where profile_id = ?1').bind(talent.id).run();
});

test('on: Talent and Creator are separate options', async () => {
  await switchTo('collective_plus', true);
  assert.deepEqual(await access(creator), { canList: false, canSearch: true });
  assert.deepEqual(await access(talent), { canList: true, canSearch: false });
  assert.deepEqual(await access(emerging), { canList: false, canSearch: false });
  assert.deepEqual(await access(studio), { canList: true, canSearch: true });
  assert.deepEqual(await access(free), { canList: false, canSearch: false });
});

test('on: only the Super Admin gives extras, and only Talent or Creator, checked and audited', async () => {
  assert.equal((await post(creator, '/admin/collective-plus/extras', { profile_id: creator.id, tier: 'talent' })).status, 403);
  assert.equal((await post(boss, '/admin/collective-plus/extras', { profile_id: both.id, tier: 'studio' })).status, 400);
  assert.equal((await post(boss, '/admin/collective-plus/extras', { profile_id: both.id, tier: 'talent', ends_at: 'soon' })).status, 400);
  assert.equal((await post(boss, '/admin/collective-plus/extras', { profile_id: both.id, tier: 'talent', starts_at: '2027-02-01', ends_at: '2027-01-01' })).status, 400);
  assert.equal((await post(boss, '/admin/collective-plus/extras', { profile_id: crypto.randomUUID(), tier: 'talent' })).status, 404);
  const before = await auditCount('collective_plus_extra_add');
  const made = await post(boss, '/admin/collective-plus/extras', { profile_id: both.id, tier: 'talent', ends_at: later(30), source: 'reward', note: 'Beta step 1' });
  assert.equal(made.status, 201);
  assert.equal(made.body.source, 'reward');
  assert.equal(await auditCount('collective_plus_extra_add'), before + 1);
  // One open extra of a kind at a time.
  assert.equal((await post(boss, '/admin/collective-plus/extras', { profile_id: both.id, tier: 'talent' })).status, 400);
});

test('on: Creator plus a Talent extra is Talent & Creator, one account and one profile', async () => {
  assert.deepEqual(await access(both), { canList: true, canSearch: true });
  const me = (await get(both, '/collective-plus/me')).body;
  assert.equal(me.option, 'talent_creator');
  assert.equal(me.main, 'filmmaker');
  assert.equal(me.extras.length, 1);
  assert.equal((await get(creator, '/collective-plus/me')).body.option, 'creator');
  assert.equal((await get(emerging, '/collective-plus/me')).body.option, 'emerging');
  assert.equal((await get(free, '/collective-plus/me')).body.option, 'community');
  assert.equal((await get(null, '/collective-plus/me')).status, 401);
});

test('on: an extra that has ended, or has not started, gives nothing', async () => {
  await w.db.prepare(`insert into collective_plus_extras (id, profile_id, tier, starts_at, ends_at, granted_at) values (?1, ?2, 'talent', ?3, ?4, ?3)`)
    .bind(crypto.randomUUID(), creator.id, later(-10), later(-1)).run();
  await w.db.prepare(`insert into collective_plus_extras (id, profile_id, tier, starts_at, granted_at) values (?1, ?2, 'talent', ?3, ?4)`)
    .bind(crypto.randomUUID(), creator.id, later(5), later(-1)).run();
  assert.deepEqual(await access(creator), { canList: false, canSearch: true });
  assert.equal((await get(creator, '/collective-plus/me')).body.option, 'creator');
});

test('on: taking an extra away is audited, ends it at once, and can happen only once', async () => {
  const list = (await get(boss, '/admin/collective-plus/extras')).body.extras;
  const open = list.find((e) => e.profile_id === both.id && !e.revoked_at);
  assert.ok(open);
  assert.equal((await post(creator, `/admin/collective-plus/extras/${open.id}/revoke`)).status, 403);
  const before = await auditCount('collective_plus_extra_revoke');
  assert.equal((await post(boss, `/admin/collective-plus/extras/${open.id}/revoke`)).status, 200);
  assert.equal(await auditCount('collective_plus_extra_revoke'), before + 1);
  assert.deepEqual(await access(both), { canList: false, canSearch: true });
  assert.equal((await post(boss, `/admin/collective-plus/extras/${open.id}/revoke`)).status, 400);
  assert.equal((await post(boss, '/admin/collective-plus/extras/nope/revoke')).status, 404);
});

test('View as Talent & Creator works only while the switch is on', async () => {
  await switchTo('view_as', true);
  // Searching Actors & Crew needs Creator: Talent alone can't, Talent & Creator can (the listing check reads the profile).
  assert.equal((await access(boss, { 'X-View-As': 'talent_creator' })).canSearch, true);
  assert.equal((await access(boss, { 'X-View-As': 'talent' })).canSearch, false);
  assert.equal((await post(boss, '/admin/view-as/start', { level: 'talent_creator' })).status, 200);
  await switchTo('collective_plus', false);
  assert.equal((await post(boss, '/admin/view-as/start', { level: 'talent_creator' })).status, 400);
  await switchTo('view_as', false);
});
