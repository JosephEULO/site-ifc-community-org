// More ways to sign in (Joey, Nov 27, 2026): passkeys and Sign in with Apple. Each is its own module with its own switch
// (signin_passkeys, signin_apple). Both start off, and unlike most switches a missing row reads as off here, so neither
// opens by accident. The emailed code to the member's own address always stays as the way back in.
import { signInGate, SuspendedError, suspendedFragment } from './memberActions.js';
import { anyone, member } from '../policies.js';
import { json, readJson, HttpError } from '../http.js';
import { keyedHash, randomToken } from '../auth/crypto.js';
import { authSecret, clientIp, takeRequest, tidy, signInProven, createSession, createHandoff, allowedRedirectFor, joinIntent, bindLinkToState, takeLinkState, waysIn } from '../auth/accounts.js';
import { linkFromStart, linkExpired, finishLink } from './auth.js';
import { verifyRegistration, verifyAssertion, bytesToB64url, b64urlToBytes } from '../auth/webauthn.js';
import { sha256Hex } from '../actor.js';
import { FRONT_SITE, FRONT_SITE_ASK, inviteOnlyGoesBack, refusedFragment, signinFrontSiteOn } from './signinFrontSite.js';

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const CHALLENGE_MINUTES = 5;
const RECENT_SIGN_IN_MINUTES = 15; // adding or removing a way in needs a sign-in this fresh
const MAX_PASSKEYS = 10;
const LIMITS = { passkeyPerIpHour: 60, applePerIpHour: 30 };

/** This module's switches: a missing row means OFF (the opposite of moduleOn), so a new database starts closed. */
export async function switchOn(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return row?.enabled === 1;
}
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

// Passkeys ---------------------------------------------------------------------------------------------------------

/**
 * The relying party: the community's own domain (PASSKEY_RP_ID, for example theindiefilmcollective.org), so a passkey
 * made on any of its addresses works on the others. PASSKEY_ORIGINS lists the pages allowed to use passkeys; each must
 * be https on that domain.
 */
function passkeySetup(env) {
  const rpId = String(env.PASSKEY_RP_ID || '').toLowerCase();
  const origins = list(env.PASSKEY_ORIGINS).filter((o) => {
    try { const u = new URL(o); return u.protocol === 'https:' && (u.hostname === rpId || u.hostname.endsWith('.' + rpId)) && u.origin === o; } catch { return false; }
  });
  return rpId && origins.length ? { rpId, origins } : null;
}
async function passkeysReady(env) {
  if (!(await switchOn(env, 'signin_passkeys'))) throw new HttpError(404, 'passkeys_off');
  const setup = passkeySetup(env);
  if (!setup) throw new HttpError(503, 'passkeys_not_set_up');
  return setup;
}

const challengeHash = (env, challenge) => keyedHash(authSecret(env), 'webauthn', challenge);
async function newChallenge(env, purpose, profileId = null) {
  await tidyChallenges(env);
  const challenge = randomToken(32);
  await env.DB.prepare('insert into webauthn_challenges (challenge_hash, purpose, profile_id, expires_at) values (?1, ?2, ?3, ?4)')
    .bind(await challengeHash(env, challenge), purpose, profileId, iso(CHALLENGE_MINUTES * 60e3)).run();
  return challenge;
}
const tidyChallenges = (env) => env.DB.prepare('delete from webauthn_challenges where expires_at < ?1').bind(iso()).run();
// Single use: deleted as it is read, and only for the purpose (and member) it was made for.
const takeChallenge = (env, purpose) => async (challenge) =>
  env.DB.prepare('delete from webauthn_challenges where challenge_hash = ?1 and purpose = ?2 and expires_at > ?3 returning profile_id')
    .bind(await challengeHash(env, challenge), purpose, iso()).first();

/** Adding or removing a way in needs this request's session to have been made in the last few minutes. */
export async function needRecentSignIn(env, request, actor) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const fresh = await env.DB.prepare('select 1 as yes from sessions where token_hash = ?1 and profile_id = ?2 and created_at > ?3')
    .bind(await sha256Hex(token), actor.id, iso(-RECENT_SIGN_IN_MINUTES * 60e3)).first('yes');
  if (!fresh) throw new HttpError(403, 'sign_in_again');
}

