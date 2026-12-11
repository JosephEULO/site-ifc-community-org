/**
 * onboarding-signup (server function; runs on the Cloudflare functions Worker like the others). The public front
 * site's sign-up card (file 67) when Turnstile, the "I'm human" check, is on (Governor M2). POST the card's fields with
 * the database names (email, first_name, last_name, role, role_other, country, state, city, work_link, why_joining) and
 * token, the Turnstile token made with action "onboarding". It works with Turnstile off too (no token needed).
 *   1. The token is checked with Cloudflare while Turnstile is on.
 *   2. public.onboarding_signup_checked takes the card with the same checks and limits as the anon way in, counting
 *      the connection from Cloudflare's own CF-Connecting-IP header.
 * Answers { result: off | invalid (+ field) | slow_down | busy | ok }, the same whether or not the email is already there.
 * Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN, FRONT_SITE_ORIGIN (the front site's address, for
 * CORS and the token's host name); the Turnstile secret from Admin, API keys.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { allowedOrigins, readCard } from '../_shared/onboardingSignup.ts';
import { appHostnames, isTokenShape, ONBOARDING_ACTION, readSiteverify, readTurnstileSecret, siteverifyRequest, TURNSTILE_NOT_CONNECTED } from '../_shared/turnstile.ts';

Deno.serve(async (req: Request) => {
  const origins = allowedOrigins(Deno.env.get('APP_ORIGIN'), Deno.env.get('FRONT_SITE_ORIGIN'));
  const cors = corsHeaders(req.headers.get('Origin'), origins);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: config } = await server.rpc('onboarding_signup_config');
  const c = (config ?? {}) as { available?: boolean; humanCheck?: boolean };
  if (!c.available) return json({ result: 'off' }, 200, cors);

  // Cloudflare sets this and a visitor can't; any other header could be made up, so none is used.
  const ip = req.headers.get('CF-Connecting-IP')?.trim() || null;
  if (c.humanCheck) {
    const secret = readTurnstileSecret(await keyReader(server, KEY_NAMES.turnstile, (name) => Deno.env.get(name)));
    if (!secret) return json({ error: TURNSTILE_NOT_CONNECTED }, 503, cors);
    if (!isTokenShape(body.token)) return json({ error: 'Finish the quick “I’m human” check first.' }, 400, cors);
    const request = siteverifyRequest(secret, body.token, ip, crypto.randomUUID());
    try {
      const res = await fetch(request.url, request.init);
      const outcome = readSiteverify(res.status, await res.json().catch(() => null), { action: ONBOARDING_ACTION, hostnames: appHostnames(origins) });
      if (!outcome.ok) return json({ error: outcome.message }, 403, cors);
    } catch {
      return json({ error: 'The check couldn’t be confirmed just now. Try again.' }, 502, cors);
    }
  }

  const { data, error } = await server.rpc('onboarding_signup_checked', { ...readCard(body), ip });
  if (error) return json({ error: 'That didn’t work. Try again.' }, 500, cors);
  return json(data ?? { result: 'busy' }, 200, cors);
});
