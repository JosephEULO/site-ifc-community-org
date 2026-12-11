/**
 * send-emails (Supabase Edge Function, Deno). Sends the queued rows of public.email_outbox: the Indie Film Lab
 * emails the database writes at each step (application received, more information needed, approved,
 * declined), the membership emails, member invites (whose one-time link is made at send time) and notes to the
 * support team. Meant to run on a schedule (every minute or so) with the service role. Not deployed anywhere yet.
 *
 * NOT CONNECTED YET: Resend. The Resend adapter (../_shared/email.ts) never calls the network yet, so every
 * call answers 503 "Not connected yet: Resend" and leaves the rows queued. Nothing is sent.
 *
 * Environment: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set by Supabase), APP_ORIGIN (the community's
 * address, for links in the emails), and later RESEND_API_KEY, EMAIL_FROM and optionally EMAIL_REPLY_TO.
 * Never put any of them in the code.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { createResendAdapter, deliverOutbox, type OutboxRow, readResendConfig, RESEND_NOT_CONNECTED } from '../_shared/email.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // Only the scheduler (with the service role key) runs this; never a browser.
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  // The Resend key and sender saved in Admin, API keys first, then the server secrets.
  const adapter = createResendAdapter(readResendConfig(await keyReader(db, KEY_NAMES.resend, (name) => Deno.env.get(name))));
  const { count } = await db.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'queued');
  if (!adapter.connected) return json({ error: RESEND_NOT_CONNECTED, connected: false, waiting: count ?? 0 }, 503, {});

  const { data } = await db.from('email_outbox').select('id, template, profile_id, data, status').eq('status', 'queued').order('id').limit(50);
  const rows: OutboxRow[] = (data ?? []).map((r) => ({ id: r.id, template: r.template, profileId: r.profile_id, data: r.data ?? {}, status: r.status }));
  const results = await deliverOutbox(rows, {
    adapter,
    siteUrl: Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org',
    addressFor: async (profileId) => {
      const { data: profile } = await db.from('profiles').select('deleted_at, is_ai').eq('id', profileId).maybeSingle();
      if (!profile || profile.deleted_at || profile.is_ai) return null;
      const { data: user } = await db.auth.admin.getUserById(profileId);
      return user.user?.email ?? null;
    },
    // A member invite's one-time link is made now, for this email only; only its hash is stored.
    prepare: async (row) => {
      // A guide email's one-click unsubscribe link is made now too; opening it only turns guide emails off.
      if (row.template.startsWith('guide_')) {
        const { data: token } = await db.rpc('issue_guide_unsubscribe', { member: row.profileId });
        if (!token) return null;
        const site = (Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org').split(',')[0]!.trim().replace(/\/+$/, '');
        return { ...row.data, unsubscribeUrl: `${site}/unsubscribe?token=${encodeURIComponent(String(token))}` };
      }
      if (row.template !== 'member_invite') return row.data;
      const { data: code } = await db.rpc('issue_member_invite_token', { member: row.profileId });
      if (!code) return null;
      const site = (Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org').split(',')[0]!.trim().replace(/\/+$/, '');
      return { ...row.data, inviteUrl: `${site}/accept-invite?code=${encodeURIComponent(String(code))}` };
    },
  });
  for (const r of results) {
    if (r.outcome === 'sent') await db.from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), provider_message_id: r.providerId }).eq('id', r.id);
    else if (r.outcome === 'cancelled') await db.from('email_outbox').update({ status: 'cancelled', last_error: r.error }).eq('id', r.id);
    else if (r.outcome === 'failed') await db.from('email_outbox').update({ status: 'failed', last_error: r.error }).eq('id', r.id);
  }
  return json({ sent: results.filter((r) => r.outcome === 'sent').length, results }, 200, {});
});
