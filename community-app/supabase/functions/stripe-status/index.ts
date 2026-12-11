/**
 * stripe-status (Supabase Edge Function, Deno). The "Check connection" button in Admin, Billing, Stripe: asks
 * Stripe whether the saved secret key works (GET /v1/account), records the answer, and returns the connection
 * as the dashboard shows it (keys only by their last 4 characters). Super Admin only. Not deployed anywhere yet.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { describeAccountCheck, parseServerConfig, STRIPE_NOT_CONNECTED, stripeRequest } from '../_shared/stripe.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  // stripe_status() refuses anyone but the Super Admin.
  const { error: notAdmin } = await asAdmin.rpc('stripe_status');
  if (notAdmin) return json({ error: 'Only the Super Admin can check the Stripe connection.' }, 403, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const config = parseServerConfig((await server.rpc('stripe_server_config')).data);
  if (!config.secretKey) return json({ error: STRIPE_NOT_CONNECTED, connected: false }, 503, cors);

  const request = stripeRequest(config.secretKey, 'GET', '/account');
  const res = await fetch(request.url, request.init);
  const result = describeAccountCheck(res.status, await res.json().catch(() => ({})), config.mode);
  const { data: status } = await server.rpc('record_stripe_check', { ok: result.ok, message: result.message });
  return json(status, 200, cors);
});
