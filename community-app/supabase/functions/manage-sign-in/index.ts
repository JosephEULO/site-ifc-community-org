/**
 * manage-sign-in (Supabase Edge Function, Deno): the Super Admin changes a member's sign-in (Joey, 2026-11-14).
 *
 * POST { member, kind: 'email', email } or { member, kind: 'reset_link' } with the Super Admin's sign-in.
 *   1. public.check_sign_in_change(), as the Super Admin, refuses anyone else, their own account, AI guides and
 *      deleted members.
 *   2. With the service role: a new sign-in email is set and confirmed at once (the Super Admin vouches for it), or
 *      Supabase Auth emails the member a password reset link at their sign-in email.
 *   3. public.note_sign_in_change() writes the Audit log line, as the Super Admin.
 * Nobody sees or chooses the member's password, the link goes only to the member, and no email goes to the old address
 * (Joey, 2026-11-14). Supabase Auth sends the reset email with its own mailer until custom SMTP (Resend) is set up.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ errors: ['Sign in first.'] }, 401, cors);
  const asAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });

  let body: { member?: string; kind?: string; email?: string };
  try { body = await req.json(); } catch { return json({ errors: ['That request can’t be read.'] }, 400, cors); }
  const member = String(body.member ?? '');
  if (!UUID.test(member)) return json({ errors: ['Profile not found.'] }, 400, cors);
  if (body.kind !== 'email' && body.kind !== 'reset_link') return json({ errors: ['Choose a new sign-in email or a reset link.'] }, 400, cors);

  // As the Super Admin: the database refuses anyone else.
  const { error: refused } = await asAdmin.rpc('check_sign_in_change', { member });
  if (refused) return json({ errors: [refused.message] }, 403, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: found, error: findError } = await server.auth.admin.getUserById(member);
  if (findError || !found.user) return json({ errors: ['That member’s sign-in account wasn’t found.'] }, 404, cors);
  const oldEmail = found.user.email ?? '';

  if (body.kind === 'email') {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!EMAIL.test(email)) return json({ errors: ['Add a valid email address.'] }, 400, cors);
    if (email === oldEmail.toLowerCase()) return json({ errors: ['That is already their sign-in email.'] }, 400, cors);
    const { error } = await server.auth.admin.updateUserById(member, { email, email_confirm: true });
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      return json({ errors: [taken ? 'Someone else already signs in with that email address.' : 'The sign-in email couldn’t be changed. Try again.'] }, taken ? 409 : 502, cors);
    }
    await asAdmin.rpc('note_sign_in_change', { member, kind: 'email', old_email: oldEmail, new_email: email });
    return json({ ok: true }, 200, cors);
  }

  if (!oldEmail) return json({ errors: ['This member has no sign-in email to send a link to. Set one first.'] }, 400, cors);
  const origin = Deno.env.get('APP_ORIGIN');
  const { error } = await server.auth.resetPasswordForEmail(oldEmail, origin ? { redirectTo: `${origin}/reset-password` } : undefined);
  if (error) return json({ errors: [/rate|too many/i.test(error.message) ? 'Too many reset emails just now. Try again in a few minutes.' : 'The reset link couldn’t be sent. Try again.'] }, 502, cors);
  await asAdmin.rpc('note_sign_in_change', { member, kind: 'reset_link' });
  return json({ ok: true }, 200, cors);
});
