// Piece 11 on the data service: memberships and payments (20261113100000_memberships_payments.sql and the Stripe Edge
// Functions create-checkout, billing-portal, stripe-status and stripe-webhook). Stripe is a fake answered through
// Miniflare's outbound service, with made-up keys; nothing leaves the machine. Each test names the rule it checks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from './helpers.mjs';
import { sha256Hex } from '../src/actor.js';
import { stripeSignature, verifyStripeSignature, STRIPE_NOT_CONNECTED, STRIPE_KEYS_IN_DASHBOARD } from '../src/modules/billing.js';

const SK = 'sk_test_' + 'FakeKeyForTests0123456789';
const WHSEC = 'whsec_' + 'FakeSigningSecret0123456789';
const PK = 'pk_test_' + 'FakePublishable0123456789';
const LOUNGE = '66666666-6666-4666-8666-000000000001';
const CREW = '66666666-6666-4666-8666-000000000002';
const LAB = '66666666-6666-4666-8666-000000000003';
const CAST = '66666666-6666-4666-8666-000000000004';

let stripeCalls = [];
let stripeAnswer = {};
const outbound = async (req) => {
  const url = new URL(req.url);
  if (url.hostname !== 'api.stripe.com') return new Response('no', { status: 404 });
  const body = req.method === 'POST' ? Object.fromEntries(new URLSearchParams(await req.text())) : null;
  stripeCalls.push({ method: req.method, path: url.pathname, body, auth: req.headers.get('Authorization'), version: req.headers.get('Stripe-Version') });
  const a = stripeAnswer[`${req.method} ${url.pathname}`] ?? { status: 404, body: { error: { message: 'No such thing' } } };
  return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
};

let off; let on;
let n = 0;
const people = new Map();
async function person(w, { name, role = 'member', extra = {} }) {
  const id = crypto.randomUUID();
  const token = 'tok-bl' + String(++n).padStart(4, '0') + 'a'.repeat(40);
  await w.db.batch([
    w.db.prepare('insert into profiles (id, email, display_name, handle, platform_role, location) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, `bl${n}@example.test`, name, `bl${n}`, role, ''),
    w.db.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), id, new Date(Date.now() + 86400e3).toISOString()),
  ]);
  for (const [k, v] of Object.entries(extra)) await w.db.prepare(`update profiles set ${k} = ?2 where id = ?1`).bind(id, v).run();
  const p = { id, token, name, handle: `bl${n}` };
  people.set(id, p);
  return p;
}
async function spaces(w) {
  await w.db.batch([
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lounge', 'The Lounge', 'public', 'lounge')").bind(LOUNGE),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'crew', 'Crew Room', 'members', 'group')").bind(CREW),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'lab', 'Indie Film Lab', 'application', 'lab')").bind(LAB),
    w.db.prepare("insert into spaces (id, slug, name, visibility, kind) values (?1, 'cast', 'Casting Couch', 'members', 'group')").bind(CAST),
  ]);
}
const post = (w, who, path, body = {}) => w.call(path, { method: 'POST', token: who?.token, body });
const get = (w, who, path) => w.call(path, { token: who?.token });
const lines = async (w, sql, ...binds) => (await w.db.prepare(sql).bind(...binds).all()).results;
const lastAudit = async (w, k = 1) => (await lines(w, 'select area, summary, detail from audit_log order by id desc limit ?1', k)).reverse().map((r) => [r.area, r.summary, JSON.parse(r.detail)]);

let admin; let ana; let ben; let bot; let gone;
let sAdmin; let sAna; let sBen; let sCy;

before(async () => {
  [off, on] = await Promise.all([
    startWorker({ outbound }),
    startWorker({ outbound, bindings: { STRIPE_SECRET_KEY: SK, STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PUBLISHABLE_KEY: PK, APP_ORIGIN: 'https://app.example.test/' } }),
  ]);
  await Promise.all([spaces(off), spaces(on)]);
  admin = await person(off, { name: 'Joseph Admin', role: 'super_admin' });
  ana = await person(off, { name: 'Ana Reyes' });
  ben = await person(off, { name: 'Ben Ito' });
  bot = await person(off, { name: 'Guide Bot', extra: { is_ai: 1 } });
  gone = await person(off, { name: 'Gone Person', extra: { deleted_at: '2026-10-01' } });
  sAdmin = await person(on, { name: 'Stripe Admin', role: 'super_admin' });
  sAna = await person(on, { name: 'Sana Payer' });
  sBen = await person(on, { name: 'Sben Referrer' });
  sCy = await person(on, { name: 'Scy Plain' });
});
after(() => Promise.all([off, on].map((w) => w?.mf.dispose())));

