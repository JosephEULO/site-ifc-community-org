/**
 * create-checkout (Supabase Edge Function, Deno). Opens Stripe Checkout for a paid tier, with the signed-in
 * member's trial (if they still have one) or discount code. Not deployed anywhere yet.
 *
 * POST { tier, code? } with the member's Supabase sign-in. public.checkout_plan() (as the member) decides the
 * price, the trial (one per person; a code skips it) and checks the code; this only turns that into a Checkout
 * Session and returns its address. Card details go to Stripe, never to us. Until the Super Admin saves the
 * Stripe keys in Admin, Billing, it answers 503 "Not connected yet: Stripe".
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { checkoutSessionFields, parseServerConfig, STRIPE_NOT_CONNECTED, stripeRequest, type CheckoutPlan } from '../_shared/stripe.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const config = parseServerConfig((await server.rpc('stripe_server_config')).data);
  if (!config.secretKey) return json({ error: STRIPE_NOT_CONNECTED, connected: false }, 503, cors);

  let body: { tier?: string; code?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const { data: plan, error } = await asMember.rpc('checkout_plan', { tier: String(body.tier ?? ''), code: body.code ? String(body.code) : null });
  if (error || !plan) return json({ error: error?.message ?? 'That plan can’t be found.' }, 400, cors);

  const built = checkoutSessionFields(plan as CheckoutPlan, Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org', auth.user.email ?? null);
  if (!built.ok) return json({ error: built.error }, 409, cors);
  const request = stripeRequest(config.secretKey, 'POST', '/checkout/sessions', built.fields);
  const res = await fetch(request.url, request.init);
  const session = await res.json() as { url?: string; error?: { message?: string } };
  if (!res.ok || !session.url) return json({ error: `Stripe couldn’t open checkout${session.error?.message ? `: ${session.error.message}` : '.'}` }, 502, cors);
  return json({ url: session.url }, 200, cors);
});
