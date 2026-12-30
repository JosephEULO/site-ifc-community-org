// member_levels_editor (MOD-001; owner, Dec 23, 2026): the Super Admin edits a member level's shown name, Unlocks list and
// monthly price (new sign-ups only). migrations/0087_member_levels_editor.sql, src/levelEdits.js, src/modules/memberLevels.js
// and the price checks in src/modules/billing.js. Stripe is a fake answered in this file; made-up people and keys only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { stripeSignature, START_PLANS, PRICE_CHANGED, PRICE_NOT_READY } from '../src/modules/billing.js';
import { memberLevelRoutes } from '../src/modules/memberLevels.js';

const SK = 'sk_test_' + 'FakeKeyForLevels012345678';
const WHSEC = 'whsec_' + 'FakeLevelsSecret012345678';
/** The fake Stripe's prices, and every Checkout Session it was asked for. */
const stripePrices = {};
const sessions = [];
const emails = [];
const outbound = async (req) => {
  const url = new URL(req.url);
  if (url.hostname === 'api.brevo.com') { emails.push(await req.json()); return Response.json({ messageId: '<m@brevo>' }, { status: 201 }); }
  const price = /^\/v1\/prices\/(.+)$/.exec(url.pathname);
  if (price) return stripePrices[price[1]] ? Response.json(stripePrices[price[1]]) : Response.json({ error: { message: 'No such price' } }, { status: 404 });
  if (url.pathname === '/v1/checkout/sessions') {
    const f = new URLSearchParams(await req.text());
    sessions.push(f.get('line_items[0][price]'));
    return Response.json({ url: 'https://checkout.example.test/pay' });
  }
  return new Response('{}', { status: 404 });
};
const monthly = (id, cents) => { stripePrices[id] = { id, active: true, currency: 'usd', unit_amount: cents, recurring: { interval: 'month', interval_count: 1 } }; };