test('off by default, as on Supabase: no keys means not connected, no Stripe calls, keys refused in Admin', async () => {
  const s = await get(off, ana, '/billing/summary');
  assert.equal(s.status, 200);
  assert.deepEqual(s.body, { tier: 'community', source: 'free', handTier: null, subscription: null, trialAvailable: true, billingConnected: false, isAmbassador: false, canHaveReferralLink: false });
  assert.equal((await get(off, null, '/billing/summary')).status, 401);
  assert.deepEqual((await get(off, ana, `/billing/summary?member=${ben.id}`)).body.errors, ['Member not found.']);
  assert.deepEqual((await get(off, null, '/billing/plans')).body, [
    { tier: 'storyteller', price_cents: 999, trial_days: 0, stripe_price_id: null }, { tier: 'talent', price_cents: 1999, trial_days: 0, stripe_price_id: null },
    { tier: 'filmmaker', price_cents: 2999, trial_days: 0, stripe_price_id: null }, { tier: 'talent_creator', price_cents: 3999, trial_days: 0, stripe_price_id: null },
    { tier: 'studio', price_cents: 4999, trial_days: 0, stripe_price_id: null },
  ], 'Supabase’s starting plans while D1 has no rows');
  const plan = await post(off, ana, '/billing/checkout-plan', { tier: 'talent' });
  assert.deepEqual(plan.body, { tier: 'talent', priceCents: 1999, trialDays: 0, stripePriceId: null, stripeCustomerId: null, profileId: ana.id, codeId: null, promotionCodeId: null, code: null, ready: false });
  stripeCalls = [];
  for (const path of ['/billing/checkout', '/billing/portal']) {
    const r = await post(off, ana, path, { tier: 'talent' });
    assert.equal(r.status, 503, path);
    assert.deepEqual([r.body.errors, r.body.connected], [[STRIPE_NOT_CONNECTED], false]);
  }
  const check = await post(off, admin, '/billing/stripe/check');
  assert.equal(check.status, 503);
  const hook = await off.mf.dispatchFetch('https://data.local/stripe-webhook', { method: 'POST', body: '{}' });
  assert.equal(hook.status, 503);
  assert.deepEqual(await hook.json(), { error: STRIPE_NOT_CONNECTED, connected: false });
  assert.equal(stripeCalls.length, 0);
  assert.deepEqual((await get(off, admin, '/billing/stripe')).body, {
    mode: null, publishableKey: null, secretKeySaved: false, secretKeyHint: null, webhookSecretSaved: false, webhookSecretHint: null,
    connectedAt: null, checkedAt: null, checkOk: null, checkMessage: null, lastEventAt: null,
  });
  assert.deepEqual((await get(off, ana, '/billing/stripe')).body.errors, ['Only the Super Admin can see the Stripe connection.']);
  assert.deepEqual((await post(off, admin, '/billing/stripe/keys', { secret_key: SK })).body.errors, [STRIPE_KEYS_IN_DASHBOARD]);
  assert.deepEqual((await post(off, admin, '/billing/stripe/keys/remove')).body.errors, [STRIPE_KEYS_IN_DASHBOARD]);
  assert.deepEqual((await post(off, ana, '/billing/stripe/keys', {})).body.errors, ['Only the Super Admin connects Stripe.']);
  const notAdmin = await post(off, ana, '/billing/stripe/check');
  assert.equal(notAdmin.status, 403);
  assert.deepEqual(notAdmin.body.errors, ['Only the Super Admin can check the Stripe connection.']);
});

test('plans and billing settings: the Super Admin’s alone, with their checks and audit lines (save_tier_plan, save_billing_settings)', async () => {
  assert.deepEqual((await post(off, ana, '/billing/plans/talent', { trial_days: 7 })).body.errors, ['Only the Super Admin changes plans.']);
  assert.deepEqual((await post(off, admin, '/billing/plans/community', { trial_days: 7 })).body.errors, ['The free tier has no plan.']);
  assert.deepEqual((await post(off, admin, '/billing/plans/talent', { trial_days: 5 })).body.errors, ['A trial is off, 7, 14 or 30 days.']);
  assert.deepEqual((await post(off, admin, '/billing/plans/talent', { trial_days: 7, stripe_price_id: 'prod_123' })).body.errors,
    ['A Stripe price ID starts with price_ (copy it from the product in Stripe).']);
  const saved = await post(off, admin, '/billing/plans/talent', { trial_days: 14, stripe_price_id: ' price_Talent123 ' });
  assert.equal(saved.body.tier, 'talent');
  assert.deepEqual([saved.body.price_cents, saved.body.trial_days, saved.body.stripe_price_id], [1999, 14, 'price_Talent123']);
  assert.deepEqual(await lastAudit(off), [['billing', 'Changed the talent plan', 'Trial: 14 days (was off). Stripe price price_Talent123.']]);
  await post(off, admin, '/billing/plans/talent', { trial_days: 0, stripe_price_id: 'price_Talent123' });
  assert.deepEqual(await lastAudit(off), [['billing', 'Changed the talent plan', 'Trial: off (was 14 days).']]);
  assert.equal((await get(off, null, '/billing/plans')).body.find((p) => p.tier === 'talent').stripe_price_id, 'price_Talent123');

  assert.equal((await get(off, ana, '/billing/settings')).body, null, 'only the Super Admin sees billing settings');
  assert.equal((await get(off, admin, '/billing/settings')).body.grace_days, 7, 'the column defaults before the row exists');
  const ok = { grace_days: 5, referral_links_for: 'everyone', referral_reward_kind: 'discount', referral_reward_cents: 500, referral_window_days: 14 };
  for (const [bad, words] of [[{ grace_days: 31 }, 'The grace period is 0 to 30 days.'], [{ referral_links_for: 'all' }, 'Referral links go to everyone or to Ambassadors.'],
    [{ referral_reward_kind: 'cash' }, 'The reward is account credit or a discount.'], [{ referral_reward_cents: 10001 }, 'The reward is $0 to $100.'],
    [{ referral_window_days: 0 }, 'A referral counts for 1 to 90 days after joining.']]) {
    assert.deepEqual((await post(off, admin, '/billing/settings', { ...ok, ...bad })).body.errors, [words]);
  }
  assert.deepEqual((await post(off, ana, '/billing/settings', ok)).body.errors, ['Only the Super Admin changes billing settings.']);
  const s = await post(off, admin, '/billing/settings', ok);
  assert.deepEqual([s.body.grace_days, s.body.referral_links_for, s.body.referral_reward_kind, s.body.referral_reward_cents, s.body.referral_window_days], [5, 'everyone', 'discount', 500, 14]);
  assert.ok(!('stripe_secret_vault_id' in s.body));
  assert.deepEqual(await lastAudit(off), [['billing', 'Changed billing settings', 'Grace 5 days; referral links for everyone; reward discount 500 cents; counts for 14 days.']]);
  await post(off, admin, '/billing/settings', { ...ok, referral_links_for: 'ambassadors', referral_reward_kind: 'credit', referral_reward_cents: 999, referral_window_days: 30, grace_days: 7 });
});

