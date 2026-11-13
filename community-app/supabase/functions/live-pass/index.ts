/**
 * live-pass (Supabase Edge Function, Deno). Hands out a short-lived pass for Live from the camera (Phase 2 plan,
 * section 2l item 12): hosts may broadcast, viewers may only watch, and only people who may watch the session (signed in,
 * Live's tier, able to see the Space) get one. The database decides the role (public.live_pass_role).
 *
 * NOT CONNECTED YET: no provider is chosen (Cloudflare Stream or Agora), so after the checks this answers 503
 * "Not connected yet" and issues nothing. See ../_shared/livePass.ts for where a provider drops in.
 *
 * POST { sessionId } with the member's Supabase sign-in.
 * Environment: SUPABASE_URL and SUPABASE_ANON_KEY (set by Supabase), APP_ORIGIN, and later the provider's secrets.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import { isLiveRole, LIVE_NOT_CONNECTED, PASS_TTL_SECONDS, readLiveProvider } from '../_shared/livePass.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asMember = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asMember.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { sessionId?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const sessionId = String(body.sessionId ?? '');
  const { data: role } = await asMember.rpc('live_pass_role', { session: sessionId });
  if (!isLiveRole(role)) return json({ error: 'You can’t join this session.' }, 403, cors);

  const provider = readLiveProvider((name) => Deno.env.get(name));
  if (!provider) return json({ error: LIVE_NOT_CONNECTED, connected: false }, 503, cors);
  const pass = await provider.issuePass({ sessionId, userId: auth.user.id, role, ttlSeconds: PASS_TTL_SECONDS });
  return json({ role, provider: provider.name, ...pass }, 200, cors);
});
