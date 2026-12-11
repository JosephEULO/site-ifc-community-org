import { describe, expect, it } from 'vitest';
import { checkoutSessionFields, describeAccountCheck, formBody, parseServerConfig, stripeRequest, stripeSignature, verifyStripeSignature, type CheckoutPlan } from './stripe';

const secret = 'whsec_test_secret_for_unit_tests';
const payload = JSON.stringify({ id: 'evt_123456', type: 'invoice.paid' });

describe('Stripe webhook signatures', () => {
  it('accepts Stripe’s signature and refuses a changed body, a wrong secret, an old event or a missing header', async () => {
    const t = 1_800_000_000;
    const sig = await stripeSignature(payload, secret, t);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    const header = `t=${t},v1=${sig},v0=ignored`;
    expect(await verifyStripeSignature(payload, header, secret, { nowSeconds: t + 10 })).toEqual({ ok: true });
    expect((await verifyStripeSignature(payload.replace('paid', 'failed'), header, secret, { nowSeconds: t + 10 })).ok).toBe(false);
    expect((await verifyStripeSignature(payload, header, 'whsec_other', { nowSeconds: t + 10 })).ok).toBe(false);
    expect(await verifyStripeSignature(payload, header, secret, { nowSeconds: t + 600 })).toEqual({ ok: false, reason: 'The event is too old (or the clock is off).' });
    expect((await verifyStripeSignature(payload, null, secret)).ok).toBe(false);
    expect((await verifyStripeSignature(payload, 'garbage', secret)).ok).toBe(false);
    // Any one of several v1 signatures (Stripe sends two while a secret is being rolled).
    expect(await verifyStripeSignature(payload, `t=${t},v1=${'0'.repeat(64)},v1=${sig}`, secret, { nowSeconds: t })).toEqual({ ok: true });
  });
});

describe('Stripe requests', () => {
  const plan: CheckoutPlan = { tier: 'talent', priceCents: 1999, trialDays: 14, stripePriceId: 'price_talent01', stripeCustomerId: null, profileId: 'p-1', codeId: null, promotionCodeId: null, ready: true };

  it('builds a subscription checkout with our ids in metadata, the trial, and no empty fields', () => {
    const r = checkoutSessionFields(plan, 'https://community.example.org/', 'maya@example.test');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const body = new URLSearchParams(formBody(r.fields));
    expect(body.get('mode')).toBe('subscription');
    expect(body.get('line_items[0][price]')).toBe('price_talent01');
    expect(body.get('metadata[profile_id]')).toBe('p-1');
    expect(body.get('subscription_data[trial_period_days]')).toBe('14');
    expect(body.get('customer_email')).toBe('maya@example.test');
    expect(body.has('customer')).toBe(false);
    expect(body.has('discounts[0][promotion_code]')).toBe(false);
    expect(body.get('success_url')).toBe('https://community.example.org/settings?checkout=done#membership');
  });

  it('uses the known customer, applies the code’s Stripe promotion code, and skips the trial when the plan says 0', () => {
    const r = checkoutSessionFields({ ...plan, trialDays: 0, stripeCustomerId: 'cus_abc123', codeId: 'c-1', promotionCodeId: 'promo_abc123' }, 'https://x.org', 'maya@example.test');
    if (!r.ok) throw new Error(r.error);
    const body = new URLSearchParams(formBody(r.fields));
    expect(body.get('customer')).toBe('cus_abc123');
    expect(body.has('customer_email')).toBe(false);
    expect(body.get('discounts[0][promotion_code]')).toBe('promo_abc123');
    expect(body.get('metadata[code_id]')).toBe('c-1');
    expect(body.has('subscription_data[trial_period_days]')).toBe(false);
  });

  it('refuses a tier with no Stripe price, or a code with no Stripe promotion code', () => {
    expect(checkoutSessionFields({ ...plan, stripePriceId: null }, 'https://x.org', null)).toMatchObject({ ok: false, error: expect.stringMatching(/isn’t set up in Stripe/) });
    expect(checkoutSessionFields({ ...plan, codeId: 'c-1' }, 'https://x.org', null)).toMatchObject({ ok: false, error: expect.stringMatching(/code isn’t set up/) });
  });

  it('sends the key only in the Authorization header', () => {
    const r = stripeRequest('sk_test_abc', 'POST', '/checkout/sessions', { mode: 'subscription' });
    expect(r.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect((r.init.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_abc');
    expect(String(r.init.body)).not.toContain('sk_test');
    expect(stripeRequest('sk_test_abc', 'GET', '/account').init.body).toBeUndefined();
  });

  it('reads the saved config and describes the key check in plain words', () => {
    expect(parseServerConfig({ mode: 'test', secretKey: 'sk_test_x', webhookSecret: '' })).toEqual({ mode: 'test', secretKey: 'sk_test_x', webhookSecret: null });
    expect(parseServerConfig(null)).toEqual({ mode: null, secretKey: null, webhookSecret: null });
    expect(describeAccountCheck(200, { id: 'acct_1', settings: { dashboard: { display_name: 'Indie Film Collective' } } }, 'test')).toEqual({ ok: true, message: 'Connected to Indie Film Collective (test mode).' });
    expect(describeAccountCheck(401, {}, 'test').ok).toBe(false);
  });
});
