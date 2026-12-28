// PLUS-002 (owner, Dec 22, 2026): "Choose a path". Collective+ Talent & Creator is a path a member pays for ($39.99, plan
// talent_creator, level Creator with Talent added while collective_plus is on); Studio is not available yet (checkout
// refuses it; members who already have Studio keep it). migrations/0094_plus_paths_pricing.sql, src/modules/billing.js,
// src/modules/collectivePlus.js. No Stripe product or price is created here: Stripe is a fake answered in this file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { stripeSignature, START_PLANS, STUDIO_NOT_AVAILABLE, TALENT_CREATOR_NEEDS_PLUS, levelOfPlan } from '../src/modules/billing.js';

const SK = 'sk_test_' + 'FakeKeyForPaths0123456789';
const WHSEC = 'whsec_' + 'FakePathsSecret0123456789';
const outbound = async () => new Response('{}', { status: 404 });

let w;
let n = 0;
async function person(name, { role = 'member', tier = 'community' } = {}) {
  const id = crypto.randomUUID();
  const token = 'tok-pp' + String(++n).padStart(4, '0') + 'b'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location, tier) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, `pp${n}@example.test`, name, `pp${n}`, role, '', tier),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name };
}
const post = (who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (who, path) => w.call(path, { token: who?.token });
const switchTo = (id, on) => w.db.prepare('insert or replace into community_modules (id, enabled) values (?2, ?1)').bind(on ? 1 : 0, id).run();
let evt = 0;
async function send(type, object) {
  const payload = JSON.stringify({ id: `evt_pp${String(++evt).padStart(6, '0')}`, type, livemode: false, data: { object } });
  const at = Math.floor(Date.now() / 1000);
  const res = await w.mf.dispatchFetch('https://data.local/stripe-webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${at},v1=${await stripeSignature(payload, WHSEC, at)}`, 'Content-Type': 'application/json' }, body: payload,
  });
  return (await res.json()).outcome;
}

let boss; let dana; let eli; let kept;
before(async () => {
  w = await startWorker({ outbound, bindings: { STRIPE_SECRET_KEY: SK, STRIPE_WEBHOOK_SECRET: WHSEC, APP_ORIGIN: 'https://app.example.test/' } });
  boss = await person('Pat Owner', { role: 'super_admin' });
  dana = await person('Dana Fields');
  eli = await person('Eli Marsh');
  kept = await person('Kit Studio');
});
after(() => w?.mf.dispose());

test('the migration lets tier_plans hold Talent & Creator and gives subscriptions a plan column', async () => {
  await w.db.prepare("insert into tier_plans (tier, price_cents) values ('talent_creator', 3999)").run();
  await w.db.prepare("delete from tier_plans where tier = 'talent_creator'").run();
  const cols = (await w.db.prepare("select name from pragma_table_info('subscriptions')").all()).results.map((r) => r.name);
  assert.ok(cols.includes('plan'));
  await assert.rejects(w.db.prepare("insert into tier_plans (tier, price_cents) values ('platinum', 1)").run(), /CHECK/);
});

test('the owner’s prices: Emerging $9.99, Talent $19.99, Creator $29.99, Talent & Creator $39.99 (Studio $49.99 stays listed)', async () => {
  assert.deepEqual(START_PLANS, [['storyteller', 999], ['talent', 1999], ['filmmaker', 2999], ['talent_creator', 3999], ['studio', 4999]]);
  assert.deepEqual((await get(null, '/billing/plans')).body.map((p) => [p.tier, p.price_cents]), START_PLANS);
  assert.equal(levelOfPlan('talent_creator'), 'filmmaker');
  assert.equal(levelOfPlan('talent'), 'talent');
});

test('Studio isn’t available yet: checkout refuses it', async () => {
  for (const path of ['/billing/checkout-plan', '/billing/checkout']) {
    const r = await post(dana, path, { tier: 'studio' });
    assert.deepEqual(r.body.errors, [STUDIO_NOT_AVAILABLE], path);
  }
});

test('Talent & Creator is offered only while Collective+ levels is on', async () => {
  assert.deepEqual((await post(dana, '/billing/checkout-plan', { tier: 'talent_creator' })).body.errors, [TALENT_CREATOR_NEEDS_PLUS]);
  await switchTo('collective_plus', true);
  const plan = (await post(dana, '/billing/checkout-plan', { tier: 'talent_creator' })).body;
  assert.deepEqual([plan.tier, plan.priceCents, plan.ready], ['talent_creator', 3999, false]);
  assert.equal((await post(boss, '/billing/plans/talent_creator', { trial_days: 0, stripe_price_id: 'price_TalentCreator1' })).status, 200);
  assert.equal((await post(dana, '/billing/checkout-plan', { tier: 'talent_creator' })).body.ready, true);
});