let w; let n = 0; let evt = 0;
let boss; let mod; let ana; let ben; let cal; let dee;
async function person(name, role = 'member') {
  const id = crypto.randomUUID();
  const token = 'tok-ml' + String(++n).padStart(4, '0') + 'c'.repeat(40);
  await w.db.batch([
    w.db.prepare("insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, '')").bind(id, `ml${n}@example.test`, name, `ml${n}`, role),
    w.db.prepare('insert into account_settings (profile_id) values (?1)').bind(id),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  return { id, token, name };
}
const post = (who, path, body = {}, headers) => w.call(path, { method: 'POST', token: who?.token, body, headers });
const get = (who, path) => w.call(path, { token: who?.token });
const editor = (on) => w.db.prepare("insert or replace into community_modules (id, enabled) values ('member_levels_editor', ?1)").bind(on ? 1 : 0).run();
const prices = async (who = null) => Object.fromEntries((await get(who, '/billing/plans')).body.map((p) => [p.tier, p.price_cents]));
const lastAudit = async () => { const r = await w.db.prepare('select * from audit_log order by rowid desc limit 1').first(); return { ...r, before: JSON.parse(r.before ?? 'null'), after: JSON.parse(r.after ?? 'null') }; };
const audits = async () => (await w.db.prepare('select count(*) as n from audit_log').first()).n;
async function send(type, object) {
  const payload = JSON.stringify({ id: `evt_ml${String(++evt).padStart(6, '0')}`, type, livemode: false, data: { object } });
  const at = Math.floor(Date.now() / 1000);
  const res = await w.mf.dispatchFetch('https://data.local/stripe-webhook', { method: 'POST', body: payload,
    headers: { 'Stripe-Signature': `t=${at},v1=${await stripeSignature(payload, WHSEC, at)}`, 'Content-Type': 'application/json' } });
  return (await res.json()).outcome;
}
const end = () => Math.floor(Date.now() / 1000) + 30 * 86400;
async function subscribe(who, priceId, cents, type = 'customer.subscription.created', status = 'active') {
  await w.db.prepare('insert or ignore into billing_customers (profile_id, stripe_customer_id) values (?1, ?2)').bind(who.id, `cus_${who.id.slice(0, 8)}`).run();
  return send(type, { id: `sub_${who.id.slice(0, 8)}`, customer: `cus_${who.id.slice(0, 8)}`, status, current_period_end: end(), cancel_at_period_end: false,
    items: { data: [{ price: { id: priceId, ...(cents === undefined ? {} : { unit_amount: cents }) } }] }, metadata: { profile_id: who.id } });
}
const ownPrice = async (who) => (await get(who, '/billing/summary')).body.subscription?.priceCents;

before(async () => {
  w = await startWorker({ outbound, bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'xkeysib-test', BREVO_SENDER_EMAIL: 'news@example.test', BREVO_SENDER_NAME: 'Indie Film Collective', STRIPE_SECRET_KEY: SK, STRIPE_WEBHOOK_SECRET: WHSEC, APP_ORIGIN: 'https://app.example.test/' } });
  [boss, mod, ana, ben, cal, dee] = [await person('Pat Owner', 'super_admin'), await person('Mo Lane', 'moderator'), await person('Ana Field'), await person('Ben Marsh'), await person('Cal Reed'), await person('Dee Holt')];
});
after(() => w?.mf.dispose());

test('off to start: the migration seeds the switch off, every route answers 404, and prices are the ones from before', async () => {
  assert.equal((await w.db.prepare("select enabled from community_modules where id = 'member_levels_editor'").first()).enabled, 0);
  assert.equal((await get(null, '/member-levels')).status, 404);
  assert.equal((await post(boss, '/admin/member-levels/talent', { name: 'X', unlocks: [] })).body.error, 'module_off');
  assert.equal((await post(boss, '/admin/member-levels/talent/price', { price_cents: 100, was_cents: 1999 })).body.error, 'module_off');
  assert.deepEqual(await prices(), Object.fromEntries(START_PLANS));
  assert.deepEqual(START_PLANS, [['storyteller', 999], ['talent', 1999], ['filmmaker', 2999], ['talent_creator', 3999], ['studio', 4999]]);
});

test('only the Super Admin edits: members, moderators, visitors and a Super Admin viewing as a level are refused', async () => {
  await editor(true);
  await w.db.prepare("insert or replace into community_modules (id, enabled) values ('view_as', 1)").run();
  const before = await audits();
  for (const r of memberLevelRoutes.filter((x) => x.method === 'POST')) {
    const path = r.path.replace(':id', 'talent');
    const body = { name: 'Performer', unlocks: [], price_cents: 1500, was_cents: 1999 };
    assert.equal((await post(ana, path, body)).status, 403, path);
    assert.equal((await post(mod, path, body)).status, 403, path);
    assert.equal((await post(null, path, body)).status, 401, path);
    assert.equal((await post(boss, path, body, { 'X-View-As': 'talent' })).status, 403, path);
  }
  assert.equal((await prices()).talent, 1999);
  assert.equal(await audits(), before);
});

test('a name and list: saved, shown to everyone, one audit line; empty is the built-in wording again; ids never change', async () => {
  const words = { name: '  Collective+   Performer ', unlocks: ['A listing', '', ' A listing ', 'Casting calls'] };
  assert.deepEqual((await post(boss, '/admin/member-levels/talent', words)).body, { id: 'talent', name: 'Collective+ Performer', unlocks: ['A listing', 'Casting calls'] });
  const list = (await get(null, '/member-levels')).body;
  assert.deepEqual(list.map((l) => l.id), ['community', 'storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio']);
  assert.deepEqual(list.find((l) => l.id === 'talent'), { id: 'talent', name: 'Collective+ Performer', unlocks: ['A listing', 'Casting calls'], price_cents: 1999 });
  assert.equal(list[0].price_cents, null);
  const line = await lastAudit();
  assert.deepEqual([line.actor_id, line.area, line.target_id, line.before, line.after], [boss.id, 'module', 'talent', { name: null, unlocks: null }, { name: 'Collective+ Performer', unlocks: ['A listing', 'Casting calls'] }]);
  const count = await audits();
  assert.equal((await post(boss, '/admin/member-levels/talent', words)).status, 200); // nothing new: no second line
  assert.equal(await audits(), count);
  for (const [body, words2] of [[{ name: 'x'.repeat(41), unlocks: [] }, /40 characters/], [{ name: 'studio', unlocks: [] }, /already has that name/], [{ name: '', unlocks: Array.from({ length: 9 }, (_, i) => `line ${i}`) }, /8 lines/],
    [{ name: '', unlocks: ['x'.repeat(81)] }, /80 characters/], [{ name: 5, unlocks: [] }, /didn’t look right/], [{ name: '', unlocks: 'no' }, /didn’t look right/]]) {
    const r = await post(boss, '/admin/member-levels/talent', body);
    assert.equal(r.status, 400); assert.match(r.body.errors[0], words2);
  }
  assert.equal((await post(boss, '/admin/member-levels/platinum', { name: 'Gold', unlocks: [] })).status, 400);
  assert.deepEqual((await post(boss, '/admin/member-levels/talent', { name: 'Collective+ Talent', unlocks: [] })).body, { id: 'talent', name: null, unlocks: null });
  assert.equal((await w.db.prepare('select count(*) as n from member_level_words').first()).n, 0);
});

test('bad amounts are refused: not whole cents, zero, below, above, not a number, Community, and a price that moved on', async () => {
  const before = await audits();
  for (const cents of [0, -100, 49, 50001, 12.5, '1299', null, undefined, Number.MAX_SAFE_INTEGER]) {
    assert.equal((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: cents, was_cents: 999 })).status, 400, String(cents));
  }
  assert.match((await post(boss, '/admin/member-levels/community/price', { price_cents: 500, was_cents: null })).body.errors[0], /always free/);
  assert.equal((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: 1299, was_cents: 899 })).status, 409);
  assert.equal((await prices()).storyteller, 999);
  assert.equal(await audits(), before);
});