test('hand-set tiers: set, the tier sync line, the summary, and clearing back to free (set_member_tier, clear_member_tier, sync_tier)', async () => {
  const set = (who, body) => post(off, who, `/billing/members/${ana.id}/tier`, body);
  assert.deepEqual((await set(ana, { tier: 'talent' })).body.errors, ['Only the Super Admin sets tiers by hand.']);
  assert.deepEqual((await post(off, admin, `/billing/members/${gone.id}/tier`, { tier: 'talent' })).body.errors, ['Member not found.']);
  assert.deepEqual((await post(off, admin, `/billing/members/${bot.id}/tier`, { tier: 'talent' })).body.errors, ['AI accounts don\'t have tiers.']);
  assert.deepEqual((await set(admin, { tier: 'gold' })).body.errors, ['Choose a tier.']);
  assert.deepEqual((await set(admin, { tier: 'talent', ends_at: '2020-01-01T00:00:00Z' })).body.errors, ['Pick an end date in the future, or leave it empty.']);
  assert.deepEqual((await set(admin, { tier: 'talent', note: 'x'.repeat(301) })).body.errors, ['Keep the note under 300 characters.']);
  const r = await set(admin, { tier: 'filmmaker', ends_at: '2099-03-04T00:00:00.000Z', note: 'Festival comp.' });
  assert.deepEqual(r.body, { tier: 'filmmaker', endsAt: '2099-03-04T00:00:00.000Z', source: 'hand' });
  assert.deepEqual(await lastAudit(off, 2), [
    ['billing', "Set Ana Reyes's tier by hand to filmmaker", 'Until 2099-03-04. Festival comp.'],
    ['billing', 'Tier for Ana Reyes is now filmmaker', 'Was community.'],
  ]);
  assert.equal((await off.db.prepare('select tier from profiles where id = ?1').bind(ana.id).first()).tier, 'filmmaker');
  const mine = (await get(off, ana, '/billing/summary')).body;
  assert.deepEqual([mine.tier, mine.source, mine.handTier], ['filmmaker', 'hand', { tier: 'filmmaker', endsAt: '2099-03-04T00:00:00.000Z', note: null }]);
  assert.equal((await get(off, admin, `/billing/summary?member=${ana.id}`)).body.handTier.note, 'Festival comp.', 'the note is for the Super Admin');

  assert.deepEqual((await post(off, admin, `/billing/members/${ben.id}/tier/clear`)).body.errors, ['This member has no hand-set tier.']);
  assert.deepEqual((await post(off, admin, `/billing/members/${ana.id}/tier/clear`)).body, { tier: 'community' });
  assert.deepEqual(await lastAudit(off), [['billing', "Removed Ana Reyes's hand-set tier", 'Was filmmaker. Billing decides from now on.']]);
  assert.equal((await off.db.prepare('select tier from profiles where id = ?1').bind(ana.id).first()).tier, 'community');
  assert.equal((await get(off, ana, '/billing/summary')).body.source, 'free');
});