const audit = (env, actorId, action, detail) =>
  env.DB.prepare(`insert into audit_log (actor_id, area, action, detail) values (?1, 'auth', ?2, ?3)`).bind(actorId, action, JSON.stringify(detail)).run();

const cleanName = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) : '') || 'Passkey';

/** Step 1 of adding a passkey (a signed-in member, signed in recently): the options for navigator.credentials.create(). */
async function registerStart({ env, request, actor }) {
  const { rpId } = await passkeysReady(env);
  await needRecentSignIn(env, request, actor);
  const p = await env.DB.prepare('select email, display_name from profiles where id = ?1').bind(actor.id).first();
  const have = await env.DB.prepare('select credential_id, transports from passkeys where profile_id = ?1').bind(actor.id).all();
  if (have.results.length >= MAX_PASSKEYS) return json({ result: 'too_many', max: MAX_PASSKEYS }, 400);
  const challenge = await newChallenge(env, 'register', actor.id);
  return json({
    challenge,
    rp: { id: rpId, name: 'Indie Film Collective' },
    user: { id: bytesToB64url(new TextEncoder().encode(actor.id)), name: p?.email || actor.id, displayName: p?.display_name || 'Member' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    timeout: CHALLENGE_MINUTES * 60e3,
    attestation: 'none',
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: have.results.map((r) => ({ type: 'public-key', id: r.credential_id, transports: r.transports ? JSON.parse(r.transports) : undefined })),
  });
}

/** Step 2 of adding a passkey: the browser's answer, checked and saved. */
async function registerFinish({ env, request, actor }) {
  const { rpId, origins } = await passkeysReady(env);
  await needRecentSignIn(env, request, actor);
  const body = await readJson(request);
  let reg;
  try {
    reg = await verifyRegistration({ response: body.credential, rpId, origins, takeChallenge: takeChallenge(env, 'register') });
  } catch (e) {
    console.log(JSON.stringify({ where: 'passkey_add', step: 'refused', reason: String(e.message).slice(0, 60) }));
    return json({ result: 'refused' }, 400);
  }
  if (reg.stored.profile_id !== actor.id) return json({ result: 'refused' }, 400);
  const count = await env.DB.prepare('select count(*) as n from passkeys where profile_id = ?1').bind(actor.id).first('n');
  if (count >= MAX_PASSKEYS) return json({ result: 'too_many', max: MAX_PASSKEYS }, 400);
  const res = await env.DB.prepare(`insert or ignore into passkeys (credential_id, profile_id, public_key, alg, sign_count, name, transports)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7)`)
    .bind(reg.credentialId, actor.id, JSON.stringify(reg.jwk), reg.alg, reg.signCount, cleanName(body.name), JSON.stringify(reg.transports)).run();
  if (res.meta.changes !== 1) return json({ result: 'already_added' }, 409);
  await audit(env, actor.id, 'passkey_added', { name: cleanName(body.name) });
  return json({ result: 'ok', id: reg.credentialId });
}

/** The member's own passkeys (names and dates only). */
async function listPasskeys({ env, actor }) {
  const r = await env.DB.prepare('select credential_id as id, name, created_at as createdAt, last_used_at as lastUsedAt from passkeys where profile_id = ?1 order by created_at')
    .bind(actor.id).all();
  return json(r.results);
}

/** Rename one of the member's own passkeys. */
async function renamePasskey({ env, request, actor, params }) {
  const name = cleanName((await readJson(request)).name);
  const r = await env.DB.prepare('update passkeys set name = ?3 where credential_id = ?1 and profile_id = ?2').bind(params.id, actor.id, name).run();
  return r.meta.changes === 1 ? json({ result: 'ok' }) : json({ error: 'not_found' }, 404);
}

/** Remove one of the member's own passkeys (needs a recent sign-in). Works even while the switch is off. */
async function removePasskey({ env, request, actor, params }) {
  await needRecentSignIn(env, request, actor);
  // Never the last way in (Settings > Sign-in methods).
  const ways = await waysIn(env, actor.id);
  const mine = await env.DB.prepare('select 1 as yes from passkeys where credential_id = ?1 and profile_id = ?2').bind(params.id, actor.id).first('yes');
  if (mine && !ways.emailWorks && ways.identities.length === 0 && ways.passkeys <= 1) return json({ error: 'last_method' }, 409);
  const r = await env.DB.prepare('delete from passkeys where credential_id = ?1 and profile_id = ?2 returning name').bind(params.id, actor.id).first();
  if (!r) return json({ error: 'not_found' }, 404);
  await audit(env, actor.id, 'passkey_removed', { name: r.name });
  return json({ result: 'ok' });
}

/** Step 1 of signing in with a passkey: a challenge. The browser offers the passkeys it holds for this site. */
async function signInStart({ env, request }) {
  const { rpId } = await passkeysReady(env);
  if (!(await takeRequest(env, 'passkey_ip', await keyedHash(authSecret(env), 'ip', clientIp(request)), LIMITS.passkeyPerIpHour))) return json({ result: 'slow_down' }, 429);
  await tidy(env);
  return json({ challenge: await newChallenge(env, 'sign_in'), rpId, timeout: CHALLENGE_MINUTES * 60e3, userVerification: 'required' });
}

/** Step 2: the signed answer. A good one makes a session, exactly like a correct emailed code. */
async function signInFinish({ env, request }) {
  const { rpId, origins } = await passkeysReady(env);
  const body = await readJson(request);
  let out;
  try {
    out = await verifyAssertion({
      response: body.credential, rpId, origins, takeChallenge: takeChallenge(env, 'sign_in'),
      findPasskey: (id) => env.DB.prepare('select credential_id, profile_id, public_key, alg, sign_count from passkeys where credential_id = ?1').bind(id).first(),
    });
  } catch (e) {
    console.log(JSON.stringify({ where: 'passkey_sign_in', step: 'refused', reason: String(e.message).slice(0, 60) }));
    // A passkey no account has (signin_to_front_site). It may be one a member removed, so the app only offers the main site.
    if (e.message === 'unknown passkey' && (await signinFrontSiteOn(env))) return json({ result: 'refused', reason: FRONT_SITE }, 400);
    return json({ result: 'refused' }, 400);
  }
  const profileId = out.passkey.profile_id;
  // member_actions: a suspended member gets the suspension notice; one it hibernated wakes (memberActions.js).
  try { await signInGate(env, profileId); } catch (e) {
    if (e instanceof SuspendedError) return json({ result: 'account_suspended', reason: e.reason, until: e.until }, 403);
    throw e;
  }
  const state = await env.DB.prepare('select trashed_at, deleted_at, is_ai, is_demo from profiles where id = ?1').bind(profileId).first();
  if (!state || state.deleted_at || state.trashed_at || state.is_ai === 1 || state.is_demo === 1) return json({ result: 'account_paused' }, 403);
  await env.DB.batch([
    env.DB.prepare('update passkeys set sign_count = ?2, last_used_at = ?3 where credential_id = ?1').bind(out.passkey.credential_id, out.signCount, iso()),
    env.DB.prepare(`insert into audit_log (actor_id, area, action, detail) values (?1, 'auth', 'sign_in', ?2)`).bind(profileId, JSON.stringify({ provider: 'passkey' })),
  ]);
  return json({ result: 'ok', ...(await createSession(env, profileId)), isNew: false });
}

// Sign in with Apple -----------------------------------------------------------------------------------------------

// Settings Joey adds in Cloudflare (never in chat): APPLE_SERVICES_ID (the web sign-in id), APPLE_TEAM_ID, APPLE_KEY_ID
// as text, and APPLE_PRIVATE_KEY (the .p8 file's contents) as a secret. APPLE_CALLBACK_URL is in wrangler.jsonc.
const appleCallbackUrl = (env) => env.APPLE_CALLBACK_URL || String(env.AUTH_CALLBACK_URL || '').replace(/\/auth\/google\/callback$/, '/auth/apple/callback');
export const appleSetUp = (env) => Boolean(env.APPLE_SERVICES_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY && appleCallbackUrl(env));
const appleLog = (step, detail = {}) => console.log(JSON.stringify({ where: 'apple_signin', step, ...detail }));

// Apple answers with a POST from appleid.apple.com (form_post), a cross-site request, so the browser-binding cookie
// must be SameSite=None to come back. It is still HttpOnly, Secure, host-only, short-lived and cleared at the callback.
const APPLE_COOKIE = '__Host-ifc_oauth_apple';
const appleCookie = (value, maxAge) => `${APPLE_COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=None`;
function appleBrowser(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === APPLE_COOKIE) { const val = v.join('='); return /^[A-Za-z0-9_-]{40,64}$/.test(val) ? val : null; }
  }
  return null;
}
const redirect = (location, cookie, status = 302) => new Response(null, { status, headers: { Location: location, 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } });
const STATE_MINUTES = 10;

