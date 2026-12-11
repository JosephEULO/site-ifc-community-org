/**
 * onboarding-invite (server function; runs on the Cloudflare functions Worker like the others). The Super Admin's
 * INVITE button in Admin, Members, Onboarding (file 67, Joey Nov 17).
 * POST { signupId, fresh? } with the Super Admin's sign-in.
 *   1. As the Super Admin (the database refuses anyone else): Brevo's room today, then the card's join link
 *      (public.onboarding_invite_link; fresh asks for a new link, for a second invite).
 *   2. The invite email goes out through Brevo, the free sender the newsletter already uses (300 a day, shared).
 *   3. Only once Brevo took it: public.mark_onboarding_invited marks the card invited and counts the email.
 * The service key stays here: it only reads the Brevo keys from Admin, API keys. The link only fills in the join form.
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN; Brevo keys from Admin, API keys.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { BREVO_KEY_NAMES, readBrevoConfig, sendBrevoEmail } from '../_shared/brevo.ts';
import { corsHeaders, json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { inviteLink, renderInviteEmail } from '../_shared/onboardingInvite.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asAdmin.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { signupId?: unknown; fresh?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const signupId = String(body.signupId ?? '');
  if (!UUID.test(signupId)) return json({ error: 'That sign-up can’t be found.' }, 400, cors);

  const room = await asAdmin.rpc('onboarding_invite_room');
  if (room.error) return json({ error: 'Only the Super Admin can send invites.' }, 403, cors);
  if (typeof room.data !== 'number' || room.data <= 0) return json({ error: 'Today’s 300 emails through Brevo are used up. Try again tomorrow.' }, 429, cors);

  const link = await asAdmin.rpc('onboarding_invite_link', { signup: signupId, fresh: body.fresh === true });
  if (link.error) return json({ error: link.error.message || 'That invite couldn’t be made.' }, 400, cors);
  const l = (link.data ?? {}) as { token?: string; email?: string; firstName?: string };
  const url = inviteLink(Deno.env.get('APP_ORIGIN'), String(l.token ?? ''));
  if (!url || !l.email) return json({ error: 'The site’s address isn’t set, so the link can’t be made.' }, 500, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const cfg = readBrevoConfig(await keyReader(server, BREVO_KEY_NAMES, (n) => Deno.env.get(n)));
  if (!cfg) return json({ error: 'Brevo isn’t connected yet (Admin, API keys). Copy the invite link and send it yourself for now.' }, 503, cors);

  const sent = await sendBrevoEmail(fetch, cfg, { email: l.email, name: String(l.firstName ?? '') || null }, renderInviteEmail(String(l.firstName ?? ''), url), null);
  if (sent.outcome !== 'sent') {
    console.error(`onboarding-invite: the invite wasn't sent. ${sent.error}`);
    return json({ error: 'Brevo didn’t take the email. Try again in a moment, or copy the invite link.' }, 502, cors);
  }
  const marked = await asAdmin.rpc('mark_onboarding_invited', { signup: signupId });
  if (marked.error) return json({ error: 'The email went out, but the card couldn’t be marked invited.' }, 500, cors);
  return json({ ok: true, signup: marked.data }, 200, cors);
});