test('discount codes: made, listed, checked and switched (create_discount_code, check_code_spaces, check_discount_code, set_discount_code_active)', async () => {
  const make = (body, who = admin) => post(off, who, '/billing/codes', { percent_off: null, amount_off_cents: null, space_ids: [], ...body });
  assert.deepEqual((await make({ code: 'FEST' }, ana)).body.errors, ['Only the Super Admin makes discount codes.']);
  for (const [body, words] of [
    [{ code: 'ab' }, 'A code is 3 to 32 letters, numbers or dashes.'],
    [{ code: 'FEST' }, 'Choose a percent off or an amount off.'],
    [{ code: 'FEST', percent_off: 10, amount_off_cents: 100 }, 'Choose a percent off or an amount off.'],
    [{ code: 'FEST', percent_off: 101 }, 'Percent off is 1 to 100.'],
    [{ code: 'FEST', amount_off_cents: 100001 }, 'The amount off is $0.01 to $1,000.'],
    [{ code: 'FEST', percent_off: 10, ends_at: '2020-01-01T00:00:00Z' }, 'Pick an end date in the future, or leave it empty.'],
    [{ code: 'FEST', percent_off: 10, max_uses: 0 }, 'A code can be used 1 to 100,000 times.'],
    [{ code: 'FEST', percent_off: 10, stripe_promotion_code_id: 'coupon_1' }, 'A Stripe promotion code ID starts with promo_.'],
    [{ code: 'FEST', percent_off: 10, space_ids: [LAB] }, 'A code can never add anyone to Indie Film Lab: every Lab application is reviewed by hand.'],
    [{ code: 'FEST', percent_off: 10, space_ids: [LOUNGE] }, 'Everyone is in the Lounge already, so a code doesn\'t need to add it.'],
    [{ code: 'FEST', percent_off: 10, space_ids: [crypto.randomUUID()] }, 'Space not found.'],
  ]) assert.deepEqual((await make(body)).body.errors, [words], JSON.stringify(body));
  const c = await make({ code: ' Fest-26 ', amount_off_cents: 550, ends_at: '2099-01-02T00:00:00Z', max_uses: 2, space_ids: [CREW, CAST, CREW], stripe_promotion_code_id: 'promo_Fest2026' });
  assert.equal(c.status, 200);
  assert.deepEqual([c.body.code, c.body.amount_off_cents, c.body.percent_off, c.body.max_uses, c.body.use_count, c.body.active, c.body.ends_at],
    ['Fest-26', 550, null, 2, 0, true, '2099-01-02T00:00:00.000Z']);
  assert.deepEqual(c.body.space_ids, [CREW, CAST].sort());
  assert.deepEqual(await lastAudit(off), [['billing', 'Made discount code Fest-26', '$5.50 off; ends 2099-01-02; up to 2 uses; adds to Casting Couch, Crew Room.']]);
  assert.deepEqual((await make({ code: 'FEST-26', percent_off: 5 })).body.errors, ['That code already exists.']);
  assert.deepEqual((await get(off, ana, '/billing/codes')).body, [], 'the Super Admin sees discount codes');
  assert.deepEqual((await get(off, admin, '/billing/codes')).body.map((x) => x.code), ['Fest-26']);

  assert.deepEqual((await post(off, ana, '/billing/codes/check', { code: 'fest-26' })).body,
    { valid: true, code: 'Fest-26', percentOff: null, amountOffCents: 550, endsAt: '2099-01-02T00:00:00.000Z', addsToSpaces: 2, skipsTrial: true });
  assert.deepEqual((await post(off, ana, '/billing/codes/check', { code: 'nope' })).body, { valid: false, problem: 'That code isn\'t valid.' });
  const plan = await post(off, ana, '/billing/checkout-plan', { tier: 'talent', code: 'FEST-26' });
  assert.deepEqual([plan.body.codeId, plan.body.promotionCodeId, plan.body.trialDays, plan.body.code.valid], [c.body.id, 'promo_Fest2026', 0, true]);
  assert.deepEqual((await post(off, ana, '/billing/checkout-plan', { tier: 'talent', code: 'nope' })).body.errors, ['That code isn\'t valid.']);
  assert.deepEqual((await post(off, ana, '/billing/checkout-plan', { tier: 'community' })).body.errors, ['Community is free: there\'s nothing to pay.']);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await post(off, bot, '/billing/checkout-plan', { tier: 'talent' })).status, 401);

  assert.deepEqual((await post(off, ana, `/billing/codes/${c.body.id}/active`, { active: false })).body.errors, ['Only the Super Admin manages discount codes.']);
  assert.deepEqual((await post(off, admin, `/billing/codes/${crypto.randomUUID()}/active`, { active: false })).body.errors, ['Code not found.']);
  assert.equal((await post(off, admin, `/billing/codes/${c.body.id}/active`, { active: false })).body.active, false);
  assert.deepEqual(await lastAudit(off), [['billing', 'Turned off discount code Fest-26', '0 used it.']]);
  assert.deepEqual((await post(off, ana, '/billing/codes/check', { code: 'Fest-26' })).body.problem, 'That code isn\'t valid.');
  await post(off, admin, `/billing/codes/${c.body.id}/active`, { active: true });
  await off.db.prepare('update discount_codes set use_count = 2 where id = ?1').bind(c.body.id).run();
  assert.deepEqual((await post(off, ana, '/billing/codes/check', { code: 'Fest-26' })).body.problem, 'That code has been used up.');
  await off.db.prepare("update discount_codes set use_count = 0, ends_at = '2020-01-01T00:00:00.000Z' where id = ?1").bind(c.body.id).run();
  assert.deepEqual((await post(off, ana, '/billing/codes/check', { code: 'Fest-26' })).body.problem, 'That code has ended.');
});

