/**
 * Stripe for the Indie Film Collective (milestone 6). Plain TypeScript with Web APIs only (fetch, Web Crypto),
 * shared by the Edge Functions (stripe-webhook, create-checkout, billing-portal, stripe-status) and checked by
 * the app's test runner (stripe.test.ts).
 *
 * The keys are NOT in the code or the function's environment: the Super Admin pastes them into Admin, Billing,
 * Stripe, the database keeps the secret key and the webhook signing secret in Supabase Vault, and the functions
 * read them with the service role (public.stripe_server_config()). Until they're saved, every function answers
 * 503 "Not connected yet: Stripe".
 */

export const STRIPE_NOT_CONNECTED = 'Not connected yet: Stripe. The Super Admin connects it in Admin, Billing.';
export const STRIPE_API = 'https://api.stripe.com/v1';

export interface StripeServerConfig {
  mode: 'test' | 'live' | null;
  secretKey: string | null;
  webhookSecret: string | null;
}

export function parseServerConfig(value: unknown): StripeServerConfig {
  const v = (value ?? {}) as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === 'string' && x.length > 0 ? x : null);
  const mode = v.mode === 'test' || v.mode === 'live' ? v.mode : null;
  return { mode, secretKey: str(v.secretKey), webhookSecret: str(v.webhookSecret) };
}

// Signatures -------------------------------------------------------------------------------------------------------

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Same time for any two strings of equal length, so a guess can't be timed. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function stripeSignature(payload: string, secret: string, timestamp: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${payload}`)));
}

export type SignatureCheck = { ok: true } | { ok: false; reason: string };

/**
 * Checks a Stripe-Signature header ("t=…,v1=…") against the raw body, as Stripe documents it: HMAC-SHA256 of
 * "timestamp.body" with the endpoint's signing secret, and a timestamp within the tolerance (5 minutes).
 */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, opts: { toleranceSeconds?: number; nowSeconds?: number } = {}): Promise<SignatureCheck> {
  if (!header) return { ok: false, reason: 'No Stripe-Signature header.' };
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || signatures.length === 0) return { ok: false, reason: 'The Stripe-Signature header can’t be read.' };
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSeconds ?? 300)) return { ok: false, reason: 'The event is too old (or the clock is off).' };
  const expected = await stripeSignature(payload, secret, t);
  return signatures.some((s) => safeEqual(s, expected)) ? { ok: true } : { ok: false, reason: 'The signature doesn’t match.' };
}

// Requests -----------------------------------------------------------------------------------------------------------

export type FormFields = Record<string, string | number | boolean | undefined | null>;

/** Stripe takes form-encoded bodies with bracketed keys (metadata[profile_id]=…). Empty values are left out. */
export function formBody(fields: FormFields): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') params.append(k, String(v));
  return params.toString();
}

export function stripeRequest(secretKey: string, method: 'GET' | 'POST', path: string, fields: FormFields = {}): { url: string; init: RequestInit } {
  const body = formBody(fields);
  return {
    url: `${STRIPE_API}${path}${method === 'GET' && body ? `?${body}` : ''}`,
    init: {
      method,
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
      ...(method === 'POST' ? { body } : {}),
    },
  };
}

/** What public.checkout_plan() answers. */
export interface CheckoutPlan {
  tier: string;
  priceCents: number;
  trialDays: number;
  stripePriceId: string | null;
  stripeCustomerId: string | null;
  profileId: string;
  codeId: string | null;
  promotionCodeId: string | null;
  ready: boolean;
}

export type CheckoutFields = { ok: true; fields: FormFields } | { ok: false; error: string };

/**
 * The Checkout Session for a plan. Our own ids ride along in metadata (and client_reference_id) so the webhook
 * knows whose payment it is, which code was used and so which Spaces to add.
 */
export function checkoutSessionFields(plan: CheckoutPlan, siteUrl: string, email: string | null): CheckoutFields {
  if (!plan.stripePriceId) return { ok: false, error: 'This tier isn’t set up in Stripe yet. The Super Admin adds its price in Admin, Billing.' };
  if (plan.codeId && !plan.promotionCodeId) return { ok: false, error: 'That code isn’t set up in Stripe yet. Try again without it, or ask the Super Admin.' };
  const base = siteUrl.replace(/\/+$/, '');
  return {
    ok: true,
    fields: {
      mode: 'subscription',
      'line_items[0][price]': plan.stripePriceId,
      'line_items[0][quantity]': 1,
      client_reference_id: plan.profileId,
      customer: plan.stripeCustomerId ?? undefined,
      customer_email: plan.stripeCustomerId ? undefined : email ?? undefined,
      'metadata[profile_id]': plan.profileId,
      'metadata[code_id]': plan.codeId ?? undefined,
      'metadata[tier]': plan.tier,
      'subscription_data[metadata][profile_id]': plan.profileId,
      'subscription_data[trial_period_days]': plan.trialDays > 0 ? plan.trialDays : undefined,
      // With a trial Stripe still keeps the card, and charges the tier price when the trial ends.
      payment_method_collection: 'always',
      'discounts[0][promotion_code]': plan.promotionCodeId ?? undefined,
      success_url: `${base}/settings?checkout=done#membership`,
      cancel_url: `${base}/settings?checkout=cancelled#membership`,
    },
  };
}

export function portalSessionFields(customerId: string, siteUrl: string): FormFields {
  return { customer: customerId, return_url: `${siteUrl.replace(/\/+$/, '')}/settings#membership` };
}

/** One plain sentence about whether Stripe took the key, from GET /v1/account. */
export function describeAccountCheck(status: number, body: unknown, mode: 'test' | 'live' | null): { ok: boolean; message: string } {
  const b = (body ?? {}) as { id?: string; business_profile?: { name?: string }; settings?: { dashboard?: { display_name?: string } }; error?: { message?: string } };
  if (status >= 200 && status < 300 && b.id) {
    const name = b.settings?.dashboard?.display_name || b.business_profile?.name || b.id;
    return { ok: true, message: `Connected to ${name} (${mode ?? 'unknown'} mode).`.slice(0, 300) };
  }
  if (status === 401) return { ok: false, message: 'Stripe didn’t accept the secret key. Paste it again from Stripe, Developers, API keys.' };
  return { ok: false, message: `Stripe answered ${status}${b.error?.message ? `: ${b.error.message}` : ''}`.slice(0, 300) };
}
