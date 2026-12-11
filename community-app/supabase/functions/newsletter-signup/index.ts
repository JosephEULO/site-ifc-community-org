/**
 * newsletter-signup (server function; runs on the Cloudflare functions Worker like the others). The visitors' sign-up
 * box (file 56, 20261117530000_newsletter_public_signup.sql): no account needed. POST { email, token } from the site.
 *   1. Closed unless the Newsletter and its "sign-up for visitors" switch are both on.
 *   2. While Turnstile is on, the box's "I'm human" token is checked with Cloudflare (action "newsletter").
 *   3. public.newsletter_signup_request applies the limits (by IP and by address) and, when there's something to send,
 *      gives a one-time token; this emails the confirm link through Brevo. Only confirmed addresses get the newsletter.
 * The answer is the same whether or not the address is already on the list.
 * Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_ORIGIN; keys from Admin, API keys (Brevo, Turnstile).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { BREVO_KEY_NAMES, readBrevoConfig, renderConfirmEmail, sendBrevoEmail } from '../_shared/brevo.ts';
import { confirmWords } from '../_shared/newsletterWords.ts';
import { corsHeaders, json } from '../_shared/http.ts';
import { KEY_NAMES, keyReader } from '../_shared/keys.ts';
import { confirmLink, evenOutDelay, looksLikeEmail, SIGNUP_CLOSED, SIGNUP_INVALID, signupAnswer } from '../_shared/newsletterSignup.ts';
import { appHostnames, isTokenShape, NEWSLETTER_ACTION, readSiteverify, readTurnstileSecret, siteverifyRequest, TURNSTILE_NOT_CONNECTED } from '../_shared/turnstile.ts';

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), Deno.env.get('APP_ORIGIN'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, cors);

  let body: { email?: unknown; token?: unknown; lang?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'That request can’t be read.' }, 400, cors); }
  if (!looksLikeEmail(body.email)) return json({ error: SIGNUP_INVALID }, 400, cors);

  const server = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: config } = await server.rpc('newsletter_signup_config');
  const c = (config ?? {}) as { available?: boolean; humanCheck?: boolean };
  if (!c.available) return json({ error: SIGNUP_CLOSED }, 404, cors);

  // Cloudflare sets this and a visitor can't; any other header could be made up, so none is used.
  const ip = req.headers.get('CF-Connecting-IP')?.trim() || null;
  if (c.humanCheck) {
    const secret = readTurnstileSecret(await keyReader(server, KEY_NAMES.turnstile, (name) => Deno.env.get(name)));
    if (!secret) return json({ error: TURNSTILE_NOT_CONNECTED }, 503, cors);
    if (!isTokenShape(body.token)) return json({ error: 'Finish the quick “I’m human” check first.' }, 400, cors);
    const request = siteverifyRequest(secret, body.token, ip, crypto.randomUUID());
    try {
      const res = await fetch(request.url, request.init);
      const outcome = readSiteverify(res.status, await res.json().catch(() => null), { action: NEWSLETTER_ACTION, hostnames: appHostnames(Deno.env.get('APP_ORIGIN')) });
      if (!outcome.ok) return json({ error: outcome.message }, 403, cors);
    } catch {
      return json({ error: 'The check couldn’t be confirmed just now. Try again.' }, 502, cors);
    }
  }

  const { data, error } = await server.rpc('newsletter_signup_request', { address: body.email, ip });
  if (error) return json({ error: 'That didn’t work. Try again.' }, 500, cors);
  const r = (data ?? {}) as { result?: string; email?: string; token?: string };
  if (r.result === 'send' && r.email && r.token) {
    // The language the site showed them (file 60): their confirm email and newsletters come in it. English otherwise.
    const { words, lang } = confirmWords(typeof body.lang === 'string' ? body.lang : null);
    await server.from('newsletter_subscribers').update({ lang }).eq('email', r.email.toLowerCase());
    const cfg = readBrevoConfig(await keyReader(server, BREVO_KEY_NAMES, (n) => Deno.env.get(n)));
    if (cfg) {
      const sent = await sendBrevoEmail(fetch, cfg, { email: r.email }, renderConfirmEmail(confirmLink(Deno.env.get('APP_ORIGIN'), r.token), words, lang), null);
      if (sent.outcome === 'sent') await server.rpc('newsletter_count_sent');
      else console.error(`newsletter-signup: the confirm email wasn't sent. ${sent.error}`);
    }
  } else if (r.result === 'ok') {
    await new Promise((done) => setTimeout(done, evenOutDelay()));
  }
  const answer = signupAnswer(r.result);
  return json(answer.body, answer.status, cors);
});