async function startApple({ env, request, url }) {
  if (!(await switchOn(env, 'signin_apple'))) throw new HttpError(404, 'apple_off');
  if (!appleSetUp(env)) throw new HttpError(503, 'apple_not_set_up');
  const secret = authSecret(env);
  const redirectTo = await allowedRedirectFor(env, url.searchParams.get('redirect_to') || '');
  if (!redirectTo) return json({ error: 'bad_redirect' }, 400);
  if (!(await takeRequest(env, 'apple_ip', await keyedHash(secret, 'ip', clientIp(request)), LIMITS.applePerIpHour))) return json({ result: 'slow_down' }, 429);
  const linkTo = await linkFromStart(env, 'apple', url);
  if (linkTo === false) return linkExpired(redirectTo);
  const state = randomToken(24), nonce = randomToken(24), browser = randomToken(32);
  await env.DB.prepare('insert into oauth_states (state_hash, verifier, nonce, redirect_to, expires_at) values (?1, ?2, ?3, ?4, ?5)')
    .bind(await keyedHash(secret, 'state', 'apple', state, browser), '-', nonce, redirectTo, iso(STATE_MINUTES * 60e3)).run();
  if (linkTo) await bindLinkToState(env, 'apple', state, linkTo, STATE_MINUTES * 60);
  const a = new URL('https://appleid.apple.com/auth/authorize');
  a.search = new URLSearchParams({
    client_id: env.APPLE_SERVICES_ID, redirect_uri: appleCallbackUrl(env), response_type: 'code', response_mode: 'form_post',
    scope: 'name email', state, nonce,
  }).toString();
  return redirect(a.toString(), appleCookie(browser, STATE_MINUTES * 60));
}

