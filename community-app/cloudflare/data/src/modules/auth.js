// Sign-in and registration: an emailed six-digit code, Google or Facebook. No passwords.
// Joining (the Join page only, after its Terms box) makes a plain member account (if the open_join switch is on); every other level or approval
// (Lab, moderator, Super Admin) stays exactly as before: only an admin grants it.
import { SuspendedError, suspendedFragment } from './memberActions.js';
import { anyone, member } from '../policies.js';
import { json, readJson, HttpError } from '../http.js';
import { keyedHash, randomToken, sixDigitCode, pkceChallenge } from '../auth/crypto.js';
import { authSecret, clientIp, takeRequest, tidy, signInProven, createSession, createHandoff, allowedRedirectFor, joinIntent, sendCodeEmail, isMemberEmail, MEMBER_EMAIL_SQL,
  takeLinkTicket, bindLinkToState, takeLinkState, linkIdentity } from '../auth/accounts.js';
import { verifyHuman } from '../auth/turnstile.js';
import { serviceModuleOn } from './services.js';
import { moduleOn } from '../modules.js';
import { inviteOnlyGoesBack, refusedFragment } from './signinFrontSite.js';
import { sha256Hex } from '../actor.js';

const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const CODE_MINUTES = 10, CODE_TRIES = 5;
const LIMITS = { codesPerEmailHour: 5, codesPerEmailDay: 10, codesPerIpHour: 10, verifiesPerIpHour: 30, wrongTriesPerEmailDay: 20, oauthPerIpHour: 30 };
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

// The site-wide daily cap on codes to addresses that aren't members yet. Leaves room in Brevo's free 300 a day; codes to
// members' own addresses don't count against it and are never refused by it (each address has its own daily cap).
function dailyCodeCap(env) { return Number(env.EMAIL_CODES_PER_DAY || 200); }

