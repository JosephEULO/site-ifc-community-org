/**
 * accept-invite (Supabase Edge Function, Deno). The invited member opens the link from their email (Phase 2 plan,
 * section 2h). Not deployed anywhere yet.
 *
 * POST { code } from the Welcome page, with no sign-in (they don't have one yet). public.redeem_member_invite() checks
 * the code (it works once, for 7 days, and not after the Super Admin cancels it) and marks the invite used. Then this
 * makes a one-time sign-in for that member and hands its token to the page, which signs them in and asks them to
 * choose a password or connect Google or Facebook. The token goes only to whoever holds the emailed code.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  let body: { code?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const code = String(body.code ?? '');
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(code)) return json({ error: 'This invite link isn’t valid. Ask for a new one.' }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: memberId, error } = await server.rpc('redeem_member_invite', { code });
  if (error || !memberId) return json({ error: error?.message ?? 'This invite link isn’t valid. Ask for a new one.' }, 400, cors);
  const { data: user } = await server.auth.admin.getUserById(String(memberId));
  const email = user.user?.email;
  if (!email) return json({ error: 'This invite can’t be used any more. Ask for a new one.' }, 410, cors);
  const { data: link, error: linkError } = await server.auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError || !link.properties?.hashed_token) return json({ error: 'You couldn’t be signed in just now. Try the link again in a minute.' }, 502, cors);
  return json({ tokenHash: link.properties.hashed_token, type: 'magiclink' }, 200, cors);
});
