/**
 * billing-portal (Supabase Edge Function, Deno). Opens Stripe's own billing portal for the signed-in member:
 * change tier, update the card, see invoices or cancel. Not deployed anywhere yet.
 *
 * POST with the member's Supabase sign-in. Only the member's own Stripe customer is used (read through the
 * database's rules, as the member). Until the Super Admin saves the Stripe keys it answers 503.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { parseServerConfig, portalSessionFields, STRIPE_NOT_CONNECTED, stripeRequest } from '../_shared/stripe.ts';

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

  const { data: customer } = await asMember.from('billing_customers').select('stripe_customer_id').eq('profile_id', auth.user.id).maybeSingle();
  if (!customer?.stripe_customer_id) return json({ error: 'You don’t have a paid membership yet. Choose a tier first.' }, 404, cors);
  const request = stripeRequest(config.secretKey, 'POST', '/billing_portal/sessions', portalSessionFields(customer.stripe_customer_id, Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org'));
  const res = await fetch(request.url, request.init);
  const session = await res.json() as { url?: string };
  if (!res.ok || !session.url) return json({ error: 'Stripe couldn’t open the billing portal. Try again in a moment.' }, 502, cors);
  return json({ url: session.url }, 200, cors);
});
