/**
 * daily-upkeep (Supabase Edge Function, Deno). Once a day (Phase 2 plan, milestone 7): removes trash older than
 * 30 days and old data under the retention rules (public.run_retention), refreshes tiers whose trial, grace period or
 * hand-set end has passed (public.refresh_tiers), and emails the Super Admin if site health needs a look
 * (public.queue_health_alert, at most once a day). On Mondays (New York time) it also queues the weekly summary emails
 * (public.queue_weekly_digest, once a week; nothing is sent until Resend is connected). Not deployed or scheduled anywhere yet.
 *
 * Only the scheduler may run it: the request must carry the service role key. Schedule it with Supabase Cron
 * (Integrations > Cron) once Joey says yes; see supabase/README.md.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { json } from '../_shared/http.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, {});
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Not allowed.' }, 401, {});
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });

  const retention = await db.rpc('run_retention');
  const tiers = await db.rpc('refresh_tiers');
  const health = await db.rpc('queue_health_alert');
  const monday = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/New_York' }) === 'Monday';
  const digest = monday ? await db.rpc('queue_weekly_digest') : { data: null, error: null };
  const errors = [retention.error, tiers.error, health.error, digest.error].filter(Boolean).map((e) => e!.message);
  return json({ removed: retention.data, tiersRefreshed: tiers.data, health: health.data, digestsQueued: digest.data, errors }, errors.length ? 500 : 200, {});
});