const pemToBytes = (pem) => b64urlToBytes(String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
const b64urlJson = (o) => bytesToB64url(new TextEncoder().encode(JSON.stringify(o)));

/**
 * Apple's client secret: a short ES256 token signed with Joey's Sign in with Apple key. Made fresh for each sign-in and
 * good for 5 minutes, so Apple's 6-month limit never comes up.
 */
export async function appleClientSecret(env, now = Date.now()) {
  const key = await crypto.subtle.importKey('pkcs8', pemToBytes(env.APPLE_PRIVATE_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const iat = Math.floor(now / 1000);
  const body = b64urlJson({ alg: 'ES256', kid: env.APPLE_KEY_ID }) + '.' +
    b64urlJson({ iss: env.APPLE_TEAM_ID, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: env.APPLE_SERVICES_ID });
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)));
  return body + '.' + bytesToB64url(sig); // Web Crypto already gives the raw r||s that JWS uses
}

const decodeJwtPayload = (jwt) => JSON.parse(new TextDecoder().decode(b64urlToBytes(String(jwt).split('.')[1] || '')));
const isRelay = (email) => /@privaterelay\.appleid\.com$/i.test(email);

async function appleCallback({ env, request }) {
  const secret = authSecret(env);
  const form = await request.formData().catch(() => null);
  const field = (k) => (form && typeof form.get(k) === 'string' ? form.get(k) : '');
  const browser = appleBrowser(request);
  const expired = () => new Response('This sign-in link has expired. Please go back and try again.',
    { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Set-Cookie': appleCookie('', 0), 'Cache-Control': 'no-store' } });
  if (!browser) return expired();
  const st = await env.DB.prepare('delete from oauth_states where state_hash = ?1 and expires_at > ?2 returning nonce, redirect_to')
    .bind(await keyedHash(secret, 'state', 'apple', field('state'), browser), iso()).first();
  if (!st) return expired();
  const linkTo = await takeLinkState(env, 'apple', field('state'));
  // 303: the browser follows with a GET back to the app.
  const back = (frag) => redirect(st.redirect_to + '#' + frag, appleCookie('', 0), 303);
  if (!(await switchOn(env, 'signin_apple')) || !appleSetUp(env)) return back('ifc_error=apple_failed');
  const code = field('code');
  if (!code) return back('ifc_error=apple_cancelled');

  const res = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.APPLE_SERVICES_ID, client_secret: await appleClientSecret(env), code,
      grant_type: 'authorization_code', redirect_uri: appleCallbackUrl(env) }),
  });
  const tj = await res.json().catch(() => ({}));
  if (!res.ok || !tj.id_token) { appleLog('token_failed', { status: res.status, error: typeof tj.error === 'string' ? tj.error.slice(0, 60) : null }); return back('ifc_error=apple_failed'); }
  let claims;
  try { claims = decodeJwtPayload(tj.id_token); } catch { return back('ifc_error=apple_failed'); }
  // The ID token came straight from Apple's token address over TLS, so its claims are checked, not its signature
  // (OpenID Connect Core 3.1.3.7), the same as Google. Apple sends email_verified as "true" or true.
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  if (claims.iss !== 'https://appleid.apple.com' || claims.aud !== env.APPLE_SERVICES_ID || !(claims.exp * 1000 > Date.now())
      || claims.nonce !== st.nonce || !claims.sub || !claims.email || !verified) {
    appleLog('unverified');
    return back('ifc_error=apple_unverified');
  }
  // Apple sends the person's name only on their very first sign-in, in the form (never in the token).
  let name;
  try { const u = JSON.parse(field('user') || '{}'); name = [u?.name?.firstName, u?.name?.lastName].filter((s) => typeof s === 'string').join(' ').trim() || undefined; } catch { /* no name */ }
  const email = String(claims.email);
  // Connecting from Settings: Apple joins the member who started it, whatever address Apple shares (relay or not).
  if (linkTo) return finishLink(env, back, 'apple', { subject: String(claims.sub), email }, linkTo);
  try {
    // A hidden-email (relay) address is never matched to an existing account by email: it can only reach the account it
    // made, or the account it was connected to from Settings > Sign-in methods (linkTo above).
    // Only Join's Apple button (join=1, after its Terms box) may make an account; from Sign in it's no_account.
    const { profileId, isNew } = await signInProven(env, { provider: 'apple', subject: String(claims.sub), email, name, matchByEmail: !isRelay(email),
      mayCreate: joinIntent(st.redirect_to) });
    return back('ifc_handoff=' + (await createHandoff(env, profileId, isNew)));
  } catch (e) {
    if (e instanceof SuspendedError) return back(suspendedFragment(e));
    // A hidden address can't be looked up, so they may well be a member, or invited, under their own: they get the choice.
    if (e.reason === FRONT_SITE && isRelay(email)) e.reason = FRONT_SITE_ASK;
    if (e instanceof HttpError && (['join_closed', 'account_paused', 'email_in_use', 'no_account'].includes(e.code) || inviteOnlyGoesBack(e))) return back(refusedFragment(e));
    throw e;
  }
}

