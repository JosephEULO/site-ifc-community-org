/**
 * verify-human (Edge Function; on staging it runs on the Cloudflare functions Worker). Turnstile for new posts and
 * comments (supabase/migrations/20261117310000_turnstile_human_pass.sql): the page sends the token from its check, this
 * asks Cloudflare (siteverify) with the secret key, and only if Cloudflare says yes gives the member a 30-minute pass.
 * Sign-up, sign-in and password reset don't come here: Supabase Auth checks those tokens itself.
 *
 * POST { token, action: 'post' | 'comment' } with the member's Supabase sign-in. Answers { validUntil } or { error }.
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN; TURNSTILE_SECRET_KEY as the
 * fallback when none is saved in Admin, API keys.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { appHostnames, isHumanAction, isTokenShape, readSiteverify, readTurnstileSecret, siteverifyRequest, TURNSTILE_NOT_CONNECTED } from '../_shared/turnstile.ts';

const PASS_MINUTES = 30;

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { token?: unknown; action?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  if (!isHumanAction(body.action) || !isTokenShape(body.token)) return json({ error: 'The check didn’t pass. Let it run again, then try again.' }, 400, cors);

  // Nothing to do for the team, AI accounts, or while the module is off.
  const { data: status } = await asMember.rpc('human_check_status');
  if ((status as { required?: boolean } | null)?.required !== true) return json({ validUntil: null, notNeeded: true }, 200, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const keys = await keyReader(server, KEY_NAMES.turnstile, (name) => Deno.env.get(name));
  const secret = readTurnstileSecret(keys);
  if (!secret) return json({ error: TURNSTILE_NOT_CONNECTED }, 503, cors);

  const ip = req.headers.get('CF-Connecting-IP') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const request = siteverifyRequest(secret, body.token, ip, crypto.randomUUID());
  let outcome;
  try {
    const res = await fetch(request.url, request.init);
    outcome = readSiteverify(res.status, await res.json().catch(() => null), { action: body.action, hostnames: appHostnames(Deno.env.get('APP_ORIGIN')) });
  } catch {
    return json({ error: 'The check couldn’t be confirmed just now. Try again.' }, 502, cors);
  }
  if (!outcome.ok) return json({ error: outcome.message }, outcome.message === TURNSTILE_NOT_CONNECTED ? 503 : 403, cors);

  const { data: until, error } = await server.rpc('grant_human_pass', { who: auth.user.id, minutes: PASS_MINUTES });
  if (error) return json({ error: 'The check passed, but it couldn’t be saved. Try again.' }, 500, cors);
  return json({ validUntil: until }, 200, cors);
});