async function startEmail({ env, request }) {
  const secret = authSecret(env);
  const body = await readJson(request);
  const email = String(body.email ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return json({ result: 'invalid', field: 'email' }, 400);
  // Demo and AI accounts moved from Supabase have addresses ending in .invalid: nobody can sign in as them.
  if (email.endsWith('.invalid')) return json({ result: 'sent' });
  await tidy(env);
  const ip = await keyedHash(secret, 'ip', clientIp(request));
  if (!(await takeRequest(env, 'code_ip', ip, LIMITS.codesPerIpHour))) return json({ result: 'slow_down' }, 429);
  const member = await isMemberEmail(env, email);

  // While the "I'm human" check (Turnstile) is on, an address that isn't a member's yet needs a passed check (the app's
  // sign-in and join screens make the token with action "signin" or "signup"). A member's address still gets its code
  // without one, but the answer is the same refusal, so the answer never says whether an address is a member's.
  let human = { ok: true };
  if (await serviceModuleOn(env, 'turnstile')) {
    human = await verifyHuman(env, body.token, request.headers.get('cf-connecting-ip'), ['signin', 'signup']);
  }
  const notHuman = () => json({ result: 'human_check', error: human.message }, human.status);
  if (!human.ok && !member) return notHuman();

  // Each address: 5 codes an hour and 10 a day, from any connection.
  if (!(await takeRequest(env, 'code_email', await keyedHash(secret, 'email', email), LIMITS.codesPerEmailHour, LIMITS.codesPerEmailDay))) {
    return human.ok ? json({ result: 'slow_down' }, 429) : notHuman();
  }
  if (!member) {
    const today = await env.DB.prepare(`select count(*) as n from email_codes c where c.created_at > ?1 and not ${MEMBER_EMAIL_SQL('c.email')}`)
      .bind(iso(-86400e3)).first();
    if (today.n >= dailyCodeCap(env)) return json({ result: 'busy' }, 503);
  }

  const code = sixDigitCode();
  await env.DB.batch([
    // A new code replaces any earlier one for this address.
    env.DB.prepare('update email_codes set expires_at = ?2 where email = ?1 and used_at is null and expires_at > ?2').bind(email, iso()),
    env.DB.prepare('insert into email_codes (email, code_hash, expires_at) values (?1, ?2, ?3)')
      .bind(email, await keyedHash(secret, 'code', email, code), iso(CODE_MINUTES * 60e3)),
  ]);
  await sendCodeEmail(env, email, code);
  // Same answer whether or not the address belongs to a member.
  return human.ok ? json({ result: 'sent' }) : notHuman();
}

// Checks an emailed code and uses it up. Returns { used } (the code's row) when it is right, or { refused } to send back. Used by the emailed
// code sign-in and by the Facebook email fallback, so both have the same limits.
async function checkEmailCode(env, request, email, code) {
  const secret = authSecret(env);
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) return { refused: json({ result: 'invalid' }, 400) };
  if (email.endsWith('.invalid')) return { refused: json({ result: 'expired' }, 400) };
  if (!(await takeRequest(env, 'verify_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.verifiesPerIpHour))) return { refused: json({ result: 'slow_down' }, 429) };

  // Each address: 20 wrong tries a day across all its codes, from any connection (codes are kept for a day).
  const dayAgo = iso(-86400e3);
  const wrongToday = `(select coalesce(sum(attempts), 0) - count(used_at) from email_codes where email = ?1 and created_at > ?5)`;
  const wrong = await env.DB.prepare(`select ${wrongToday} as n`).bind(email, null, null, null, dayAgo).first('n');
  if (wrong >= LIMITS.wrongTriesPerEmailDay) return { refused: json({ result: 'slow_down' }, 429) };

  // One atomic statement: counts the try on the newest live code and uses it only if it matches (and only while the
  // address is still under its daily wrong tries).
  const now = iso();
  const row = await env.DB.prepare(
    `update email_codes set attempts = attempts + 1,
       used_at = case when code_hash = ?2 then ?3 else null end
     where id = (select id from email_codes where email = ?1 and used_at is null and expires_at > ?3 and attempts < ?4
                 and ${wrongToday} < ?6 order by id desc limit 1)
     returning id, used_at, attempts`
  ).bind(email, await keyedHash(secret, 'code', email, code), now, CODE_TRIES, dayAgo, LIMITS.wrongTriesPerEmailDay).first();
  if (!row) return { refused: json({ result: 'expired' }, 400) }; // no live code: ask for a new one
  if (!row.used_at) return { refused: json({ result: 'wrong_code', triesLeft: Math.max(0, CODE_TRIES - row.attempts) }, 400) };
  return { used: row };
}

async function verifyEmail({ env, request }) {
  const b = await readJson(request);
  const email = String(b.email ?? '').trim().toLowerCase();
  const { refused, used } = await checkEmailCode(env, request, email, String(b.code ?? '').replace(/\s+/g, ''));
  if (refused) return refused;

  // A name typed on Join is used only when this code makes a new account. Only Join makes one (join: true, sent once its
  // Terms box is ticked). From the Sign in page an address with no account gets 'no_account', and only now, after the
  // code proved the person owns the address, so the answer tells nobody else whether an address is a member's.
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : undefined;
  let proven;
  try {
    proven = await signInProven(env, { provider: 'email', subject: email, email, name, mayCreate: b.join === true });
  } catch (e) {
    if (e instanceof SuspendedError) return json({ result: e.code, reason: e.reason, until: e.until }, 403);
    // Going to the main site instead (signinFrontSite.js), from Sign in or Join: the code stays used.
    if (e instanceof HttpError && e.reason) return json({ result: e.code, reason: e.reason }, e.status);
    if (!(e instanceof HttpError && e.code === 'no_account')) throw e;
    // The same code stays usable on Join for the rest of its 10 minutes, so joining needs no second email.
    await env.DB.prepare('update email_codes set used_at = null where id = ?1 and used_at = ?2').bind(used.id, used.used_at).run();
    return json({ result: 'no_account' }, 404);
  }
  const session = await createSession(env, proven.profileId);
  return json({ result: 'ok', ...session, isNew: proven.isNew });
}

// Login CSRF guard: /start gives the browser a short-lived cookie holding a random value, and the state is stored under a
// keyed hash of the state together with that value. /callback finds the state only with the same cookie, so a callback
// link opened in any other browser (say, one an attacker sends) finds nothing. The cookie is cleared at /callback.
const BROWSER_COOKIE = (provider) => `__Host-ifc_oauth_${provider}`;
const STATE_MINUTES = 10;
const cookieLine = (provider, value, maxAge) =>
  `${BROWSER_COOKIE(provider)}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
function browserValue(request, provider) {
  const name = BROWSER_COOKIE(provider);
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) { const val = v.join('='); return /^[A-Za-z0-9_-]{40,64}$/.test(val) ? val : null; }
  }
  return null;
}
const redirectSetting = (location, cookie) => new Response(null, { status: 302, headers: { Location: location, 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } });
const stateHash = (secret, provider, state, browser) => keyedHash(secret, 'state', provider, state, browser);

async function startGoogle({ env, request, url }) {
  const secret = authSecret(env);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.AUTH_CALLBACK_URL) throw new HttpError(503, 'google_not_set_up');
  const redirectTo = await allowedRedirectFor(env, url.searchParams.get('redirect_to') || '');
  if (!redirectTo) return json({ error: 'bad_redirect' }, 400);
  if (!(await takeRequest(env, 'google_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.oauthPerIpHour))) return json({ result: 'slow_down' }, 429);
  const linkTo = await linkFromStart(env, 'google', url);
  if (linkTo === false) return linkExpired(redirectTo);
  const state = randomToken(24), verifier = randomToken(48), nonce = randomToken(24), browser = randomToken(32);
  await env.DB.prepare('insert into oauth_states (state_hash, verifier, nonce, redirect_to, expires_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(await stateHash(secret, 'google', state, browser), verifier, nonce, redirectTo, iso(STATE_MINUTES * 60e3)).run();
  if (linkTo) await bindLinkToState(env, 'google', state, linkTo, STATE_MINUTES * 60);
  const g = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  g.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.AUTH_CALLBACK_URL, response_type: 'code',
    scope: 'openid email profile', state, nonce, code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return redirectSetting(g.toString(), cookieLine('google', browser, STATE_MINUTES * 60));
}

function decodeJwtPayload(jwt) {
  const part = String(jwt).split('.')[1];
  if (!part) throw new Error('bad token');
  return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
}

const expiredPage = (provider) => new Response('This sign-in link has expired. Please go back and try again.',
  { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Set-Cookie': cookieLine(provider, '', 0), 'Cache-Control': 'no-store' } });

// Single use: the row is deleted as it is read. The state only works for the provider that made it, and only in the
// browser that started it (its cookie).
async function takeState(env, secret, provider, state, request) {
  const browser = browserValue(request, provider);
  if (!browser) return null;
  const st = await env.DB.prepare('delete from oauth_states where state_hash = ?1 and expires_at > ?2 returning verifier, nonce, redirect_to')
    .bind(await stateHash(secret, provider, state, browser), iso()).first();
  // Connecting from Settings: the member this sign-in was started for (see linkFromStart), read once.
  if (st) st.linkTo = await takeLinkState(env, provider, state);
  return st;
}

/**
 * A start address with ?link=<ticket> comes from Settings > Sign-in methods. Answers the member the ticket was made for,
 * null when there is no ticket (a plain sign-in), or false when the ticket is unknown, used or expired.
 */
export async function linkFromStart(env, provider, url) {
  const ticket = url.searchParams.get('link');
  if (ticket === null) return null;
  return (await takeLinkTicket(env, provider, ticket)) ?? false;
}
export const linkExpired = (redirectTo) => new Response(null, { status: 302, headers: { Location: redirectTo + '#ifc_error=link_expired', 'Cache-Control': 'no-store' } });

/** Settings > Sign-in methods: the proven identity joins the member who started it, or the reason it can't. */
export async function finishLink(env, back, provider, who, profileId) {
  // Switched off between the start and the callback: nothing is connected.
  if (!(await moduleOn(env, 'signin_linking'))) return back('ifc_error=linking_off');
  try {
    await linkIdentity(env, { provider, subject: who.subject, email: who.email, profileId });
    return back('ifc_linked=' + provider);
  } catch (e) {
    if (e instanceof HttpError && ['linked_elsewhere', 'already_connected', 'account_paused'].includes(e.code)) return back('ifc_error=' + e.code);
    throw e;
  }
}
const backTo = (provider, st) => (frag) => redirectSetting(st.redirect_to + '#' + frag, cookieLine(provider, '', 0));

// From Sign in (no join=1, see joinIntent) an unknown account comes back as ifc_error=no_account, nothing made.
async function finishOAuth(env, back, provider, who, st) {
  if (st?.linkTo) return finishLink(env, back, provider, who, st.linkTo);
  try {
    const { profileId, isNew } = await signInProven(env, { provider, ...who, mayCreate: joinIntent(st?.redirect_to) });
    return back('ifc_handoff=' + (await createHandoff(env, profileId, isNew)));
  } catch (e) {
    if (e instanceof SuspendedError) return back(suspendedFragment(e));
    if (e instanceof HttpError && (e.code === 'join_closed' || e.code === 'account_paused' || e.code === 'no_account' || inviteOnlyGoesBack(e))) return back(refusedFragment(e));
    throw e;
  }
}

async function googleCallback({ env, url, request }) {
  const secret = authSecret(env);
  const st = await takeState(env, secret, 'google', url.searchParams.get('state') || '', request);
  if (!st) return expiredPage('google');
  const back = backTo('google', st);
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
  return finishOAuth(env, back, 'google', { subject: String(claims.sub), email: String(claims.email), name: claims.name }, st);
}

// Facebook Login (manual web flow with PKCE). Graph API calls use the app's default version unless
// FACEBOOK_GRAPH_VERSION (for example "v24.0") is set, so nothing breaks when Facebook retires an old version.
function fbBase(env, host) {
  const v = /^v\d+\.\d+$/.test(env.FACEBOOK_GRAPH_VERSION || '') ? '/' + env.FACEBOOK_GRAPH_VERSION : '';
  return `https://${host}${v}`;
}
const fbCallbackUrl = (env) => env.FACEBOOK_CALLBACK_URL || String(env.AUTH_CALLBACK_URL || '').replace(/\/auth\/google\/callback$/, '/auth/facebook/callback');

/** One line in the Workers logs about a Facebook sign-in that stopped: no tokens, ids or email addresses. */
const fbLog = (step, detail) => console.log(JSON.stringify({ where: 'facebook_signin', step, ...detail }));
/** Facebook's own error words (type, code, message), never a token. */
const fbError = (body) => (body && typeof body.error === 'object' ? { type: body.error.type, code: body.error.code, message: String(body.error.message || '').slice(0, 200) } : null);

async function startFacebook({ env, request, url }) {
  const secret = authSecret(env);
  if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET || !fbCallbackUrl(env)) throw new HttpError(503, 'facebook_not_set_up');
  const redirectTo = await allowedRedirectFor(env, url.searchParams.get('redirect_to') || '');
  if (!redirectTo) return json({ error: 'bad_redirect' }, 400);
  if (!(await takeRequest(env, 'facebook_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.oauthPerIpHour))) return json({ result: 'slow_down' }, 429);
  const linkTo = await linkFromStart(env, 'facebook', url);
  if (linkTo === false) return linkExpired(redirectTo);
  const state = randomToken(24), verifier = randomToken(48), browser = randomToken(32);
  await env.DB.prepare('insert into oauth_states (state_hash, verifier, nonce, redirect_to, expires_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(await stateHash(secret, 'facebook', state, browser), verifier, '-', redirectTo, iso(STATE_MINUTES * 60e3)).run();
  if (linkTo) await bindLinkToState(env, 'facebook', state, linkTo, STATE_MINUTES * 60);
  const f = new URL(fbBase(env, 'www.facebook.com') + '/dialog/oauth');
  f.search = new URLSearchParams({
    client_id: env.FACEBOOK_APP_ID, redirect_uri: fbCallbackUrl(env), response_type: 'code', scope: 'email,public_profile',
    // rerequest: if the email was turned off for this app before, Facebook asks for it again instead of skipping it.
    auth_type: 'rerequest', state, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256',
  }).toString();
  return redirectSetting(f.toString(), cookieLine('facebook', browser, STATE_MINUTES * 60));
}

async function facebookCallback({ env, url, request }) {
  const secret = authSecret(env);
  const st = await takeState(env, secret, 'facebook', url.searchParams.get('state') || '', request);
  if (!st) return expiredPage('facebook');
  const back = backTo('facebook', st);
  const code = url.searchParams.get('code');
  if (!code) return back('ifc_error=facebook_cancelled');

  const tokenUrl = new URL(fbBase(env, 'graph.facebook.com') + '/oauth/access_token');
  tokenUrl.search = new URLSearchParams({ client_id: env.FACEBOOK_APP_ID, client_secret: env.FACEBOOK_APP_SECRET,
    redirect_uri: fbCallbackUrl(env), code, code_verifier: st.verifier }).toString();
  const tr = await fetch(tokenUrl.toString());
  const tj = await tr.json().catch(() => ({}));
  if (!tr.ok || !tj.access_token) { fbLog('token_failed', { status: tr.status, error: fbError(tj) }); return back('ifc_error=facebook_failed'); }
  const accessToken = tj.access_token;
  const proof = await keyedHash(env.FACEBOOK_APP_SECRET, accessToken);
  // The token and proof go in the query as Facebook expects; the field list is written with plain commas.
  const graph = (path, extra = '') => fetch(`${fbBase(env, 'graph.facebook.com')}${path}?${extra}access_token=${encodeURIComponent(accessToken)}&appsecret_proof=${proof}`);

  // appsecret_proof proves the call comes from this app's server (Facebook's recommended setting).
  const mr = await graph('/me', 'fields=id,name,email&');
  const me = await mr.json().catch(() => ({}));
  if (!mr.ok || !me.id) { fbLog('profile_failed', { status: mr.status, error: fbError(me) }); return back('ifc_error=facebook_failed'); }
  // Facebook only gives a confirmed email, and none at all if the person declined it or has none.
  // An account needs one (sign-in codes, invites, matching the same person across ways in).
  if (!me.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(me.email)) {
    // Connecting from Settings needs no email: the member is already known, and the account keeps its own address.
    if (st.linkTo) return finishLink(env, back, 'facebook', { subject: String(me.id), email: null }, st.linkTo);
    // Say which: the email permission was turned off, or Facebook didn't share an email for this account.
    const pr = await graph('/me/permissions');
    const perms = await pr.json().catch(() => ({}));
    const email = (Array.isArray(perms.data) ? perms.data : []).find((x) => x?.permission === 'email');
    // Names of what came back and the permission's status only, never the values (Workers logs).
    fbLog('no_email', { fields: Object.keys(me).filter((k) => k !== 'id').sort(), emailPermission: email?.status ?? (pr.ok ? 'not_listed' : 'unknown'),
      graphVersion: env.FACEBOOK_GRAPH_VERSION || 'app default' });
    const declined = email && email.status !== 'granted';
    // Facebook email fallback (switch facebook_email_fallback, off by default): Facebook sometimes keeps back an email
    // even with the permission granted. Then the person types their email and proves it with the emailed code.
    if (!declined && (await fallbackOn(env))) return facebookNoEmail(env, back, String(me.id), me.name, st);
    return back(declined ? 'ifc_error=facebook_email_declined' : 'ifc_error=facebook_email_not_shared');
  }
  return finishOAuth(env, back, 'facebook', { subject: String(me.id), email: String(me.email), name: me.name }, st);
}

// Facebook email fallback ---------------------------------------------------------------------------------------------

const PENDING_MINUTES = 15;
/** Its own switch, and a missing row reads as OFF, so a new database starts closed. */
async function fallbackOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'facebook_email_fallback'").first();
  return row?.enabled === 1;
}
// The waiting code works only in the browser that signed in with Facebook: a cookie on the data service's own address
// holds a random value, and the stored hash covers the code and that value. A link to the "one more step" screen sent to
// someone else (phishing) finds nothing there, so nobody can attach their Facebook login to another person's account.
// SameSite=Lax: the community site and the data service share a registrable domain, so its fetch with
// credentials: 'include' carries the cookie.
const PENDING_COOKIE = '__Host-ifc_fb_pending';
const pendingCookie = (value, maxAge) => `${PENDING_COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
function pendingBrowser(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === PENDING_COOKIE) { const val = v.join('='); return /^[A-Za-z0-9_-]{40,64}$/.test(val) ? val : null; }
  }
  return null;
}
const pendingHash = (env, token, browser) => keyedHash(authSecret(env), 'fb_pending', token, browser);

/**
 * Facebook said who the person is but kept their email back. A Facebook login already linked to an account (by an
 * earlier sign-in that had an email, or by this fallback) signs straight in. Otherwise nothing is made yet: the Facebook
 * id and name wait for 15 minutes under a single-use code, and the app asks for an email.
 */
async function facebookNoEmail(env, back, subject, name, st) {
  const linked = await env.DB.prepare(`select p.email from auth_identities i join profiles p on p.id = i.profile_id
    where i.provider = 'facebook' and i.subject = ?1`).bind(subject).first();
  if (linked?.email) return finishOAuth(env, back, 'facebook', { subject, email: linked.email, name }, st);
  // The waiting code's first letter says where Facebook was started: J from Join (may make an account), S from Sign in.
  // The stored hash covers the whole code, so the letter can't be changed without losing the waiting sign-in.
  const token = (joinIntent(st.redirect_to) ? 'J' : 'S') + randomToken(32), browser = randomToken(32);
  await env.DB.prepare('insert into facebook_pending (token_hash, subject, name, expires_at) values (?1, ?2, ?3, ?4)')
    .bind(await pendingHash(env, token, browser), subject, typeof name === 'string' ? name.slice(0, 80) : null, iso(PENDING_MINUTES * 60e3)).run();
  fbLog('asked_for_email', {});
  const res = back('ifc_fb_email=' + token);
  res.headers.append('Set-Cookie', pendingCookie(browser, PENDING_MINUTES * 60));
  return res;
}

const pendingToken = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(v) ? v : null);

/** Is this Facebook sign-in still waiting for an email? Answers only yes or no (and the first name, for the screen). */
async function facebookEmailPending({ env, request }) {
  if (!(await fallbackOn(env))) return json({ result: 'expired' }, 400);
  const token = pendingToken((await readJson(request)).pending), browser = pendingBrowser(request);
  if (!token || !browser) return json({ result: 'expired' }, 400);
  const row = await env.DB.prepare('select name from facebook_pending where token_hash = ?1 and expires_at > ?2').bind(await pendingHash(env, token, browser), iso()).first();
  return row ? json({ result: 'ok', firstName: String(row.name || '').split(' ')[0] || null }) : json({ result: 'expired' }, 400);
}

/**
 * The person typed their email, asked for a code with POST /auth/email/start as usual, and sends the code here. Only
 * a right code links the Facebook login: to the account with that email if there is one, otherwise to a new member.
 */
async function facebookEmailFinish({ env, request }) {
  if (!(await fallbackOn(env))) return json({ result: 'expired' }, 400);
  const b = await readJson(request);
  const token = pendingToken(b.pending), browser = pendingBrowser(request);
  if (!token || !browser) return json({ result: 'expired' }, 400);
  const hash = await pendingHash(env, token, browser);
  const live = await env.DB.prepare('select 1 as yes from facebook_pending where token_hash = ?1 and expires_at > ?2').bind(hash, iso()).first('yes');
  if (!live) return json({ result: 'expired' }, 400);
  const email = String(b.email ?? '').trim().toLowerCase();
  const { refused } = await checkEmailCode(env, request, email, String(b.code ?? '').replace(/\s+/g, ''));
  if (refused) return refused;
  // Single use: taken only once the code is right, so a wrong code can be retried within the code's own limits.
  const p = await env.DB.prepare('delete from facebook_pending where token_hash = ?1 and expires_at > ?2 returning subject, name').bind(hash, iso()).first();
  if (!p) return json({ result: 'expired' }, 400);
  try {
    // Only a Facebook sign-in started on Join (J) may make an account; from Sign in an unknown email gets no_account.
    const { profileId, isNew } = await signInProven(env, { provider: 'facebook', subject: p.subject, email, name: p.name || undefined, mayCreate: token[0] === 'J' });
    return json({ result: 'ok', ...(await createSession(env, profileId)), isNew }, 200, { 'Set-Cookie': pendingCookie('', 0) });
  } catch (e) {
    if (e instanceof HttpError && (e.code === 'no_account' || inviteOnlyGoesBack(e))) return json({ result: e.code, ...(e.reason ? { reason: e.reason } : {}) }, e.status, { 'Set-Cookie': pendingCookie('', 0) });
    if (e instanceof SuspendedError) return json({ result: e.code, reason: e.reason, until: e.until }, 403, { 'Set-Cookie': pendingCookie('', 0) });
    if (e instanceof HttpError && (e.code === 'join_closed' || e.code === 'account_paused')) return json({ result: e.code }, 403, { 'Set-Cookie': pendingCookie('', 0) });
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
  { method: 'GET', path: '/auth/facebook/start', module: 'auth', allow: anyone, handler: startFacebook },
  { method: 'GET', path: '/auth/facebook/callback', module: 'auth', allow: anyone, handler: facebookCallback },
  { method: 'POST', path: '/auth/facebook/email/pending', module: 'facebook_email_fallback', allow: anyone, handler: facebookEmailPending },
  { method: 'POST', path: '/auth/facebook/email/finish', module: 'facebook_email_fallback', allow: anyone, handler: facebookEmailFinish },
  { method: 'POST', path: '/auth/exchange', module: 'auth', allow: anyone, handler: exchange },
  { method: 'POST', path: '/auth/sign-out', module: 'auth', allow: member, handler: signOut },
  { method: 'POST', path: '/auth/sign-out-everywhere', module: 'auth', allow: member, handler: signOutEverywhere },
];
