/**
 * stripe-webhook (Supabase Edge Function, Deno). Stripe calls this for every membership event: checkout done,
 * subscription started, changed or ended, trial ending, invoice paid or failed. Not deployed anywhere yet.
 *
 * Stripe signs each event with the endpoint's signing secret, which the Super Admin saved in Admin, Billing
 * (kept in Supabase Vault). This checks the signature on the raw body first; anything unsigned or old is refused.
 * Then public.apply_stripe_event() (service role only) applies it once: tier, trial, grace period, code Spaces,
 * referral rewards. Until the secret is saved it answers 503 "Not connected yet: Stripe".
 *
 * Point Stripe at https://<project>.supabase.co/functions/v1/stripe-webhook with these events:
 * checkout.session.completed, customer.subscription.created, customer.subscription.updated,
 * customer.subscription.deleted, customer.subscription.trial_will_end, invoice.paid, invoice.payment_failed.
 * Stripe can't send a Supabase sign-in, so this function's JWT check is off (config.toml); the signature is the check.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';
import { parseServerConfig, STRIPE_NOT_CONNECTED, verifyStripeSignature } from '../_shared/stripe.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: saved } = await db.rpc('stripe_server_config');
  const config = parseServerConfig(saved);
  if (!config.webhookSecret) return json({ error: STRIPE_NOT_CONNECTED, connected: false }, 503, {});

  const payload = await req.text();
  const check = await verifyStripeSignature(payload, req.headers.get('Stripe-Signature'), config.webhookSecret);
  if (!check.ok) return json({ error: check.reason }, 400, {});

  let event: unknown;
  try { event = JSON.parse(payload); } catch { return json({ error: 'That event can’t be read.' }, 400, {}); }
  const { data, error } = await db.rpc('apply_stripe_event', { event });
  // A 500 makes Stripe send the event again later; the database applies each event only once.
  if (error) return json({ error: 'The event couldn’t be applied.' }, 500, {});
  return json({ received: true, outcome: data }, 200, {});
});
