// Settings > Sign-in methods (Dec 12, 2026): which ways in a member has, connecting Google, Facebook or Apple to the
// account they are signed in to (not to whichever account the provider's email belongs to), and disconnecting one, never
// the last. Connecting and disconnecting each need a recent sign-in, like adding or removing a passkey, and are audited
// in area "access". The link ticket and how the callback uses it: src/auth/accounts.js (newLinkTicket).
import { member } from '../policies.js';
import { json, readJson } from '../http.js';
import { keyedHash } from '../auth/crypto.js';
import { authSecret, takeRequest, allowedRedirectFor, newLinkTicket, waysIn, LINK_PROVIDERS, PROVIDER_LABEL } from '../auth/accounts.js';
import { auditStatement } from '../audit.js';
import { moduleOn } from '../modules.js';
import { switchOn, needRecentSignIn, appleSetUp } from './signinMore.js';

const LINK_STARTS_PER_HOUR = 20;

/** Which providers this data service can use right now (set up, and for Apple switched on). */
export async function providersReady(env) {
  return {
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.AUTH_CALLBACK_URL),
    facebook: Boolean(env.FACEBOOK_APP_ID && env.FACEBOOK_APP_SECRET),
    apple: (await switchOn(env, 'signin_apple')) && appleSetUp(env),
  };
}

/** The member's own ways in. The provider's email is shown only to the member it belongs to. */
async function methods({ env, actor }) {
  const [ways, ready] = await Promise.all([waysIn(env, actor.id), providersReady(env)]);
  const providers = Object.fromEntries(LINK_PROVIDERS.map((p) => {
    const row = ways.identities.find((r) => r.provider === p);
    return [p, { connected: Boolean(row), available: ready[p], email: row?.email ?? null, connectedAt: row?.connectedAt ?? null, lastUsedAt: row?.lastUsedAt ?? null }];
  }));
  return json({ email: { address: ways.email, works: ways.emailWorks }, providers, passkeys: ways.passkeys, linking: await moduleOn(env, 'signin_linking') });
}

/** Step 1 of connecting: a one-time ticket for this member, and the address to send the browser to. */
async function linkStart({ env, request, actor }) {
  const b = await readJson(request);
  const provider = String(b.provider ?? '');
  if (!LINK_PROVIDERS.includes(provider)) return json({ error: 'bad_provider' }, 400);
  // Admin > Modules "Connect sign-in methods" (signin_linking). On unless switched off (a missing row reads as on).
  if (!(await moduleOn(env, 'signin_linking'))) return json({ error: 'linking_off' }, 404);
  const redirectTo = await allowedRedirectFor(env, String(b.redirect_to ?? ''));
  if (!redirectTo) return json({ error: 'bad_redirect' }, 400);
  if (!(await providersReady(env))[provider]) return json({ error: `${provider}_not_set_up` }, 503);
  await needRecentSignIn(env, request, actor);
  const already = await env.DB.prepare('select 1 as yes from auth_identities where provider = ?1 and profile_id = ?2').bind(provider, actor.id).first('yes');
  if (already) return json({ error: 'already_connected' }, 409);
  // Counted under the provider's own request kind (the auth_requests check allows only those), keyed by the member, not the IP.
  if (!(await takeRequest(env, `${provider}_ip`, await keyedHash(authSecret(env), 'link_member', actor.id), LINK_STARTS_PER_HOUR))) return json({ result: 'slow_down', error: 'slow_down' }, 429);
  const ticket = await newLinkTicket(env, provider, actor.id);
  const start = new URL(`/auth/${provider}/start`, new URL(request.url).origin);
  start.search = new URLSearchParams({ redirect_to: redirectTo, link: ticket }).toString();
  return json({ result: 'ok', url: start.toString() });
}

/** Disconnect Google, Facebook or Apple. Never the last way in. */
async function unlink({ env, request, actor, params }) {
  const provider = params.provider;
  if (!LINK_PROVIDERS.includes(provider)) return json({ error: 'bad_provider' }, 400);
  await needRecentSignIn(env, request, actor);
  const ways = await waysIn(env, actor.id);
  if (!ways.identities.some((r) => r.provider === provider)) return json({ error: 'not_found' }, 404);
  const left = (ways.emailWorks ? 1 : 0) + ways.identities.filter((r) => r.provider !== provider).length + ways.passkeys;
  if (left < 1) return json({ error: 'last_method' }, 409);
  await env.DB.batch([
    env.DB.prepare('delete from auth_identities where provider = ?1 and profile_id = ?2').bind(provider, actor.id),
    auditStatement(env, actor.id, 'access', `Disconnected ${PROVIDER_LABEL[provider]} sign-in`, { action: 'disconnect_signin', detail: { provider } }),
  ]);
  return json({ result: 'ok' });
}

export const signinLinkRoutes = [
  { method: 'GET', path: '/auth/methods', module: 'auth', allow: member, handler: methods },
  { method: 'POST', path: '/auth/link/start', module: 'auth', allow: member, handler: linkStart },
  { method: 'DELETE', path: '/auth/methods/:provider', module: 'auth', allow: member, handler: unlink },
];
