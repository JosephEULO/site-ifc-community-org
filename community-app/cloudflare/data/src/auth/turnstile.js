// The "I'm human" check (Cloudflare Turnstile) for sign-in, with the same words and siteverify reading as
// _shared/turnstile.ts and the onboarding card's check in senders.js.

import { isChapterHost } from '../origins.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_NOT_CONNECTED = 'The “I’m human” check isn’t set up yet.';
export const HUMAN_CHECK_FIRST = 'Finish the quick “I’m human” check first.';
const DIDNT_PASS = 'The check didn’t pass. Let it run again, then try again.';
const COULDNT_CONFIRM = 'The check couldn’t be confirmed just now. Try again.';

const isTokenShape = (t) => typeof t === 'string' && t.length >= 10 && t.length <= 2048 && /^[A-Za-z0-9._:-]+$/.test(t);
const turnstileSecret = (env) => {
  const s = typeof env.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  return /^(0x|1x|2x|3x)[A-Za-z0-9_-]{16,120}$/.test(s) ? s : null;
};
const hostnamesOf = (...lists) => {
  const hosts = lists.flatMap((l) => String(l ?? '').split(',')).map((o) => { try { return new URL(o.trim()).hostname; } catch { return ''; } }).filter(Boolean);
  return hosts.length ? [...new Set([...hosts, 'localhost'])] : [];
};

/**
 * Checks a Turnstile token with Cloudflare. `actions` are the widget actions this check accepts (the app's sign-in and
 * join screens use "signin" and "signup"). Answers { ok: true } or { ok: false, status, message } with the words the
 * onboarding card's check uses.
 */
export async function verifyHuman(env, token, ip, actions) {
  const secret = turnstileSecret(env);
  if (!secret) return { ok: false, status: 503, message: TURNSTILE_NOT_CONNECTED };
  if (!isTokenShape(token)) return { ok: false, status: 400, message: HUMAN_CHECK_FIRST };
  const form = new URLSearchParams({ secret, response: token, idempotency_key: crypto.randomUUID() });
  if (ip) form.set('remoteip', ip);
  let res, b;
  try {
    res = await fetch(SITEVERIFY, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    b = (await res.json().catch(() => null)) ?? {};
  } catch {
    return { ok: false, status: 502, message: COULDNT_CONFIRM };
  }
  const codes = Array.isArray(b['error-codes']) ? b['error-codes'].map(String) : [];
  if (res.status !== 200) return { ok: false, status: 403, message: COULDNT_CONFIRM };
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) return { ok: false, status: 403, message: TURNSTILE_NOT_CONNECTED };
  if (b.success !== true) {
    return { ok: false, status: 403, message: codes.includes('timeout-or-duplicate') ? 'That check has expired. Let it run again, then try again.' : DIDNT_PASS };
  }
  if (typeof b.action === 'string' && b.action !== '' && !actions.includes(b.action)) return { ok: false, status: 403, message: DIDNT_PASS };
  const hostnames = hostnamesOf(env.ALLOWED_ORIGINS, env.APP_ORIGIN);
  if (hostnames.length && typeof b.hostname === 'string' && !hostnames.includes(b.hostname) && !(await isChapterHost(env, b.hostname))) {
    return { ok: false, status: 403, message: DIDNT_PASS };
  }
  return { ok: true };
}