test('a price edit: new sign-ups get it, a member who already pays keeps theirs, also at renewal, and no subscription row changes', async () => {
  monthly('price_Emerging0999', 999); monthly('price_Emerging1299', 1299);
  assert.equal((await post(boss, '/billing/plans/storyteller', { trial_days: 7, stripe_price_id: 'price_Emerging0999' })).status, 200);
  assert.equal(await subscribe(ana, 'price_Emerging0999', 999), 'subscription active (storyteller)');
  // A subscription recorded before this column existed: null, and it still reads the price from before any edit.
  assert.equal(await subscribe(ben, 'price_Emerging0999', 999), 'subscription active (storyteller)');
  await w.db.prepare('update subscriptions set price_cents = null where profile_id = ?1').bind(ben.id).run();
  const rows = async () => (await w.db.prepare('select * from subscriptions order by profile_id').all()).results;
  const kept = await rows();

  assert.deepEqual((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: 1299, was_cents: 999 })).body, { id: 'storyteller', price_cents: 1299 });
  const line = await lastAudit();
  assert.deepEqual([line.actor_id, line.area, line.before, line.after], [boss.id, 'billing', { price_cents: 999 }, { price_cents: 1299 }]);
  assert.match(line.detail, /\$9\.99 → \$12\.99 a month, for new sign-ups only/);
  assert.deepEqual(await rows(), kept);
  assert.equal((await prices()).storyteller, 1299);
  assert.equal((await post(cal, '/billing/checkout-plan', { tier: 'storyteller' })).body.priceCents, 1299);
  assert.deepEqual([await ownPrice(ana), await ownPrice(ben)], [999, 999]);

  // The new Stripe price goes in; the old one is remembered, so Ana's renewal is still hers, at her price.
  assert.equal((await post(boss, '/billing/plans/storyteller', { trial_days: 7, stripe_price_id: 'price_Emerging1299' })).status, 200);
  assert.equal((await w.db.prepare("select price_cents from tier_plans where tier = 'storyteller'").first()).price_cents, 999); // the first price is kept under the edit
  assert.equal(await subscribe(ana, 'price_Emerging0999', 999, 'customer.subscription.updated'), 'subscription active (storyteller)');
  assert.equal(await ownPrice(ana), 999);
  // Cal joins at the new price; a later edit doesn't touch it either.
  assert.equal(await subscribe(cal, 'price_Emerging1299', undefined), 'subscription active (storyteller)');
  assert.equal(await ownPrice(cal), 1299);
  assert.equal((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: 1499, was_cents: 1299 })).status, 200);
  assert.deepEqual([await ownPrice(ana), await ownPrice(ben), await ownPrice(cal)], [999, 999, 1299]);
  assert.equal((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: 1299, was_cents: 1499 })).status, 200);
});