test('Ambassadors and referral links: hosting a Space, the link shown once, clicks, claims and the dashboard (set_ambassador, create_referral_link, referral_click, claim_referral, ambassador_dashboard)', async () => {
  assert.deepEqual((await post(off, ana, '/billing/referral-link')).body.errors, ['Referral links are for Ambassadors right now.']);
  assert.deepEqual((await post(off, ana, '/billing/ambassadors', { member: ben.id, on_program: true })).body.errors, ['Only the Super Admin invites Ambassadors.']);
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: gone.id, on_program: true })).body.errors, ['Member not found.']);
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: bot.id, on_program: true })).body.errors, ['AI accounts can\'t be Ambassadors.']);
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: ana.id, on_program: true, space: LOUNGE })).body.errors,
    ['An Ambassador hosts a group Space, never the Lounge or Indie Film Lab.']);
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: ana.id, on_program: true, space: crypto.randomUUID() })).body.errors, ['Space not found.']);
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: ana.id, on_program: true, space: CREW })).body, { ambassador: true, spaceId: CREW });
  assert.deepEqual(await lastAudit(off), [['billing', 'Made Ana Reyes an Ambassador', 'Hosts Crew Room.']]);
  assert.ok(await off.db.prepare('select 1 from space_moderators where space_id = ?1 and profile_id = ?2').bind(CREW, ana.id).first(), 'the host moderates that Space');
  assert.ok(await off.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(CREW, ana.id).first());
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: ana.id, on_program: true })).body, { ambassador: true, spaceId: CREW }, 'keeps the Space');
  const list = (await get(off, null, '/billing/ambassadors')).body;
  assert.deepEqual(list.map((a) => [a.profile_id, a.space_id, a.profiles]), [[ana.id, CREW, { display_name: 'Ana Reyes', handle: ana.handle }]]);
  assert.equal((await get(off, null, `/billing/ambassadors/${ana.id}`)).body, true);
  assert.equal((await get(off, null, `/billing/ambassadors/${ben.id}`)).body, false);
  assert.equal((await get(off, ana, '/billing/summary')).body.canHaveReferralLink, true);

  assert.equal((await get(off, ana, '/billing/referral-link')).body, null);
  const made = (await post(off, ana, '/billing/referral-link')).body;
  assert.match(made.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual([made.tokenHint, made.clicks, made.signups], [made.token.slice(-4), 0, 0]);
  const stored = await off.db.prepare('select lower(hex(token_hash)) as h, token_hint from referral_links where id = ?1').bind(made.id).first();
  assert.equal(stored.h, await sha256Hex(made.token), 'only the SHA-256 of the token is kept (private.invite_hash)');
  assert.deepEqual((await get(off, ana, '/billing/referral-link')).body, { id: made.id, tokenHint: made.tokenHint, shortCode: null, createdAt: made.createdAt, clicks: 0, signups: 0 });

  assert.deepEqual((await post(off, null, '/billing/referral-click', { token: 'nope' })).body, { valid: false });
  assert.deepEqual((await post(off, null, '/billing/referral-click', { token: made.token })).body, { valid: true, referrer: 'Ana Reyes' });
  assert.deepEqual((await post(off, ana, '/billing/referral-claim', { token: made.token })).body.errors, ['You can\'t refer yourself.']);
  assert.deepEqual((await post(off, ben, '/billing/referral-claim', { token: 'nope' })).body.errors, ['That referral link isn\'t working any more.']);
// An AI account's session counts as signed out (AI and demo accounts never sign in).
  assert.equal((await post(off, bot, '/billing/referral-claim', { token: made.token })).status, 401);
  await off.db.prepare("update profiles set created_at = '2020-01-01T00:00:00.000Z' where id = ?1").bind(admin.id).run();
  assert.deepEqual((await post(off, admin, '/billing/referral-claim', { token: made.token })).body.errors, ['Referral links count for new members only.']);
  assert.deepEqual((await post(off, ben, '/billing/referral-claim', { token: made.token })).body, { referrer: 'Ana Reyes' });
  assert.deepEqual((await post(off, ben, '/billing/referral-claim', { token: made.token })).body.errors, ['You\'ve already said who referred you.']);
  const link = (await get(off, ana, '/billing/referral-link')).body;
  assert.deepEqual([link.clicks, link.signups], [1, 1]);

  const dash = (await get(off, ana, '/billing/ambassador-dashboard')).body;
  assert.deepEqual([dash.ambassador, dash.spaceId, dash.link.clicks, dash.rewards], [true, CREW, 1, []]);
  assert.deepEqual(dash.referrals.map((r) => [r.name, r.paid, r.lastPostAt, r.quiet]), [['Ben Ito', false, null, false]]);
  assert.deepEqual((await get(off, ben, '/billing/ambassador-dashboard')).body.errors, ['This is for Ambassadors.']);
  assert.deepEqual((await get(off, ben, `/billing/ambassador-dashboard?member=${ana.id}`)).body.errors, ['Member not found.']);
  assert.equal((await get(off, admin, `/billing/ambassador-dashboard?member=${ana.id}`)).body.ambassador, true);

  assert.deepEqual((await post(off, ben, '/billing/referral-link/revoke')).body.errors, ['You have no referral link to turn off.']);
  assert.equal((await post(off, ana, '/billing/referral-link/revoke')).status, 200);
  assert.equal((await get(off, ana, '/billing/referral-link')).body, null);
  await post(off, ana, '/billing/referral-link');
  assert.deepEqual((await post(off, admin, '/billing/ambassadors', { member: ana.id, on_program: false })).body, { ambassador: false });
  assert.deepEqual(await lastAudit(off), [['billing', 'Removed Ana Reyes from the Ambassador program', {}]], 'no detail (the audit reader shows {} as none)');
  assert.equal((await get(off, ana, '/billing/referral-link')).body, null, 'links for Ambassadors only: hers is turned off');
});

test('a Space’s tier: only the Super Admin sets it, with guard_space_tier’s audit line', async () => {
  assert.equal((await get(off, null, `/billing/spaces/${CREW}/min-tier`)).body, null);
  assert.deepEqual((await post(off, ana, `/billing/spaces/${CREW}/min-tier`, { tier: 'talent' })).body.errors, ['Only the Super Admin sets the tier a Space needs.']);
  assert.equal((await post(off, admin, `/billing/spaces/${CREW}/min-tier`, { tier: 'talent' })).body, 'talent');
  assert.deepEqual(await lastAudit(off), [['space', 'Set who can join Crew Room', 'talent and up (was every member).']]);
  assert.equal((await get(off, null, `/billing/spaces/${CREW}/min-tier`)).body, 'talent');
  assert.equal((await post(off, admin, `/billing/spaces/${CREW}/min-tier`, { tier: 'community' })).body, null);
  assert.deepEqual(await lastAudit(off), [['space', 'Set who can join Crew Room', 'Every member (was talent and up).']]);
});

