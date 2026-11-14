/**
 * Milestone 6, memberships and payments. A tier comes only from Stripe or the Super Admin's hand; trials,
 * grace periods and cancellations end on time; tier rules hold in the database; discount codes, referrals and
 * Ambassadors grant nothing they shouldn't; the Stripe keys saved from the dashboard stay secret; and nothing
 * here ever opens Indie Film Lab.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, type Db, LAB_DOOR_SHUT, makeSpace, type Person, person, spaceId, withDb } from './db';

afterAll(closePool);

let evtSeq = 0;
const evtId = () => `evt_test${Date.now().toString(36)}${(++evtSeq).toString().padStart(4, '0')}`;
const day = 86400;
const now = () => Math.floor(Date.now() / 1000);

async function tierOf(db: Db, who: Person): Promise<string> {
  await db.asOwner();
  return (await db.one<{ t: string }>('select private.effective_tier($1)::text t', [who.id])).t;
}

async function profileTier(db: Db, who: Person): Promise<string> {
  await db.asOwner();
  return (await db.one<{ t: string }>('select tier::text t from public.profiles where id = $1', [who.id])).t;
}

async function setPrices(db: Db) {
  await db.asOwner();
  await db.query("update public.tier_plans set stripe_price_id = 'price_' || tier || '01', trial_days = case tier when 'talent' then 14 else 0 end");
}

async function stripe(db: Db, type: string, object: Record<string, unknown>, livemode = false): Promise<string> {
  await db.asService();
  return (await db.one<{ r: string }>('select public.apply_stripe_event($1) r', [{ id: evtId(), type, livemode, data: { object } }])).r;
}

function subscription(who: Person, tier: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id: `sub_${who.id.replace(/-/g, '').slice(0, 12)}`, customer: `cus_${who.id.replace(/-/g, '').slice(0, 12)}`, status,
    metadata: { profile_id: who.id }, items: { data: [{ price: { id: `price_${tier}01` } }] },
    current_period_end: now() + 30 * day, cancel_at_period_end: false, trial_end: status === 'trialing' ? now() + 14 * day : null, ...extra,
  };
}

async function inLab(db: Db, who: Person): Promise<boolean> {
  await db.asOwner();
  return (await db.rows("select 1 from public.space_members m join public.spaces s on s.id = m.space_id where s.kind = 'lab' and m.profile_id = $1", [who.id])).length === 1;
}

describe('where a tier comes from', () => {
  it('a hand-set tier wins over Stripe until it ends; then Stripe decides, then free', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await setPrices(db);
    expect(await stripe(db, 'customer.subscription.created', subscription(maya, 'storyteller', 'active'))).toMatch(/subscription active \(storyteller\)/);
    expect(await tierOf(db, maya)).toBe('storyteller');
    expect(await profileTier(db, maya)).toBe('storyteller');

    await db.as(joseph.id);
    const until = new Date(Date.now() + 10 * day * 1000).toISOString();
    await db.query("select public.set_member_tier($1, 'studio', $2, 'Workshop instructor')", [maya.id, until]);
    expect(await tierOf(db, maya)).toBe('studio');
    // Stripe can't overwrite it while it lasts.
    await stripe(db, 'customer.subscription.updated', subscription(maya, 'talent', 'active'));
    expect(await tierOf(db, maya)).toBe('studio');

    // Once it ends, Stripe's tier is back; with no subscription, free.
    await db.asOwner();
    await db.query("update public.tier_grants set ends_at = now() - interval '1 minute' where profile_id = $1", [maya.id]);
    expect(await tierOf(db, maya)).toBe('talent');
    await db.asService();
    expect((await db.one<{ n: number }>('select public.refresh_tiers() n')).n).toBe(1);
    expect(await profileTier(db, maya)).toBe('talent');
    await stripe(db, 'customer.subscription.deleted', subscription(maya, 'talent', 'canceled', { ended_at: now() - 60 }));
    expect(await tierOf(db, maya)).toBe('community');
  }));

  it('only the Super Admin sets tiers by hand; a direct change on a profile counts as hand-set; members can’t write billing', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(sam.id);
    expect(await db.fails("select public.set_member_tier($1, 'studio')", [maya.id])).toMatch(/Only the Super Admin/);
    await db.as(maya.id);
    expect(await db.fails("select public.set_member_tier($1, 'studio')", [maya.id])).toMatch(/Only the Super Admin/);
    expect(await db.fails("update public.profiles set tier = 'studio' where id = $1", [maya.id])).toMatch(/Only the super-admin/);
    for (const sql of [
      "insert into public.tier_grants (profile_id, tier) values ($1, 'studio')",
      "insert into public.subscriptions (profile_id, stripe_subscription_id, tier, status) values ($1, 'sub_forged0001', 'studio', 'active')",
      "insert into public.billing_customers (profile_id, stripe_customer_id) values ($1, 'cus_forged0001')",
    ]) expect(await db.fails(sql, [maya.id])).toMatch(/permission denied/);
    expect(await db.fails("select private.record_hand_tier($1, 'studio')", [maya.id])).toMatch(/Only the Super Admin/);

    await db.as(joseph.id);
    await db.query("update public.profiles set tier = 'filmmaker' where id = $1", [maya.id]);
    await db.asOwner();
    expect((await db.one<{ tier: string; ends_at: string | null }>('select tier::text, ends_at from public.tier_grants where profile_id = $1', [maya.id]))).toEqual({ tier: 'filmmaker', ends_at: null });
    expect(await tierOf(db, maya)).toBe('filmmaker');
    await db.as(joseph.id);
    await db.query('select public.clear_member_tier($1)', [maya.id]);
    expect(await tierOf(db, maya)).toBe('community');
    await db.asOwner();
    expect((await db.rows("select summary from public.audit_log where area = 'billing' order by id")).map((r) => r.summary))
      .toEqual(expect.arrayContaining([expect.stringMatching(/Removed Maya Okafor's hand-set tier/)]));
  }));

  it('trials, grace periods and cancelling at the period’s end each end on time', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    await setPrices(db);
    await stripe(db, 'customer.subscription.created', subscription(maya, 'talent', 'trialing'));
    expect(await tierOf(db, maya)).toBe('talent');
    await db.asOwner();
    expect((await db.one<{ used: boolean }>('select trial_used_at is not null used from public.billing_customers where profile_id = $1', [maya.id])).used).toBe(true);

    // A failed payment keeps access through the grace period (7 days), then it drops.
    expect(await stripe(db, 'invoice.payment_failed', { customer: subscription(maya, 'talent', 'x').customer, amount_paid: 0 })).toMatch(/access kept until/);
    expect(await tierOf(db, maya)).toBe('talent');
    await db.asOwner();
    const grace = await db.one<{ days: number }>("select round(extract(epoch from grace_until - now()) / 86400) days from public.subscriptions where profile_id = $1", [maya.id]);
    expect(Number(grace.days)).toBe(7);
    await db.query("update public.subscriptions set grace_until = now() - interval '1 minute' where profile_id = $1", [maya.id]);
    expect(await tierOf(db, maya)).toBe('community');
    // Paying clears it.
    await stripe(db, 'invoice.paid', { customer: subscription(maya, 'talent', 'x').customer, amount_paid: 1999 });
    expect(await tierOf(db, maya)).toBe('talent');
    await db.asOwner();
    expect((await db.rows("select template from public.email_outbox where profile_id = $1", [maya.id])).map((r) => r.template)).toEqual(['payment_failed']);

    // Cancelled at the period's end: the tier stays until then.
    await stripe(db, 'customer.subscription.created', subscription(theo, 'filmmaker', 'active'));
    await stripe(db, 'customer.subscription.deleted', subscription(theo, 'filmmaker', 'canceled', { current_period_end: now() + 5 * day }));
    expect(await tierOf(db, theo)).toBe('filmmaker');
    await db.asOwner();
    await db.query("update public.subscriptions set current_period_end = now() - interval '1 minute' where profile_id = $1", [theo.id]);
    expect(await tierOf(db, theo)).toBe('community');

    // Stripe's "trial ending" event queues the reminder.
    expect(await stripe(db, 'customer.subscription.trial_will_end', subscription(maya, 'talent', 'trialing'))).toBe('trial reminder queued');
  }));

  it('each event is applied once; prices that aren’t ours, the wrong mode and unknown members are ignored', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    await setPrices(db);
    const event = { id: 'evt_onceonly0001', type: 'customer.subscription.created', livemode: false, data: { object: subscription(maya, 'studio', 'active') } };
    await db.asService();
    expect((await db.one<{ r: string }>('select public.apply_stripe_event($1) r', [event])).r).toMatch(/subscription active/);
    expect((await db.one<{ r: string }>('select public.apply_stripe_event($1) r', [event])).r).toBe('already applied');
    expect(await stripe(db, 'customer.subscription.updated', { ...subscription(maya, 'studio', 'active'), items: { data: [{ price: { id: 'price_somethingelse' } }] } })).toMatch(/isn't one of our plans/);
    expect(await stripe(db, 'customer.subscription.updated', { ...subscription(maya, 'storyteller', 'active'), metadata: { profile_id: 'not-a-uuid' }, customer: 'cus_nobodyhere1' })).toMatch(/no member/);
    await db.asOwner();
    await db.query("update public.billing_settings set stripe_mode = 'test'");
    expect(await stripe(db, 'customer.subscription.updated', subscription(maya, 'storyteller', 'active'), true)).toMatch(/ignored: live event while connected in test mode/);
    expect(await tierOf(db, maya)).toBe('studio');
  }));
});

describe('checkout and trials', () => {
  it('one trial per person, a code skips it, and members already paying are sent to Manage billing', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await setPrices(db);
    await db.as(maya.id);
    const plan = await db.one<{ p: { trialDays: number; priceCents: number; ready: boolean } }>("select public.checkout_plan('talent') p");
    expect(plan.p).toMatchObject({ trialDays: 14, priceCents: 1999, ready: false });
    expect(await db.fails("select public.checkout_plan('community')")).toMatch(/free/);

    await db.as(joseph.id);
    await db.query("select public.create_discount_code('WELCOME25', 25)");
    await db.as(maya.id);
    expect((await db.one<{ p: { trialDays: number } }>("select public.checkout_plan('talent', 'welcome25') p")).p.trialDays).toBe(0);
    expect(await db.fails("select public.checkout_plan('talent', 'NOPE-CODE')")).toMatch(/isn't valid/);

    await stripe(db, 'customer.subscription.created', subscription(maya, 'talent', 'trialing'));
    await db.as(maya.id);
    expect(await db.fails("select public.checkout_plan('studio')")).toMatch(/Manage billing/);
    await stripe(db, 'customer.subscription.deleted', subscription(maya, 'talent', 'canceled', { ended_at: now() - 60 }));
    await db.as(maya.id);
    expect((await db.one<{ p: { trialDays: number } }>("select public.checkout_plan('talent') p")).p.trialDays).toBe(0);
  }));

  it('only the Super Admin changes trials and settings, within the allowed choices', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    await db.as(maya.id);
    expect(await db.fails("select public.save_tier_plan('talent', 7)")).toMatch(/Only the Super Admin/);
    expect(await db.fails("select public.save_billing_settings(7, 'everyone', 'credit', 500, 30)")).toMatch(/Only the Super Admin/);
    expect(await db.rows('select * from public.billing_settings')).toEqual([]);
    await db.as(joseph.id);
    expect(await db.fails("select public.save_tier_plan('talent', 10)")).toMatch(/off, 7, 14 or 30/);
    expect(await db.fails("select public.save_tier_plan('talent', 7, 'prod_123456')")).toMatch(/starts with price_/);
    await db.query("select public.save_tier_plan('talent', 30, 'price_talentLive1')");
    expect(await db.fails("select public.save_billing_settings(45, 'everyone', 'credit', 500, 30)")).toMatch(/0 to 30 days/);
    await db.query("select public.save_billing_settings(10, 'everyone', 'discount', 500, 14)");
    await db.as(null);
    expect((await db.one<{ trial_days: number }>("select trial_days from public.tier_plans where tier = 'talent'")).trial_days).toBe(30);
  }));
});

describe('discount codes', () => {
  it('only the Super Admin makes them, and a code can never add anyone to the Lab or need to add the Lounge', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const lab = await spaceId(db, 'lab');
    const lounge = await spaceId(db, 'lounge');
    await db.as(sam.id);
    expect(await db.fails("select public.create_discount_code('SAMSCODE', 50)")).toMatch(/Only the Super Admin/);
    expect(await db.rows('select * from public.discount_codes')).toEqual([]);
    await db.as(joseph.id);
    expect(await db.fails("select public.create_discount_code('LABPASS', 100, null, null, null, $1)", [[lab]])).toMatch(/never add anyone to Indie Film Lab/);
    expect(await db.fails("select public.create_discount_code('LOUNGE', 10, null, null, null, $1)", [[lounge]])).toMatch(/Lounge already/);
    expect(await db.fails("select public.create_discount_code('BOTH', 10, 500)")).toMatch(/percent off or an amount off/);
    expect(await db.fails("select public.create_discount_code('x', 10)")).toMatch(/3 to 32/);
    await db.query("select public.create_discount_code('SPRING', 20)");
    expect(await db.fails("select public.create_discount_code('spring', 20)")).toMatch(/already exists/);
  }));

  it('adds the member to its Spaces (private ones too) once Stripe confirms payment, once, and logs who used it', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    const writers = await makeSpace(db, 'writers-room', 'private');
    await db.as(joseph.id);
    const code = (await db.one<{ id: string }>("select (public.create_discount_code('WRITERS', null, 500, null, 1, $1)).id", [[writers]])).id;
    await db.as(maya.id);
    expect((await db.one<{ c: { valid: boolean; addsToSpaces: number } }>("select public.check_discount_code('writers') c")).c).toMatchObject({ valid: true, addsToSpaces: 1 });

    const session = (who: Person, paid: string) => ({ id: `cs_${who.id.slice(0, 8)}`, customer: `cus_${who.id.replace(/-/g, '').slice(0, 12)}`, client_reference_id: who.id, payment_status: paid, metadata: { code_id: code } });
    expect(await stripe(db, 'checkout.session.completed', session(maya, 'unpaid'))).toBe('checkout recorded');
    await db.asOwner();
    expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [writers, maya.id])).toHaveLength(0);
    expect(await stripe(db, 'checkout.session.completed', session(maya, 'paid'))).toMatch(/code used/);
    expect(await stripe(db, 'checkout.session.completed', session(maya, 'paid'))).toMatch(/already used/);
    await db.asOwner();
    expect(await db.rows('select 1 from public.space_members where space_id = $1 and profile_id = $2', [writers, maya.id])).toHaveLength(1);
    expect((await db.one<{ use_count: number }>('select use_count from public.discount_codes where id = $1', [code])).use_count).toBe(1);
    // Used up now (one use).
    await db.as(theo.id);
    expect((await db.one<{ c: { valid: boolean; problem: string } }>("select public.check_discount_code('WRITERS') c")).c).toEqual({ valid: false, problem: 'That code has been used up.' });
    expect(await inLab(db, maya)).toBe(false);
  }));
});

describe('referrals and Ambassadors', () => {
  it('links go to Ambassadors (until the setting says everyone); clicks and sign-ups count; a first payment earns a pending reward', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const rosa = await person(db, 'Rosa Delgado');
    const maya = await person(db, 'Maya Okafor');
    await setPrices(db);
    await db.as(rosa.id);
    expect(await db.fails('select public.create_referral_link()')).toMatch(/for Ambassadors/);
    await db.as(joseph.id);
    await db.query('select public.set_ambassador($1, true)', [rosa.id]);
    await db.as(rosa.id);
    const link = (await db.one<{ l: { token: string } }>('select public.create_referral_link() l')).l;
    await db.as(null);
    expect((await db.one<{ c: { valid: boolean; referrer: string } }>('select public.referral_click($1) c', [link.token])).c).toEqual({ valid: true, referrer: 'Rosa Delgado' });
    await db.as(rosa.id);
    expect(await db.fails('select public.claim_referral($1)', [link.token])).toMatch(/refer yourself/);
    await db.as(maya.id);
    expect((await db.one<{ c: { referrer: string } }>('select public.claim_referral($1) c', [link.token])).c.referrer).toBe('Rosa Delgado');
    expect(await db.fails('select public.claim_referral($1)', [link.token])).toMatch(/already said/);
    expect(await tierOf(db, maya)).toBe('community');

    await stripe(db, 'customer.subscription.created', subscription(maya, 'storyteller', 'active'));
    expect(await stripe(db, 'invoice.paid', { customer: subscription(maya, 'storyteller', 'x').customer, amount_paid: 999 })).toMatch(/referral reward pending/);
    expect(await stripe(db, 'invoice.paid', { customer: subscription(maya, 'storyteller', 'x').customer, amount_paid: 999 })).not.toMatch(/reward/);
    await db.as(rosa.id);
    const dash = (await db.one<{ d: { link: { clicks: number; signups: number }; referrals: { name: string; paid: boolean }[]; rewards: { status: string; amountCents: number }[] } }>('select public.ambassador_dashboard() d')).d;
    expect(dash.link).toMatchObject({ clicks: 1, signups: 1 });
    expect(dash.referrals).toEqual([expect.objectContaining({ name: 'Maya Okafor', paid: true })]);
    expect(dash.rewards).toEqual([expect.objectContaining({ status: 'pending', amountCents: 999 })]);
    // Rosa gets nothing else: no tier, no role.
    expect(await tierOf(db, rosa)).toBe('community');
    await db.asOwner();
    expect((await db.one<{ platform_role: string }>('select platform_role::text from public.profiles where id = $1', [rosa.id])).platform_role).toBe('member');
  }));

  it('older accounts can’t claim, an Ambassador hosts only a group Space, and Ambassadors are never added to the Lab', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const rosa = await person(db, 'Rosa Delgado');
    const old = await person(db, 'Old Timer');
    const lab = await spaceId(db, 'lab');
    const crew = await makeSpace(db, 'crew-call', 'public');
    await db.as(joseph.id);
    expect(await db.fails('select public.set_ambassador($1, true, $2)', [rosa.id, lab])).toMatch(/never the Lounge or Indie Film Lab/);
    await db.query('select public.set_ambassador($1, true, $2)', [rosa.id, crew]);
    await db.asOwner();
    expect(await db.rows('select 1 from public.space_moderators where space_id = $1 and profile_id = $2', [crew, rosa.id])).toHaveLength(1);
    expect(await inLab(db, rosa)).toBe(false);
    await db.as(rosa.id);
    const link = (await db.one<{ l: { token: string } }>('select public.create_referral_link() l')).l;
    await db.asOwner();
    await db.query("update public.profiles set created_at = now() - interval '60 days' where id = $1", [old.id]);
    await db.as(old.id);
    expect(await db.fails('select public.claim_referral($1)', [link.token])).toMatch(/new members only/);
    // Leaving the program turns off the link (while links are for Ambassadors only).
    await db.as(joseph.id);
    await db.query('select public.set_ambassador($1, false)', [rosa.id]);
    await db.as(null);
    expect((await db.one<{ c: { valid: boolean } }>('select public.referral_click($1) c', [link.token])).c.valid).toBe(false);
  }));
});

describe('the Stripe keys', () => {
  it('only the Super Admin saves them; they’re checked, kept in the vault and never shown again, only their last 4 characters', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const sam = await person(db, 'Sam Whitlock', { role: 'moderator' });
    const sk = 'sk_test_' + 'A1b2C3d4E5f6G7h8I9j0'.repeat(2);
    const wh = 'whsec_' + 'Zz9Yy8Xx7Ww6Vv5Uu4Tt3';
    await db.as(sam.id);
    expect(await db.fails('select public.save_stripe_keys(null, $1)', [sk])).toMatch(/Only the Super Admin/);
    expect(await db.fails('select public.stripe_status()')).toMatch(/Only the Super Admin/);
    await db.as(joseph.id);
    expect(await db.fails("select public.save_stripe_keys('pk_nope', null, null)")).toMatch(/pk_test_ or pk_live_/);
    expect(await db.fails("select public.save_stripe_keys(null, 'sk_wrong', null)")).toMatch(/sk_test_/);
    expect(await db.fails("select public.save_stripe_keys('pk_live_abcdefghijklmn', $1, null)", [sk])).toMatch(/one is a test key and the other a live key/);
    const status = (await db.one<{ s: Record<string, unknown> }>("select public.save_stripe_keys('pk_test_abcdefghijklmn', $1, $2) s", [sk, wh])).s;
    expect(status).toMatchObject({ mode: 'test', secretKeySaved: true, secretKeyHint: sk.slice(-4), webhookSecretSaved: true, webhookSecretHint: wh.slice(-4) });
    expect(JSON.stringify(status)).not.toContain(sk.slice(0, 20));
    expect(JSON.stringify(await db.rows('select * from public.billing_settings'))).not.toContain(sk.slice(0, 20));
    expect(await db.fails('select public.stripe_server_config()')).toMatch(/permission denied/);
    expect(await db.fails('select * from vault.decrypted_secrets')).toMatch(/permission denied/);
    await db.asOwner();
    expect(JSON.stringify(await db.rows('select summary, detail from public.audit_log'))).not.toContain(sk.slice(0, 20));

    // Only the server reads them back.
    await db.asService();
    expect((await db.one<{ c: Record<string, string> }>('select public.stripe_server_config() c')).c).toEqual({ mode: 'test', secretKey: sk, webhookSecret: wh });
    await db.query("select public.record_stripe_check(true, 'Connected to Indie Film Collective (test mode)')");

    // Replacing the secret key keeps the webhook secret; removing clears both.
    await db.as(joseph.id);
    const sk2 = 'sk_test_' + 'Q'.repeat(30) + 'WXYZ';
    expect((await db.one<{ s: { secretKeyHint: string; checkOk: boolean | null } }>('select public.save_stripe_keys(null, $1) s', [sk2])).s).toMatchObject({ secretKeyHint: 'WXYZ', checkOk: null });
    await db.asService();
    expect((await db.one<{ c: Record<string, string> }>('select public.stripe_server_config() c')).c).toEqual({ mode: 'test', secretKey: sk2, webhookSecret: wh });
    await db.as(joseph.id);
    expect((await db.one<{ s: { secretKeySaved: boolean; mode: string | null } }>('select public.remove_stripe_keys() s')).s).toMatchObject({ secretKeySaved: false, mode: null });
    await db.asService();
    expect((await db.one<{ c: Record<string, string | null> }>('select public.stripe_server_config() c')).c).toEqual({ mode: null, secretKey: null, webhookSecret: null });
  }));

  it('members and visitors can’t apply Stripe events or read billing they don’t own', () => withDb(async (db) => {
    const maya = await person(db, 'Maya Okafor');
    const theo = await person(db, 'Theo Marsh');
    await setPrices(db);
    await stripe(db, 'customer.subscription.created', subscription(theo, 'talent', 'active'));
    for (const who of [maya.id, null]) {
      await db.as(who);
      expect(await db.fails('select public.apply_stripe_event($1)', [{ id: 'evt_forged00001', type: 'invoice.paid', data: { object: {} } }])).toMatch(/permission denied/);
      expect(await db.fails('select public.refresh_tiers()')).toMatch(/permission denied/);
    }
    await db.as(maya.id);
    expect(await db.rows('select * from public.subscriptions')).toEqual([]);
    expect(await db.fails('select public.billing_summary($1)', [theo.id])).toMatch(/Member not found/);
    await db.as(theo.id);
    expect((await db.one<{ s: { tier: string; source: string } }>('select public.billing_summary() s')).s).toMatchObject({ tier: 'talent', source: 'stripe' });
  }));
});

describe('tier rules in the database', () => {
  it('a locked module hides its events and projects from lower tiers; the Super Admin always has full use', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado', { tier: 'filmmaker' });
    await db.asOwner();
    await db.query("insert into public.events (title, kind, starts_at, location, summary, created_by) values ('Night shoot', 'workshop', now() + interval '3 days', 'Brooklyn', 'Lighting a night exterior on a budget.', $1)", [joseph.id]);
    await db.query(`update public.module_access set rule = '{"kind":"min","tier":"talent","below":"locked"}' where module_id = 'events'`);
    await db.as(maya.id);
    expect(await db.rows('select 1 from public.events')).toHaveLength(0);
    expect((await db.rows<{ module_id: string; access: string }>('select * from public.my_module_access()')).find((r) => r.module_id === 'events')?.access).toBe('locked');
    expect((await db.rows<{ module_id: string; access: string }>('select * from public.my_module_access()')).find((r) => r.module_id === 'projects')?.access).toBe('view');
    await db.as(rosa.id);
    expect(await db.rows('select 1 from public.events')).toHaveLength(1);
    await db.as(joseph.id);
    expect((await db.rows<{ access: string }>('select access from public.my_module_access()')).every((r) => r.access === 'full')).toBe(true);
    // "Admins only" for Live (Joey, 2026-11-14) is a pick of no tiers: even the top tier is locked out; the Super Admin isn't.
    await db.asOwner();
    await db.query(`update public.module_access set rule = '{"kind":"pick","tiers":[],"below":"locked"}' where module_id = 'live'`);
    await db.as(rosa.id);
    expect((await db.rows<{ module_id: string; access: string }>('select * from public.my_module_access()')).find((r) => r.module_id === 'live')?.access).toBe('locked');
    await db.as(joseph.id);
    expect((await db.rows<{ module_id: string; access: string }>('select * from public.my_module_access()')).find((r) => r.module_id === 'live')?.access).toBe('full');
  }));

  it('a Space can need a tier to join, set only by the Super Admin; moderators can still add anyone; never on the Lounge or Lab', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const rosa = await person(db, 'Rosa Delgado', { tier: 'talent' });
    const luis = await person(db, 'Luis Ferreira');
    const casting = await makeSpace(db, 'casting-desk', 'members');
    await db.asOwner();
    await db.query('insert into public.space_moderators (space_id, profile_id) values ($1, $2)', [casting, luis.id]);
    await db.as(luis.id);
    expect(await db.fails("update public.spaces set min_tier = 'talent' where id = $1", [casting])).toMatch(/Only the (super-admin|Super Admin)/);
    await db.as(joseph.id);
    await db.query("update public.spaces set min_tier = 'talent' where id = $1", [casting]);
    expect(await db.fails("update public.spaces set min_tier = 'talent' where kind = 'lab'")).toMatch(/min_tier_only_on_groups/);
    await db.as(maya.id);
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [casting, maya.id])).toMatch(/row-level security/);
    await db.as(rosa.id);
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [casting, rosa.id]);
    await db.as(luis.id);
    await db.query('insert into public.space_members (space_id, profile_id) values ($1, $2)', [casting, maya.id]);
    await db.as(maya.id);
    expect((await db.one<{ ok: boolean }>('select private.can_participate_in_space($1) ok', [casting])).ok).toBe(true);
  }));
});

describe('the hard rule: nothing here opens Indie Film Lab', () => {
  it('a Studio subscription, a hand-set tier, a 100%-off code and Ambassador status leave the Lab shut', () => withDb(async (db) => {
    const joseph = await person(db, 'Joseph Eulo', { role: 'super_admin' });
    const maya = await person(db, 'Maya Okafor');
    const lab = await spaceId(db, 'lab');
    await setPrices(db);
    await stripe(db, 'customer.subscription.created', subscription(maya, 'studio', 'active'));
    await db.as(joseph.id);
    await db.query("select public.set_member_tier($1, 'studio')", [maya.id]);
    await db.query('select public.set_ambassador($1, true)', [maya.id]);
    const code = (await db.one<{ id: string }>("select (public.create_discount_code('FREEMONTH', 100)).id")).id;
    await db.asOwner();
    // Even a code edited by hand to name the Lab can't add anyone: the Lab's own guard refuses.
    await db.query('update public.discount_codes set space_ids = array[$1::uuid] where id = $2', [lab, code]);
    expect(await stripe(db, 'checkout.session.completed', { id: 'cs_freemonth01', customer: 'cus_mayafree0001', client_reference_id: maya.id, payment_status: 'no_payment_required', metadata: { code_id: code } })).toMatch(/code used/);
    expect(await inLab(db, maya)).toBe(false);
    await db.as(maya.id);
    expect(await db.fails('insert into public.space_members (space_id, profile_id) values ($1, $2)', [lab, maya.id])).toMatch(LAB_DOOR_SHUT);
  }));
});