// Which of these the sign-in page should show. Public: it says only whether each is switched on and set up.
async function options({ env }) {
  const [pk, ap] = await Promise.all([switchOn(env, 'signin_passkeys'), switchOn(env, 'signin_apple')]);
  return json({ passkeys: pk && Boolean(passkeySetup(env)), apple: ap && appleSetUp(env) });
}

export const signinMoreRoutes = [
  { method: 'GET', path: '/auth/options', module: 'auth', allow: anyone, handler: options },
  { method: 'POST', path: '/auth/passkey/start', module: 'signin_passkeys', allow: anyone, handler: signInStart },
  { method: 'POST', path: '/auth/passkey/finish', module: 'signin_passkeys', allow: anyone, handler: signInFinish },
  { method: 'POST', path: '/auth/passkeys/add/start', module: 'signin_passkeys', allow: member, handler: registerStart },
  { method: 'POST', path: '/auth/passkeys/add/finish', module: 'signin_passkeys', allow: member, handler: registerFinish },
  { method: 'GET', path: '/auth/passkeys', module: 'signin_passkeys', allow: member, handler: listPasskeys },
  { method: 'PATCH', path: '/auth/passkeys/:id', module: 'signin_passkeys', allow: member, handler: renamePasskey },
  { method: 'DELETE', path: '/auth/passkeys/:id', module: 'signin_passkeys', allow: member, handler: removePasskey },
  { method: 'GET', path: '/auth/apple/start', module: 'signin_apple', allow: anyone, handler: startApple },
  { method: 'POST', path: '/auth/apple/callback', module: 'signin_apple', allow: anyone, handler: appleCallback },
];
