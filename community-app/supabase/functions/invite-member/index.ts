/**
 * invite-member (Supabase Edge Function, Deno). The Super Admin adds a member by email invite (Phase 2 plan,
 * section 2h). Not deployed anywhere yet.
 *
 * POST { displayName, email, handle?, location?, roleIds, tier, spaceIds } with the Super Admin's sign-in.
 *   1. public.check_new_member(), as the Super Admin, checks the form (roles on offer, never Indie Film Lab).
 *   2. The sign-in account is made with the email address and no password (only Supabase Auth keeps the address).
 *   3. public.prepare_invited_member() fills in the profile, roles, tier and Spaces and queues the invite email; if it
 *      refuses, the new sign-in account is removed again.
 * The email itself goes out through send-emails (Resend), which makes the one-time link when it sends. Nobody, the
 * Super Admin included, ever sees the link or sets the member's password. Until Resend is connected the invite waits.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth } = await asAdmin.auth.getUser();
  if (!auth.user) return json({ error: 'Sign in first.' }, 401, cors);

  let body: { displayName?: string; email?: string; handle?: string; location?: string; roleIds?: string[]; tier?: string; spaceIds?: string[] };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) return json({ errors: ['Add a valid email address.'] }, 400, cors);
  const form = {
    display_name: String(body.displayName ?? '').trim(),
    handle: String(body.handle ?? '').trim(),
    role_ids: Array.isArray(body.roleIds) ? body.roleIds.map(String).slice(0, 3) : [],
    tier: String(body.tier ?? 'community'),
    space_ids: Array.isArray(body.spaceIds) ? body.spaceIds.map(String) : [],
  };
  // As the Super Admin: the database refuses anyone else.
  const { data: check, error: checkError } = await asAdmin.rpc('check_new_member', form);
  if (checkError) return json({ errors: [checkError.message] }, 403, cors);
  if (!(check as { ok: boolean }).ok) return json({ errors: (check as { problems: string[] }).problems }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: created, error: createError } = await server.auth.admin.createUser({ email, email_confirm: false, user_metadata: { display_name: form.display_name } });
  if (createError || !created.user) {
    const taken = /already|registered|exists/i.test(createError?.message ?? '');
    return json({ errors: [taken ? 'Someone already has an account with that email address.' : 'The sign-in account couldn’t be made. Try again.'] }, taken ? 409 : 502, cors);
  }
  const { data: member, error: prepError } = await server.rpc('prepare_invited_member', {
    member: created.user.id, invited_by: auth.user.id, display_name: form.display_name, handle: form.handle,
    location: String(body.location ?? ''), role_ids: form.role_ids, tier: form.tier, space_ids: form.space_ids,
  });
  if (prepError) {
    await server.auth.admin.deleteUser(created.user.id);
    return json({ errors: [prepError.message] }, 400, cors);
  }
  return json({ member }, 200, cors);
});
