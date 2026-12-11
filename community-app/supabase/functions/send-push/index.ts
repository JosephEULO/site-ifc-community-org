/**
 * send-push (server function; runs on the Cloudflare functions Worker). Sends waiting phone and browser notifications
 * through OneSignal to members who turned them on in Settings. The scheduler Worker (cloudflare/scheduler) calls it
 * every minute with the service role key; a browser can't. Keys come from Admin, API keys (OneSignal).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';
import { keyReader } from '../_shared/keys.ts';
import { ONESIGNAL_KEY_NAMES, type PushRow, readOneSignalConfig, sendPush } from '../_shared/onesignal.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const cfg = readOneSignalConfig(await keyReader(db, ONESIGNAL_KEY_NAMES, (n) => Deno.env.get(n)));
  if (!cfg) return json({ error: 'Not connected yet: OneSignal. Save its keys in Admin, API keys.', connected: false }, 503, {});

  const site = Deno.env.get('APP_ORIGIN') ?? 'https://community.theindiefilmcollective.org';
  const { data, error } = await db.rpc('push_claim_batch', { max_rows: 100 });
  if (error) return json({ error: error.message }, 500, {});
  const rows = ((data as { rows?: PushRow[] })?.rows ?? []);
  const sentIds: number[] = []; let failed = 0; let stopped: string | null = null; const retry: number[] = [];
  for (const row of rows) {
    if (stopped) { retry.push(row.id); continue; }
    const r = await sendPush(fetch, cfg, site, row);
    if (r.outcome === 'sent') sentIds.push(row.id);
    else if (r.outcome === 'failed') { failed++; await db.rpc('push_mark', { ids: [row.id], outcome: 'failed', error: r.error }); }
    else { retry.push(row.id); if (r.stop) stopped = r.error; }
  }
  if (sentIds.length) await db.rpc('push_mark', { ids: sentIds, outcome: 'sent' });
  if (retry.length) await db.rpc('push_mark', { ids: retry, outcome: 'retry', error: stopped ?? 'Try again' });
  // Once in a while, keep the outbox small.
  if (Math.random() < 0.02) await db.rpc('prune_push_outbox');
  return json({ claimed: rows.length, sent: sentIds.length, failed, stopped }, 200, {});
});