// With Stripe connected ------------------------------------------------------------------------------------------------

async function send(event, { secret = WHSEC, at = Math.floor(Date.now() / 1000), header } = {}) {
  const payload = JSON.stringify(event);
  const sig = header ?? `t=${at},v1=${await stripeSignature(payload, secret, at)}`;
  const res = await on.mf.dispatchFetch('https://data.local/stripe-webhook', { method: 'POST', headers: { 'Stripe-Signature': sig, 'Content-Type': 'application/json' }, body: payload });
  return { status: res.status, body: await res.json() };
}
let evt = 0;
const event = (type, object, extra = {}) => ({ id: `evt_test${String(++evt).padStart(6, '0')}`, type, livemode: false, data: { object }, ...extra });

test('signatures, exactly as _shared/stripe.ts checks them', async () => {
  const at = 1_800_000_000;
  const sig = await stripeSignature('{"a":1}', WHSEC, at);
  assert.match(sig, /^[0-9a-f]{64}$/);
  assert.deepEqual(await verifyStripeSignature('{"a":1}', `t=${at},v1=${sig}`, WHSEC, { nowSeconds: at }), { ok: true });
  assert.deepEqual(await verifyStripeSignature('{"a":1}', `t=${at},v1=bad,v1=${sig}`, WHSEC, { nowSeconds: at + 299 }), { ok: true });
  assert.deepEqual(await verifyStripeSignature('{"a":2}', `t=${at},v1=${sig}`, WHSEC, { nowSeconds: at }), { ok: false, reason: 'The signature doesn’t match.' });
  assert.deepEqual(await verifyStripeSignature('{"a":1}', `t=${at},v1=${sig}`, WHSEC, { nowSeconds: at + 301 }), { ok: false, reason: 'The event is too old (or the clock is off).' });
  assert.deepEqual(await verifyStripeSignature('{"a":1}', 'v1=abc', WHSEC), { ok: false, reason: 'The Stripe-Signature header can’t be read.' });
  assert.deepEqual(await verifyStripeSignature('{"a":1}', null, WHSEC), { ok: false, reason: 'No Stripe-Signature header.' });

  const e = event('invoice.paid', { customer: 'cus_nobody' });
  assert.deepEqual(await send(e, { header: 'nope' }), { status: 400, body: { error: 'The Stripe-Signature header can’t be read.' } });
  assert.deepEqual(await send(e, { secret: 'whsec_wrongSecret000000' }), { status: 400, body: { error: 'The signature doesn’t match.' } });
  assert.deepEqual(await send(e, { at: Math.floor(Date.now() / 1000) - 600 }), { status: 400, body: { error: 'The event is too old (or the clock is off).' } });
  const noSig = await on.mf.dispatchFetch('https://data.local/stripe-webhook', { method: 'POST', body: '{}' });
  assert.deepEqual([noSig.status, await noSig.json()], [400, { error: 'No Stripe-Signature header.' }]);
  assert.deepEqual(await send({ id: 'nope', type: 'x', data: { object: {} } }), { status: 500, body: { error: 'The event couldn’t be applied.' } }, 'not a Stripe event: Stripe will retry');
  assert.equal((await on.db.prepare('select count(*) as n from stripe_events').first()).n, 0);
});

test('connected: Check connection asks Stripe and records it; checkout and the billing portal open Stripe’s pages (stripe-status, create-checkout, billing-portal)', async () => {
  stripeAnswer['GET /v1/account'] = { status: 200, body: { id: 'acct_1', settings: { dashboard: { display_name: 'Indie Film Collective' } } } };
  stripeCalls = [];
  const st = await post(on, sAdmin, '/billing/stripe/check');
  assert.equal(st.status, 200);
  assert.deepEqual([st.body.mode, st.body.publishableKey, st.body.secretKeySaved, st.body.secretKeyHint, st.body.webhookSecretSaved, st.body.checkOk, st.body.checkMessage],
    ['test', PK, true, null, true, true, 'Connected to Indie Film Collective (test mode).'], 'nothing of a secret is read out');
  assert.deepEqual(stripeCalls.map((c) => [c.method, c.path, c.auth, c.version]), [['GET', '/v1/account', `Bearer ${SK}`, '2024-06-20']]);
  stripeAnswer['GET /v1/account'] = { status: 401, body: { error: { message: 'Invalid API Key' } } };
  assert.equal((await post(on, sAdmin, '/billing/stripe/check')).body.checkMessage, 'Stripe didn’t accept the secret key. Paste it again from Stripe, Developers, API keys.');

  assert.equal((await get(on, sAna, '/billing/summary')).body.billingConnected, true);
  const noPrice = await post(on, sAna, '/billing/checkout', { tier: 'talent' });
  assert.deepEqual([noPrice.status, noPrice.body.errors], [409, ['This tier isn’t set up in Stripe yet. The Super Admin adds its price in Admin, Billing.']]);
  await post(on, sAdmin, '/billing/plans/talent', { trial_days: 14, stripe_price_id: 'price_Talent123' });
  await post(on, sAdmin, '/billing/plans/studio', { trial_days: 0, stripe_price_id: 'price_Studio123' });
  assert.equal((await post(on, sAna, '/billing/checkout-plan', { tier: 'talent' })).body.ready, true);
  stripeAnswer['POST /v1/checkout/sessions'] = { status: 200, body: { id: 'cs_1', url: 'https://checkout.stripe.test/c/cs_1' } };
  stripeCalls = [];
  const co = await post(on, sAna, '/billing/checkout', { tier: 'talent' });
  assert.deepEqual([co.status, co.body], [200, { url: 'https://checkout.stripe.test/c/cs_1' }]);
  assert.deepEqual(stripeCalls[0].body, {
    mode: 'subscription', 'line_items[0][price]': 'price_Talent123', 'line_items[0][quantity]': '1', client_reference_id: sAna.id,
    customer_email: (await on.db.prepare('select email from profiles where id = ?1').bind(sAna.id).first()).email,
    'metadata[profile_id]': sAna.id, 'metadata[tier]': 'talent', 'subscription_data[metadata][profile_id]': sAna.id, 'subscription_data[trial_period_days]': '14',
    payment_method_collection: 'always', success_url: 'https://app.example.test/settings?checkout=done#membership', cancel_url: 'https://app.example.test/settings?checkout=cancelled#membership',
  });
  stripeAnswer['POST /v1/checkout/sessions'] = { status: 400, body: { error: { message: 'No such price' } } };
  assert.deepEqual((await post(on, sAna, '/billing/checkout', { tier: 'talent' })).body.errors, ['Stripe couldn’t open checkout: No such price']);
  assert.deepEqual((await post(on, null, '/billing/checkout', { tier: 'talent' })).body.errors, ['Sign in first.']);

  const noCustomer = await post(on, sAna, '/billing/portal');
  assert.deepEqual([noCustomer.status, noCustomer.body.errors], [404, ['You don’t have a paid membership yet. Choose a tier first.']]);
});

