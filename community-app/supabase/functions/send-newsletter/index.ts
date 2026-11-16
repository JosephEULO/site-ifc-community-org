/**
 * send-newsletter (server function; runs on the Cloudflare functions Worker like the others). Sends the waiting
 * newsletter emails through Brevo, never more than the daily cap (Admin, Newsletter; 280 by default, under Brevo's
 * free 300 a day). The scheduler Worker (cloudflare/scheduler) calls it every 10 minutes with the service role key;
 * a browser can't. Keys come from Admin, API keys (Brevo), then the server's own secrets.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { BREVO_KEY_NAMES, readBrevoConfig, renderNewsletter, sendBrevoEmail } from '../_shared/brevo.ts';

interface Claimed { id: number; profileId: string; isTest: boolean; subject: string; body: string; name: string | null; unsubscribeToken: string }

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const cfg = readBrevoConfig(await keyReader(db, BREVO_KEY_NAMES, (n) => Deno.env.get(n)));
  if (!cfg) return json({ error: 'Not connected yet: Brevo. Save its keys in Admin, API keys.', connected: false }, 503, {});

  const site = (Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org').split(',')[0]!.trim().replace(/\/+$/, '');
  const { data, error } = await db.rpc('newsletter_claim_batch', { max_rows: 40 });
  if (error) return json({ error: error.message }, 500, {});
  const rows = ((data as { rows?: Claimed[] })?.rows ?? []);
  let sent = 0; let failed = 0; let stopped: string | null = null;
  for (const row of rows) {
    if (stopped) { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'retry', error: stopped }); continue; }
    const { data: user } = await db.auth.admin.getUserById(row.profileId);
    const email = user.user?.email;
    if (!email) { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'failed', error: 'No email address on the account' }); failed++; continue; }
    const unsubscribeUrl = `${site}/newsletter/unsubscribe?token=${encodeURIComponent(row.unsubscribeToken)}`;
    const message = renderNewsletter({ subject: row.subject, body: row.body, name: row.name, unsubscribeUrl, isTest: row.isTest });
    const r = await sendBrevoEmail(fetch, cfg, { email, name: row.name }, message, unsubscribeUrl);
    if (r.outcome === 'sent') { await db.rpc('newsletter_mark', { delivery: row.id, outcome: 'sent', message_id: r.messageId }); sent++; }
    else {
      await db.rpc('newsletter_mark', { delivery: row.id, outcome: r.outcome, error: r.error });
      if (r.outcome === 'failed') failed++;
      if (r.stop) stopped = r.error;
    }
  }
  return json({ claimed: rows.length, sent, failed, stopped, reason: (data as { reason?: string })?.reason ?? null }, 200, {});
});