test('paying for Talent & Creator gives level Creator with Talent added; the plan is kept on the subscription', async () => {
  await w.db.prepare("insert into billing_customers (profile_id, stripe_customer_id) values (?1, 'cus_Dana1')").bind(dana.id).run();
  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  const outcome = await send('customer.subscription.created', { id: 'sub_Dana1', customer: 'cus_Dana1', status: 'active',
    items: { data: [{ price: { id: 'price_TalentCreator1' } }] }, current_period_end: end, cancel_at_period_end: false, metadata: { profile_id: dana.id } });
  assert.equal(outcome, 'subscription active (talent_creator)');
  const row = await w.db.prepare('select tier, plan from subscriptions where profile_id = ?1').bind(dana.id).first();
  assert.deepEqual({ ...row }, { tier: 'filmmaker', plan: 'talent_creator' });
  const summary = (await get(dana, '/billing/summary')).body;
  assert.deepEqual([summary.tier, summary.subscription.tier, summary.subscription.plan], ['filmmaker', 'filmmaker', 'talent_creator']);
  const me = (await get(dana, '/collective-plus/me')).body;
  assert.deepEqual([me.option, me.main], ['talent_creator', 'filmmaker']);
  // A module for Collective+ Talent only lets her in because Talent is added.
  await w.db.prepare("insert or replace into module_access (module_id, rule) values ('talent', ?1)").bind(JSON.stringify({ kind: 'pick', tiers: ['talent'], below: 'view' })).run();
  await switchTo('talent', true);
  assert.equal((await get(dana, '/talent/access')).body.canList, true);
  // Without the paid plan, Creator alone doesn't get Talent while Collective+ levels is on.
  await w.db.prepare("update profiles set tier = 'filmmaker' where id = ?1").bind(eli.id).run();
  assert.equal((await get(eli, '/collective-plus/me')).body.option, 'creator');
});

test('a hand-set level wins over the paid plan, and the Talent part ends with it', async () => {
  assert.equal((await post(boss, `/billing/members/${dana.id}/tier`, { tier: 'storyteller' })).status, 200);
  assert.equal((await get(dana, '/collective-plus/me')).body.option, 'emerging');
  assert.equal((await post(boss, `/billing/members/${dana.id}/tier/clear`, {})).status, 200);
  assert.equal((await get(dana, '/collective-plus/me')).body.option, 'talent_creator');
  await w.db.prepare("update subscriptions set status = 'canceled', current_period_end = ?2 where profile_id = ?1").bind(dana.id, new Date(Date.now() - 1000).toISOString()).run();
  // The Talent part ends with the paid period at once; the saved level follows at the next tier refresh (refresh_tiers).
  assert.equal((await get(dana, '/collective-plus/me')).body.option, 'creator');
});

test('a member already on Studio keeps it: the Super Admin can still set Studio, and a Studio subscription still renews', async () => {
  assert.equal((await post(boss, `/billing/members/${kept.id}/tier`, { tier: 'studio' })).body.tier, 'studio');
  assert.equal((await get(kept, '/billing/summary')).body.tier, 'studio');
  assert.equal((await post(boss, `/billing/members/${kept.id}/tier/clear`, {})).status, 200);
  await post(boss, '/billing/plans/studio', { trial_days: 0, stripe_price_id: 'price_Studio1' });
  await w.db.prepare("insert into billing_customers (profile_id, stripe_customer_id) values (?1, 'cus_Kit1')").bind(kept.id).run();
  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  assert.equal(await send('customer.subscription.updated', { id: 'sub_Kit1', customer: 'cus_Kit1', status: 'active',
    items: { data: [{ price: { id: 'price_Studio1' } }] }, current_period_end: end, cancel_at_period_end: false }), 'subscription active (studio)');
  assert.equal((await get(kept, '/billing/summary')).body.tier, 'studio');
  assert.deepEqual((await post(kept, '/billing/checkout-plan', { tier: 'studio' })).body.errors, ['You already have a membership. Change it from Manage billing.']);
});