test('the webhook applies each event once: checkout with a code, a trial, a failed payment and its grace, a paid invoice with a referral reward, a cancellation (apply_stripe_event)', async () => {
  // A referral from sBen to sAna, and a code adding a Space.
  await on.db.prepare("insert into ambassadors (profile_id) values (?1)").bind(sBen.id).run();
  const link = (await post(on, sBen, '/billing/referral-link')).body;
  assert.deepEqual((await post(on, sAna, '/billing/referral-claim', { token: link.token })).body, { referrer: 'Sben Referrer' });
  const code = (await post(on, sAdmin, '/billing/codes', { code: 'CREW10', percent_off: 10, space_ids: [CREW], stripe_promotion_code_id: 'promo_Crew10abc' })).body;

  const done = await send(event('checkout.session.completed', { id: 'cs_2', customer: 'cus_Ana1', client_reference_id: sAna.id, payment_status: 'paid', metadata: { profile_id: sAna.id, code_id: code.id } }));
  assert.deepEqual(done, { status: 200, body: { received: true, outcome: 'checkout recorded; code used' } });
  assert.equal((await on.db.prepare('select stripe_customer_id from billing_customers where profile_id = ?1').bind(sAna.id).first()).stripe_customer_id, 'cus_Ana1');
  assert.ok(await on.db.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(CREW, sAna.id).first(), 'the code’s Space');
  const use = await on.db.prepare('select spaces_added, stripe_session_id from discount_code_uses where code_id = ?1').bind(code.id).first();
  assert.deepEqual([JSON.parse(use.spaces_added), use.stripe_session_id], [[CREW], 'cs_2']);
  assert.equal((await on.db.prepare('select use_count from discount_codes where id = ?1').bind(code.id).first()).use_count, 1);
  assert.deepEqual(await lastAudit(on), [['billing', 'Sana Payer used discount code CREW10', 'Added to Crew Room.']]);
  const again = await send({ ...event('checkout.session.completed', {}), id: (await on.db.prepare('select id from stripe_events').first()).id });
  assert.deepEqual(again.body, { received: true, outcome: 'already applied' });

  const end = Math.floor(Date.now() / 1000) + 30 * 86400;
  const sub = (status, extra = {}) => ({ id: 'sub_Ana1', customer: 'cus_Ana1', status, items: { data: [{ price: { id: 'price_Talent123' } }] }, current_period_end: end, trial_end: end, cancel_at_period_end: false, ...extra });
  assert.deepEqual((await send(event('customer.subscription.created', sub('trialing')))).body.outcome, 'subscription trialing (talent)');
  let summary = (await get(on, sAna, '/billing/summary')).body;
  assert.deepEqual([summary.tier, summary.source, summary.subscription.status, summary.subscription.cancelAtPeriodEnd, summary.trialAvailable], ['talent', 'stripe', 'trialing', false, false]);
  assert.equal(summary.subscription.currentPeriodEnd, new Date(end * 1000).toISOString());
  assert.ok((await on.db.prepare('select trial_used_at from billing_customers where profile_id = ?1').bind(sAna.id).first()).trial_used_at, 'one trial per person');
  assert.deepEqual(await lastAudit(on), [['billing', 'Tier for Sana Payer is now talent', 'Was community.']]);
  assert.equal((await post(on, sAna, '/billing/checkout-plan', { tier: 'studio' })).body.errors[0], 'You already have a membership. Change it from Manage billing.');

  stripeAnswer['POST /v1/billing_portal/sessions'] = { status: 200, body: { url: 'https://billing.stripe.test/p/1' } };
  stripeCalls = [];
  assert.deepEqual((await post(on, sAna, '/billing/portal')).body, { url: 'https://billing.stripe.test/p/1' });
  assert.deepEqual(stripeCalls[0].body, { customer: 'cus_Ana1', return_url: 'https://app.example.test/settings#membership' });

  assert.deepEqual((await send(event('customer.subscription.trial_will_end', { id: 'sub_Ana1', customer: 'cus_Ana1', trial_end: end }))).body.outcome, 'trial reminder queued');
  const trialMail = await on.db.prepare("select data from email_outbox where template = 'trial_ending' and profile_id = ?1").bind(sAna.id).first();
  assert.deepEqual(JSON.parse(trialMail.data), { firstName: 'Sana', trialEnd: new Date(end * 1000).toISOString(), tier: 'talent' });

  const failed = (await send(event('invoice.payment_failed', { customer: 'cus_Ana1', subscription: 'sub_Ana1' }))).body.outcome;
  const grace = (await on.db.prepare('select status, grace_until from subscriptions where profile_id = ?1').bind(sAna.id).first());
  assert.equal(grace.status, 'past_due');
  assert.equal(failed, `payment failed; access kept until ${grace.grace_until.slice(0, 10)}`);
  assert.ok(Math.abs(Date.parse(grace.grace_until) - (Date.now() + 7 * 86400e3)) < 60e3, 'the grace period from billing settings (7 days)');
  assert.equal((await get(on, sAna, '/billing/summary')).body.tier, 'talent', 'access kept during the grace period');
  await send(event('invoice.payment_failed', { customer: 'cus_Ana1' }));
  assert.equal((await on.db.prepare('select grace_until from subscriptions where profile_id = ?1').bind(sAna.id).first()).grace_until, grace.grace_until, 'the grace period isn’t extended');
  assert.equal((await on.db.prepare("select count(*) as n from email_outbox where template = 'payment_failed'").first()).n, 2);

  assert.deepEqual((await send(event('invoice.paid', { customer: 'cus_Ana1', amount_paid: 1999 }))).body.outcome, 'invoice paid; referral reward pending');
  const after = await on.db.prepare('select status, grace_until from subscriptions where profile_id = ?1').bind(sAna.id).first();
  assert.deepEqual([after.status, after.grace_until], ['active', null]);
  const reward = await on.db.prepare('select referrer_id, kind, amount_cents, status from referral_rewards where referral_id = ?1').bind(sAna.id).first();
  assert.deepEqual(reward, { referrer_id: sBen.id, kind: 'credit', amount_cents: 999, status: 'pending' });
  assert.deepEqual(await lastAudit(on), [['billing', 'Referral reward for Sben Referrer', 'Sana Payer made a first payment. credit of 999 cents, pending.']]);
  assert.deepEqual((await send(event('invoice.paid', { customer: 'cus_Ana1', amount_paid: 1999 }))).body.outcome, 'invoice paid', 'the reward is for the first payment only');
  const dash = (await get(on, sBen, '/billing/ambassador-dashboard')).body;
  assert.deepEqual(dash.rewards.map((r) => [r.kind, r.amountCents, r.status, r.for]), [['credit', 999, 'pending', 'Sana Payer']]);
  assert.equal(dash.referrals[0].paid, true);

  const endedAt = Math.floor(Date.now() / 1000) - 60;
  assert.deepEqual((await send(event('customer.subscription.deleted', sub('canceled', { ended_at: endedAt })))).body.outcome, 'subscription canceled (talent)');
  summary = (await get(on, sAna, '/billing/summary')).body;
  assert.deepEqual([summary.tier, summary.source, summary.subscription.status], ['community', 'free', 'canceled'], 'cancelled straight away: access ends when Stripe ended it');
  assert.equal((await on.db.prepare('select tier from profiles where id = ?1').bind(sAna.id).first()).tier, 'community');
  assert.deepEqual(await lastAudit(on), [['billing', 'Tier for Sana Payer is now community', 'Was talent.']]);
});