test('the shown price is the charged price: checkout refuses a stale page and a Stripe price of another amount', async () => {
  const buy = (body) => post(dee, '/billing/checkout', { tier: 'storyteller', ...body });
  assert.deepEqual((await buy({ price_cents: 999 })).body.errors, [PRICE_CHANGED]);
  assert.deepEqual((await buy({})).body.errors, [PRICE_CHANGED]);
  assert.equal((await buy({ price_cents: 1299 })).body.url, 'https://checkout.example.test/pay');
  assert.deepEqual(sessions.splice(0), ['price_Emerging1299']);
  assert.equal(stripePrices.price_Emerging1299.unit_amount, 1299);
  // The price is edited and Stripe still has the old one: nothing opens until the new Stripe price is saved.
  assert.equal((await post(boss, '/admin/member-levels/storyteller/price', { price_cents: 1399, was_cents: 1299 })).status, 200);
  assert.deepEqual((await buy({ price_cents: 1399 })).body.errors, [PRICE_NOT_READY]);
  for (const wrong of [{ unit_amount: 1399, currency: 'eur' }, { unit_amount: 1399, active: false }, { unit_amount: 1399, recurring: { interval: 'year', interval_count: 1 } }]) {
    const was = stripePrices.price_Emerging1299;
    stripePrices.price_Emerging1299 = { ...was, ...wrong };
    assert.equal((await buy({ price_cents: 1399 })).status, 409, JSON.stringify(wrong));
    stripePrices.price_Emerging1299 = was;
  }
  assert.deepEqual(sessions, []);
});

test('switched off again: the prices from before are shown and charged together, members keep theirs, and it all comes back on', async () => {
  await editor(false);
  assert.deepEqual(await prices(), Object.fromEntries(START_PLANS));
  assert.equal((await post(dee, '/billing/checkout-plan', { tier: 'storyteller' })).body.priceCents, 999);
  // Stripe still has the edited amount: refuse, never charge $12.99 for a page that says $9.99.
  assert.deepEqual((await post(dee, '/billing/checkout', { tier: 'storyteller', price_cents: 999 })).body.errors, [PRICE_NOT_READY]);
  assert.deepEqual((await post(dee, '/billing/checkout', { tier: 'storyteller', price_cents: 1399 })).body.errors, [PRICE_CHANGED]);
  assert.deepEqual(sessions, []);
  assert.deepEqual([await ownPrice(ana), await ownPrice(cal)], [999, 1299]);
  // A level whose price was never edited opens checkout exactly as before, with no extra question to Stripe.
  await post(boss, '/billing/plans/talent', { trial_days: 0, stripe_price_id: 'price_TalentPlain1' });
  assert.equal((await post(dee, '/billing/checkout', { tier: 'talent' })).status, 200);
  assert.deepEqual(sessions.splice(0), ['price_TalentPlain1']);
  await editor(true);
  assert.equal((await prices()).storyteller, 1399);
});

test('the trial reminder email names the level as the Super Admin words it, and the built-in name while that is off', async () => {
  const remind = async () => {
    await w.db.prepare("insert into email_outbox (template, profile_id, data) values ('trial_ending', ?1, ?2)").bind(dee.id, JSON.stringify({ tier: 'storyteller', trialEnd: '2027-01-05T00:00:00.000Z' })).run();
    emails.length = 0;
    assert.equal((await post(boss, '/senders/emails/run')).status, 200);
    assert.equal(emails.length, 1);
    return JSON.stringify(emails[0]);
  };
  await post(boss, '/admin/member-levels/storyteller', { name: 'First Steps', unlocks: [] });
  const edited = await remind();
  assert.match(edited, /First Steps/); assert.doesNotMatch(edited, /Collective\+ Emerging/);
  await editor(false);
  assert.match(await remind(), /Collective\+ Emerging/);
});
