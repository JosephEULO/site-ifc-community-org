// Sign-in: an emailed six-digit code, or Google. No passwords.
import { anyone, member } from '../policies.js';
import { json, readJson, HttpError } from '../http.js';
import { keyedHash, randomToken, sixDigitCode, pkceChallenge } from '../auth/crypto.js';
import { authSecret, clientIp, takeRequest, tidy, signInProven, createSession, createHandoff, allowedRedirect, sendCodeEmail } from '../auth/accounts.js';
import { sha256Hex } from '../actor.js';

const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const CODE_MINUTES = 10, CODE_TRIES = 5;
const LIMITS = { codesPerEmailHour: 5, codesPerIpHour: 10, verifiesPerIpHour: 30, googlePerIpHour: 30 };
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

function dailyCodeCap(env) { return Number(env.EMAIL_CODES_PER_DAY || 200); } // leaves room in Brevo's free 300 a day

async function startEmail({ env, request }) {
  const secret = authSecret(env);
  const email = String((await readJson(request)).email ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return json({ result: 'invalid', field: 'email' }, 400);
  await tidy(env);
  const ip = await keyedHash(secret, 'ip', clientIp(request));
  if (!(await takeRequest(env, 'code_ip', ip, LIMITS.codesPerIpHour))) return json({ result: 'slow_down' }, 429);
  if (!(await takeRequest(env, 'code_email', await keyedHash(secret, 'email', email), LIMITS.codesPerEmailHour))) return json({ result: 'slow_down' }, 429);
  const today = await env.DB.prepare('select count(*) as n from email_codes where created_at > ?1').bind(iso(-86400e3)).first();
  if (today.n >= dailyCodeCap(env)) return json({ result: 'busy' }, 503);

  const code = sixDigitCode();
  await env.DB.batch([
    // A new code replaces any earlier one for this address.
    env.DB.prepare('update email_codes set expires_at = ?2 where email = ?1 and used_at is null and expires_at > ?2').bind(email, iso()),
    env.DB.prepare('insert into email_codes (email, code_hash, expires_at) values (?1, ?2, ?3)')
      .bind(email, await keyedHash(secret, 'code', email, code), iso(CODE_MINUTES * 60e3)),
  ]);
  await sendCodeEmail(env, email, code);
  // Same answer whether or not the address belongs to a member.
  return json({ result: 'sent' });
}

async function verifyEmail({ env, request }) {
  const secret = authSecret(env);
  const b = await readJson(request);
  const email = String(b.email ?? '').trim().toLowerCase();
  const code = String(b.code ?? '').replace(/\s+/g, '');
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) return json({ result: 'invalid' }, 400);
  if (!(await takeRequest(env, 'verify_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.verifiesPerIpHour))) return json({ result: 'slow_down' }, 429);

  // One atomic statement: counts the try on the newest live code and uses it only if it matches.
  const now = iso();
  const row = await env.DB.prepare(
    `update email_codes set attempts = attempts + 1,
       used_at = case when code_hash = ?2 then ?3 else null end
     where id = (select id from email_codes where email = ?1 and used_at is null and expires_at > ?3 and attempts < ?4
                 order by id desc limit 1)
     returning used_at, attempts`
  ).bind(email, await keyedHash(secret, 'code', email, code), now, CODE_TRIES).first();
  if (!row) return json({ result: 'expired' }, 400); // no live code: ask for a new one
  if (!row.used_at) return json({ result: 'wrong_code', triesLeft: Math.max(0, CODE_TRIES - row.attempts) }, 400);

  const { profileId, isNew } = await signInProven(env, { provider: 'email', subject: email, email });
  const session = await createSession(env, profileId);
  return json({ result: 'ok', ...session, isNew });
}

async function startGoogle({ env, request, url }) {
  const secret = authSecret(env);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.AUTH_CALLBACK_URL) throw new HttpError(503, 'google_not_set_up');
  const redirectTo = allowedRedirect(env, url.searchParams.get('redirect_to') || '');
  if (!redirectTo) return json({ error: 'bad_redirect' }, 400);
  if (!(await takeRequest(env, 'google_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.googlePerIpHour))) return json({ result: 'slow_down' }, 429);
  const state = randomToken(24), verifier = randomToken(48), nonce = randomToken(24);
  await env.DB.prepare('insert into oauth_states (state_hash, verifier, nonce, redirect_to, expires_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(await keyedHash(secret, 'state', state), verifier, nonce, redirectTo, iso(10 * 60e3)).run();
  const g = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  g.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.AUTH_CALLBACK_URL, response_type: 'code',
    scope: 'openid email profile', state, nonce, code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return Response.redirect(g.toString(), 302);
}

function decodeJwtPayload(jwt) {
  const part = String(jwt).split('.')[1];
  if (!part) throw new Error('bad token');
  return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
}

async function googleCallback({ env, url }) {
  const secret = authSecret(env);
  const state = url.searchParams.get('state') || '';
  // Single use: the row is deleted as it is read.
  const st = await env.DB.prepare('delete from oauth_states where state_hash = ?1 and expires_at > ?2 returning verifier, nonce, redirect_to')
    .bind(await keyedHash(secret, 'state', state), iso()).first();
  if (!st) return new Response('This sign-in link has expired. Please go back and try again.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const back = (frag) => Response.redirect(st.redirect_to + '#' + frag, 302);
  const code = url.searchParams.get('code');
  if (!code) return back('ifc_error=google_cancelled');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.AUTH_CALLBACK_URL, grant_type: 'authorization_code', code_verifier: st.verifier }),
  });
  if (!res.ok) return back('ifc_error=google_failed');
  let claims;
  try { claims = decodeJwtPayload((await res.json()).id_token); } catch { return back('ifc_error=google_failed'); }
  // The ID token came straight from Google's token address over TLS, so its claims are checked, not its signature
  // (OpenID Connect Core 3.1.3.7). Every claim that matters is checked.
  const okIssuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (!okIssuer || claims.aud !== env.GOOGLE_CLIENT_ID || !(claims.exp * 1000 > Date.now()) || claims.nonce !== st.nonce
      || !claims.sub || !claims.email || claims.email_verified !== true) {
    return back('ifc_error=google_unverified');
  }
  try {
    const { profileId, isNew } = await signInProven(env, { provider: 'google', subject: String(claims.sub), email: String(claims.email), name: claims.name });
    return back('ifc_handoff=' + (await createHandoff(env, profileId, isNew)));
  } catch (e) {
    if (e instanceof HttpError && e.code === 'join_closed') return back('ifc_error=join_closed');
    throw e;
  }
}

async function exchange({ env, request }) {
  const secret = authSecret(env);
  const code = String((await readJson(request)).code ?? '');
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code)) return json({ result: 'invalid' }, 400);
  const h = await env.DB.prepare('delete from auth_handoffs where code_hash = ?1 and expires_at > ?2 returning profile_id, is_new')
    .bind(await keyedHash(secret, 'handoff', code), iso()).first();
  if (!h) return json({ result: 'expired' }, 400);
  return json({ result: 'ok', ...(await createSession(env, h.profile_id)), isNew: h.is_new === 1 });
}

async function signOut({ env, request }) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  await env.DB.prepare('delete from sessions where token_hash = ?1').bind(await sha256Hex(token)).run();
  return json({ ok: true });
}

async function signOutEverywhere({ env, actor }) {
  await env.DB.prepare('delete from sessions where profile_id = ?1').bind(actor.id).run();
  return json({ ok: true });
}

export const authRoutes = [
  { method: 'POST', path: '/auth/email/start', module: 'auth', allow: anyone, handler: startEmail },
  { method: 'POST', path: '/auth/email/verify', module: 'auth', allow: anyone, handler: verifyEmail },
  { method: 'GET', path: '/auth/google/start', module: 'auth', allow: anyone, handler: startGoogle },
  { method: 'GET', path: '/auth/google/callback', module: 'auth', allow: anyone, handler: googleCallback },
  { method: 'POST', path: '/auth/exchange', module: 'auth', allow: anyone, handler: exchange },
  { method: 'POST', path: '/auth/sign-out', module: 'auth', allow: member, handler: signOut },
  { method: 'POST', path: '/auth/sign-out-everywhere', module: 'auth', allow: member, handler: signOutEverywhere },
];