test('the webhook ignores what isn’t ours, says so, and records it once (apply_stripe_event)', async () => {
  const outcome = async (e) => (await send(e)).body.outcome;
  assert.equal(await outcome(event('invoice.paid', { customer: 'cus_unknown' })), 'ignored: no member for this event');
  assert.equal(await outcome(event('invoice.paid', { customer: 'cus_x', metadata: { profile_id: crypto.randomUUID() } })), 'ignored: no member for this event');
  assert.equal(await outcome(event('customer.subscription.updated', { id: 'sub_Cy', customer: 'cus_Cy', status: 'active', metadata: { profile_id: sCy.id }, items: { data: [{ price: { id: 'price_Other1' } }] } })),
    'ignored: price price_Other1 isn\'t one of our plans');
  assert.equal(await outcome(event('charge.refunded', { metadata: { profile_id: sCy.id } })), 'ignored: charge.refunded');
  assert.equal(await outcome(event('invoice.paid', { metadata: { profile_id: sCy.id } }, { livemode: true })), 'ignored: live event while connected in test mode');
  const recorded = await on.db.prepare("select type, livemode, outcome from stripe_events where outcome like 'ignored: live%'").first();
  assert.deepEqual(recorded, { type: 'invoice.paid', livemode: 1, outcome: 'ignored: live event while connected in test mode' });
  assert.ok((await get(on, sAdmin, '/billing/stripe')).body.lastEventAt);
  // A member in metadata given without hyphens, as Postgres reads uuids.
  assert.equal(await outcome(event('customer.subscription.created', { id: 'sub_Cy', customer: 'cus_Cy', status: 'active', metadata: { profile_id: sCy.id.replace(/-/g, '').toUpperCase() },
    items: { data: [{ price: { id: 'price_Studio123' } }] }, current_period_end: Math.floor(Date.now() / 1000) + 86400 })), 'subscription active (studio)');
  assert.equal((await get(on, sCy, '/billing/summary')).body.tier, 'studio');
});
