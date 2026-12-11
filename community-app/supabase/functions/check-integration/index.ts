/**
 * check-integration (Supabase Edge Function, Deno). The "Check connection" button in Admin, API keys: one harmless read
 * per service with the key saved there (or the server secret), the answer recorded, and the dashboard's view returned
 * (keys only by their last 4 characters). Super Admin only. Not deployed anywhere yet; untested against the services.
 * See ../_shared/integrations.ts for what each check reads. Stripe has its own check in Admin, Billing (stripe-status).
 *
 * POST { service: 'anthropic' | 'openai' | 'gemini' | 'cloudflare_stream' | 'agora' | 'zoom' | 'resend' | 'tmdb' | 'turnstile' | 'posthog' | 'cloudflare_realtime' | 'cloudflare_web_analytics' } with the Super Admin's
 * Supabase sign-in.
 * Environment: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (set by Supabase), APP_ORIGIN; each service's
 * secrets are the fallback for keys not saved in the dashboard.
 */
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { corsHeaders, json } from '../_shared/http.ts';
import {
  agoraCheck, zoomCheck, type CheckResult, cloudflareCheckRequest, describeAnthropicCheck, describeCloudflareCheck, describeModelListCheck, describeResendCheck,
  geminiCheckRequest, isCheckable, missingForCheck, openaiCheckRequest, publicTokenCheck, resendCheckRequest,
} from '../_shared/integrations.ts';
import { describeRealtimeCheck, newSession, readRealtimeConfig } from '../_shared/realtime.ts';
import { describeTurnstileCheck, readTurnstileSecret, siteverifyRequest } from '../_shared/turnstile.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { describeTmdbCheck, readTmdbKey, tmdbRequest } from '../_shared/tmdb.ts';
import { BREVO_KEY_NAMES, checkBrevo } from '../_shared/brevo.ts';
import { checkOneSignal, ONESIGNAL_KEY_NAMES } from '../_shared/onesignal.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Sign in first.' }, 401, cors);
  const asAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  // api_keys_status() refuses anyone but the Super Admin.
  const { error: notAdmin } = await asAdmin.rpc('api_keys_status');
  if (notAdmin) return json({ error: 'Only the Super Admin can check connections.' }, 403, cors);

  let body: { service?: string };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  const service = body.service;
  // Brevo (newsletter) and OneSignal (push), Services builder 2026-11-16: checked by their own modules.
  if (service === 'brevo' || service === 'onesignal') {
    const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const keys = await keyReader(server, service === 'brevo' ? BREVO_KEY_NAMES : ONESIGNAL_KEY_NAMES, (name) => Deno.env.get(name));
    const result = service === 'brevo' ? await checkBrevo(fetch, keys) : await checkOneSignal(fetch, keys);
    const { data: status } = await server.rpc('record_integration_check', { service, ok: result.ok, message: result.message });
    return json({ result, status }, 200, cors);
  }
  if (!isCheckable(service)) return json({ error: 'Choose one of the services listed in Admin, API keys.' }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const keys = await keyReader(server, KEY_NAMES[service], (name) => Deno.env.get(name));

  let result: CheckResult = missingForCheck(service, keys) ?? { ok: false, message: '' };
  if (!result.message) {
    try {
      if (service === 'zoom') {
        result = zoomCheck(keys);
      } else if (service === 'posthog' || service === 'cloudflare_web_analytics') {
        result = publicTokenCheck(service, keys);
      } else if (service === 'turnstile') {
        const request = siteverifyRequest(readTurnstileSecret(keys)!, 'connection-check-token', null, crypto.randomUUID());
        const res = await fetch(request.url, request.init);
        result = describeTurnstileCheck(res.status, await res.json().catch(() => null));
      } else if (service === 'cloudflare_realtime') {
        const request = newSession(readRealtimeConfig(keys)!);
        const res = await fetch(request.url, request.init);
        result = describeRealtimeCheck(res.status, await res.json().catch(() => null));
      } else if (service === 'agora') {
        result = agoraCheck(keys);
      } else if (service === 'anthropic') {
        try {
          await new Anthropic({ apiKey: keys('ANTHROPIC_API_KEY')! }).models.list({ limit: 1 });
          result = describeAnthropicCheck({ ok: true });
        } catch (e) {
          result = describeAnthropicCheck({ ok: false, status: e instanceof Anthropic.APIError ? e.status : undefined });
        }
      } else if (service === 'openai' || service === 'gemini') {
        const request = (service === 'openai' ? openaiCheckRequest(keys) : geminiCheckRequest(keys))!;
        const res = await fetch(request.url, request.init);
        result = describeModelListCheck(service, res.status, await res.json().catch(() => null));
      } else if (service === 'tmdb') {
        const request = tmdbRequest(readTmdbKey(keys)!, '/configuration');
        const res = await fetch(request.url, request.init);
        result = describeTmdbCheck(res.status);
      } else if (service === 'cloudflare_stream') {
        const request = cloudflareCheckRequest(keys)!;
        const res = await fetch(request.url, request.init);
        result = describeCloudflareCheck(res.status, await res.json().catch(() => null), keys('CLOUDFLARE_STREAM_KEY_ID'));
      } else {
        const request = resendCheckRequest(keys)!;
        const res = await fetch(request.url, request.init);
        result = describeResendCheck(res.status, await res.json().catch(() => null), keys('EMAIL_FROM'));
      }
    } catch {
      result = { ok: false, message: 'The service couldn’t be reached. Try again.' };
    }
  }
  const { data: status } = await server.rpc('record_integration_check', { service, ok: result.ok, message: result.message });
  return json({ result, status }, 200, cors);
});
