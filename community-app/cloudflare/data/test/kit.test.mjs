// The module kit on the data service (KIT-001): requireLevel, the kit switch gate and the mounting of modules' routes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { requireLevel, levelAccess, kitModuleOn, isKitModule } from '../src/entitlements.js';
import { moduleOffResponse, SEEDED_OFF } from '../src/moduleGate.js';
import { moduleAccessFor } from '../src/modules/community.js';
import { router, sampleRouter } from '../src/index.js';
import { KIT_MODULES } from '../src/kitModules.generated.js';
import * as door from '../src/public.js';

let w, env;
const LEVELS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const people = {};
const setSwitch = (id, on) => env.DB.prepare('insert into community_modules (id, enabled) values (?1, ?2) on conflict (id) do update set enabled = excluded.enabled').bind(id, on ? 1 : 0).run();

before(async () => {
  w = await startWorker({ bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789' } });
  env = { DB: w.db };
  for (const tier of LEVELS) {
    const id = crypto.randomUUID();
    await w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, tier) values (?1, ?2, ?3, ?4, 'member', ?5)")
      .bind(id, `${tier}@example.test`, `Kit ${tier}`, `kit${tier}`, tier).run();
    people[tier] = { id, role: 'member', signedIn: true };
  }
});
after(() => w?.mf.dispose());

test('the public door has what modules need, and nothing private', () => {
  assert.deepEqual(Object.keys(door).sort(), [
    // The kit's own helpers, then the Pilot rules and points helpers that Pilot HQ modules use (PILOT-HQ-001), then the
    // email layout's drawing pieces that Pilot emails use (BETA-EMAILS-001; drawing only), and the one way a module queues
    // an email it drew itself (BETA-EMAILS-002: queueModuleEmails, sent by the outbox only while its switches are on, with
    // stillWanted, optedOutAddresses and recordUnsubscribe so it skips anyone who no longer wants our emails).
    // Also the rewards engine's Tester of the Phase and waiting months for the Pilot desk (BETA-ADMIN-001).
    // And what the blended member banner adds to a profile: a member's connections as this reader may see them, their laurels,
    // and whether the profile is here (BANNER-001).
    // And who sees which photo on a profile, and removing a photo's files (PHOTOS-001).
    // And an urgent alert to every Super Admin, and Cloudflare's own AI, for the Support Guide (GUIDE-001).
    'BASE_STEPS', 'BETA_POINTS', 'BONUS_EVERY', 'BOOSTS', 'DEFAULT_SIGNATURE', 'DEVICES', 'FOUNDING_CUTOFF', 'HttpError', 'MAX_BONUS_STEPS', 'MONTH_CAPS', 'STEP_POINTS', 'TO_TEST_DAILY_CAP', 'anyone', 'askCloudflareAi', 'auditStatement', 'betaPointsOn', 'betaRewardsOn', 'boostNow', 'brandedEmail', 'cloudflareAiReady', 'deletePhotoFiles', 'emailSignature', 'giveTesterOfPhase', 'httpsUrl', 'isFoundingMember', 'json', 'kitModuleOn', 'levelAccess', 'member', 'moderator', 'moduleEmailCounts', 'moduleEmailRecipients', 'nowIso', 'optedOutAddresses', 'pendingRewards', 'phaseOn', 'phaseTesters', 'photoFileStored', 'photoSeenBy', 'photosSeenBy', 'pilotPhases', 'pilotPointsOf', 'pilotStageOf', 'placePhoto', 'profileConnections', 'profileLaurels', 'queueModuleEmails', 'readJson', 'recordPhaseCompletePoints', 'recordToTestPoints', 'recordUnsubscribe', 'requireLevel', 'scorecardOn', 'shownProfile', 'signatureAreaOptions', 'standing', 'stillWanted', 'superAdmin', 'superAdminAlert', 'takeBackToTestPoints', 'toTestUsed', 'trimSlash', 'withdrawTesterOfPhase',
  ]);
});

test('collective_plus off: requireLevel gives the same answer as the existing modules’ rule for every level and rule', async () => {
  await setSwitch('collective_plus', false);
  const rules = [
    { kind: 'min', tier: 'community', below: 'locked' }, { kind: 'min', tier: 'storyteller', below: 'locked' },
    { kind: 'min', tier: 'talent', below: 'view' }, { kind: 'min', tier: 'filmmaker', below: 'locked' },
    { kind: 'min', tier: 'studio', below: 'locked' }, { kind: 'pick', tiers: ['talent'], below: 'locked' },
    { kind: 'pick', tiers: ['filmmaker', 'studio'], below: 'view' }, { kind: 'pick', tiers: [], below: 'locked' },
  ];
  for (const rule of rules) {
    // The existing check reads module_access for a module: give 'jobs' this rule and compare.
    await w.db.prepare("insert into module_access (module_id, rule) values ('jobs', ?1) on conflict (module_id) do update set rule = excluded.rule").bind(JSON.stringify(rule)).run();
    for (const tier of LEVELS) {
      const before = await moduleAccessFor(env, { ...people[tier], tier }, 'jobs');
      const kit = await levelAccess(env, people[tier], rule);
      assert.equal(kit, before, `${tier} under ${JSON.stringify(rule)}`);
    }
  }
  await w.db.prepare("delete from module_access where module_id = 'jobs'").run();
});

test('collective_plus on: separate options (Creator no longer includes Talent; Emerging is the base; Studio has all)', async () => {
  await setSwitch('collective_plus', true);
  const talentUp = { kind: 'min', tier: 'talent', below: 'locked' };
  assert.equal(await levelAccess(env, people.filmmaker, talentUp), 'locked');
  assert.equal(await levelAccess(env, people.talent, talentUp), 'full');
  assert.equal(await levelAccess(env, people.studio, talentUp), 'full');
  const emergingUp = { kind: 'min', tier: 'storyteller', below: 'view' };
  for (const t of ['storyteller', 'talent', 'filmmaker', 'studio']) assert.equal(await levelAccess(env, people[t], emergingUp), 'full', t);
  assert.equal(await levelAccess(env, people.community, emergingUp), 'view');
  // A Talent member with a Creator extra (Talent & Creator) passes both.
  await w.db.prepare("insert into collective_plus_extras (id, profile_id, tier, starts_at, granted_at) values (?1, ?2, 'filmmaker', ?3, ?3)")
    .bind(crypto.randomUUID(), people.talent.id, new Date(Date.now() - 1000).toISOString()).run();
  assert.equal(await levelAccess(env, people.talent, { kind: 'min', tier: 'filmmaker', below: 'locked' }), 'full');
  // View as Talent & Creator counts as both; a Super Admin not viewing as a level has full use.
  const viewing = { id: people.community.id, role: 'member', signedIn: true, viewAs: 'talent_creator' };
  assert.equal(await levelAccess(env, viewing, talentUp), 'full');
  assert.equal(await levelAccess(env, { id: crypto.randomUUID(), role: 'super_admin', signedIn: true }, { kind: 'pick', tiers: [], below: 'locked' }), 'full');
  await setSwitch('collective_plus', false);
});

test('requireLevel: a visitor is asked to sign in, a member below the level is refused, a rule object needs no switch', async () => {
  const rule = { kind: 'min', tier: 'talent', below: 'locked' };
  assert.equal((await requireLevel(env, { id: null, role: 'visitor', signedIn: false }, rule)).status, 401);
  const r = await requireLevel(env, people.community, rule);
  assert.deepEqual([r.status, (await r.json()).error], [403, 'level_needed']);
  assert.equal(await requireLevel(env, people.talent, rule), null);
  assert.equal(await requireLevel(env, { id: null, role: 'visitor', signedIn: false }, { kind: 'min', tier: 'community', below: 'locked' }), null);
  await assert.rejects(() => requireLevel(env, people.talent, 'jobs'), /not a kit module/);
});

test('no switch row yet (the Worker is newer than the module\'s migration): 404 for everyone, the Super Admin and moderators too', async () => {
  const route = { method: 'GET', path: '/m/example-hello/greeting', module: 'example_hello' };
  const team = [{ id: crypto.randomUUID(), role: 'super_admin', signedIn: true }, { id: crypto.randomUUID(), role: 'moderator', signedIn: true }];
  assert.equal(await w.db.prepare("select 1 from community_modules where id = 'example_hello'").first(), null);
  for (const actor of team) {
    const gate = await moduleOffResponse(env, route, actor);
    assert.deepEqual([gate?.status, (await gate?.json())?.error], [404, 'module_off'], `${actor.role}: the gate`);
    const level = await requireLevel(env, actor, 'example_hello');
    assert.deepEqual([level?.status, (await level?.json())?.error], [404, 'module_off'], `${actor.role}: requireLevel`);
  }
  // Once the row exists (still off), the team gets through again, as on every switch; members still don't.
  await setSwitch('example_hello', false);
  for (const actor of team) {
    assert.equal(await moduleOffResponse(env, route, actor), null, `${actor.role}: the gate, row off`);
    // Past the switch: the Super Admin has full use; a moderator then meets the module's level rule like anyone else.
    const level = await requireLevel(env, actor, 'example_hello');
    if (actor.role === 'super_admin') assert.equal(level, null, 'super_admin: requireLevel, row off');
    else assert.notEqual((await level?.json())?.error, 'module_off', `${actor.role}: requireLevel, row off`);
  }
  assert.equal((await moduleOffResponse(env, route, people.studio)).status, 404);
  await w.db.prepare("delete from community_modules where id = 'example_hello'").run();
});

test('a kit switch with no row reads OFF (an existing switch with no row reads on); its parent must be on too', async () => {
  assert.ok(isKitModule('example_hello'));
  assert.equal(await kitModuleOn(env, 'example_hello'), false);
  const off = await requireLevel(env, people.studio, 'example_hello');
  assert.deepEqual([off.status, (await off.json()).error], [404, 'module_off']);
  await setSwitch('example_hello', true);
  assert.equal(await kitModuleOn(env, 'example_hello'), true);
  assert.equal(await requireLevel(env, people.storyteller, 'example_hello'), null);
  assert.equal((await requireLevel(env, people.community, 'example_hello')).status, 403);
  await setSwitch('example_hello', false);
});

test('SWITCH-CHAIN-001: a kit module is on only while every switch above it is on, grandparents included', async () => {
  // beta_to_test (feature) -> beta_hq (kit module that names a parent) -> beta_builder_scorecard (existing switch).
  const chain = ['beta_to_test', 'beta_hq', 'beta_builder_scorecard'];
  const before = {};
  for (const id of chain) before[id] = await w.db.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  for (const id of chain) await setSwitch(id, true);
  assert.equal(await kitModuleOn(env, 'beta_to_test'), true);
  assert.equal(await kitModuleOn(env, 'beta_hq'), true);
  await setSwitch('beta_builder_scorecard', false);
  assert.equal(await kitModuleOn(env, 'beta_hq'), false, 'its parent off turns a kit module off');
  assert.equal(await kitModuleOn(env, 'beta_to_test'), false, 'a grandparent off turns a feature off (before: only one level up was read)');
  await setSwitch('beta_builder_scorecard', true);
  await setSwitch('beta_hq', false);
  assert.equal(await kitModuleOn(env, 'beta_to_test'), false);
  for (const id of chain) {
    if (before[id]) await setSwitch(id, before[id].enabled === 1);
    else await w.db.prepare('delete from community_modules where id = ?1').bind(id).run();
  }
});

test('the gate makes no new query for the existing routes; kit routes are gated, the team passes', async () => {
  let queries = 0;
  const counting = { DB: { prepare: (...a) => { queries++; return w.db.prepare(...a); } } };
  for (const r of router.routes.filter((x) => !isKitModule(x.module)).slice(0, 400)) {
    const before = queries;
    await moduleOffResponse(counting, r, people.studio);
    // Only the eight switches moduleGate.js always read, and features under a gate, read anything; nothing new. A SEEDED_OFF
    // switch (main's rule) also reads its own row, once per isolate, so a seeded feature under a gate (admin_card_v2) reads two.
    if (!['casting', 'discovery', 'front_site', 'jobs', 'lounge_chat', 'polls', 'resources', 'talent'].includes(r.module)) {
      assert.ok(queries - before <= (SEEDED_OFF.has(r.module) ? 2 : 1), `${r.method} ${r.path}: ${queries - before} queries`);
    }
  }
  const route = { method: 'GET', path: '/m/example-hello/greeting', module: 'example_hello' };
  assert.equal((await moduleOffResponse(env, route, people.studio)).status, 404);
  assert.equal(await moduleOffResponse(env, route, { id: crypto.randomUUID(), role: 'moderator', signedIn: true }), null);
});

test('kit routes are mounted from modules/*/worker/routes.js; a sample only with KIT_SAMPLES on', async () => {
  const samples = KIT_MODULES.filter((m) => m.sample).map((m) => m.id);
  assert.ok(samples.includes('example_hello'));
  assert.ok(!router.routes.some((r) => samples.includes(r.module)), 'samples are never in the main router');
  assert.ok(sampleRouter.routes.some((r) => r.path === '/m/example-hello/greeting'));
  for (const r of [...router.routes, ...sampleRouter.routes]) assert.ok(r.module && typeof r.allow === 'function', `${r.path} names its module and policy`);
  const res = await w.call('/m/example-hello/greeting');
  assert.deepEqual([res.status, res.body.error], [404, 'not_found'], 'no KIT_SAMPLES: the sample route does not exist');
});
