// The IndieMDb connector's data-service routes (indiemdb_connector, INDIEMDB-001, Collective+ module 03). Mounted by
// `pnpm gen:modules`. Every route names this module and its access rule; the switch (and its parent, app_indiemdb) is
// checked before the handler runs (moduleGate.js: a missing row reads OFF). Uses the data service only through its door.
//
// Signing members in to IndieMDb through the community, like the other sites, without handing IndieMDb a session
// (an OAuth-style code flow with PKCE):
//   POST /m/indiemdb-connector/sign-in/code     a signed-in member, from /indiemdb/sign-in?state=…&code_challenge=…, gets
//                                               a one-time code and the IndieMDb address to go back to
//   POST /m/indiemdb-connector/sign-in/redeem   IndieMDb's server, with the shared key (header X-IndieMDb-Key), trades the
//                                               code and its PKCE verifier, once, within 5 minutes, for who the member is
// Deleted, trashed, demo and AI accounts can't sign in. INDIEMDB_ORIGIN (the IndieMDb site's https address) and the Worker
// secret INDIEMDB_CONNECT_KEY (32+ characters, the same on IndieMDb's server) must both be set; until then sign-in
// answers "not set up".
//
// What IndieMDb may show comes only from what members and owners chose to publish: the Enhanced IndieMDb profile
// (indiemdb_profile) and IndieMDb project pages (indiemdb_projects), each a feature under this switch.
import { json, member, anyone, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'indiemdb_connector';
const CODE_MINUTES = 5;
export const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
export const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/; // base64url SHA-256, as RFC 7636 S256 sends it
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
export const KEY_HEADER = 'X-IndieMDb-Key';

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const notSetUp = () => refused('Signing in to IndieMDb isn’t set up yet.', 409);

/** The IndieMDb site's address (an https origin, no path), or null while it isn't set. */
export function indiemdbOrigin(env) {
  try {
    const u = new URL(String(env.INDIEMDB_ORIGIN ?? ''));
    return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash && !u.username ? u.origin : null;
  } catch { return null; }
}
const connectKey = (env) => (typeof env.INDIEMDB_CONNECT_KEY === 'string' && env.INDIEMDB_CONNECT_KEY.length >= 32 ? env.INDIEMDB_CONNECT_KEY : null);

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** S256: base64url(SHA-256(verifier)). */
export const challengeOf = async (verifier) => b64url(await sha256(verifier));
/** Equal strings, compared in constant time (over their hashes, so the length leaks nothing either). */
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** A picture's address (the same shapes as the avatar), or null. */
export function pictureOf(raw) {
  let pic = raw;
  if (typeof pic === 'string') { try { pic = JSON.parse(pic); } catch { return null; } }
  if (typeof pic?.url === 'string') return /^https:\/\//.test(pic.url) ? pic.url : null;
  if (typeof pic?.path === 'string') return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(pic.path) && !pic.path.includes('..') ? pic.path : null;
  return null;
}

async function createCode(env, actor, request) {
  const origin = indiemdbOrigin(env);
  if (!origin || !connectKey(env)) return notSetUp();
  const body = await readJson(request, 2048);
  if (!STATE_RE.test(String(body?.state ?? '')) || !CHALLENGE_RE.test(String(body?.code_challenge ?? ''))) {
    return refused('That sign-in link isn’t complete. Please start again from IndieMDb.');
  }
  const ok = await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null and is_ai = 0 and is_demo = 0').bind(actor.id).first();
  if (!ok) return refused('This account can’t sign in to IndieMDb.', 403);
  const code = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = nowIso();
  const expires = new Date(Date.now() + CODE_MINUTES * 60e3).toISOString();
  await env.DB.batch([
    env.DB.prepare('delete from indiemdb_connector_signin_codes where expires_at <= ?1').bind(now),
    env.DB.prepare('insert into indiemdb_connector_signin_codes (code_hash, profile_id, code_challenge, state, expires_at) values (?1, ?2, ?3, ?4, ?5)')
      .bind(hex(await sha256(code)), actor.id, body.code_challenge, body.state, expires),
  ]);
  const back = new URL(origin + '/auth/community/callback');
  back.searchParams.set('code', code);
  back.searchParams.set('state', body.state);
  return json({ redirect: back.toString(), expires_at: expires });
}

async function redeemCode(env, request) {
  const key = connectKey(env);
  if (!key || !indiemdbOrigin(env)) return notSetUp();
  if (!(await sameSecret(request.headers.get(KEY_HEADER) ?? '', key))) return json({ error: 'not_allowed', errors: ['Only IndieMDb can do that.'] }, 403);
  const body = await readJson(request, 2048);
  const code = typeof body?.code === 'string' ? body.code : '';
  const verifier = typeof body?.code_verifier === 'string' ? body.code_verifier : '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code) || !VERIFIER_RE.test(verifier)) return refused('That sign-in code isn’t valid.');
  // One use: the row goes whether or not the rest checks out, so a code can't be tried twice.
  const row = await env.DB.prepare('delete from indiemdb_connector_signin_codes where code_hash = ?1 returning profile_id, code_challenge, state, expires_at')
    .bind(hex(await sha256(code))).first();
  if (!row || row.expires_at <= nowIso() || !(await sameSecret(await challengeOf(verifier), row.code_challenge))) {
    return refused('That sign-in code has ended, was already used or doesn’t match. Please sign in again.');
  }
  const p = await env.DB.prepare('select id, handle, display_name, avatar from profiles where id = ?1 and deleted_at is null and trashed_at is null and is_ai = 0 and is_demo = 0')
    .bind(row.profile_id).first();
  if (!p) return refused('This account can’t sign in to IndieMDb.', 403);
  return json({ state: row.state, member: { id: p.id, handle: p.handle, display_name: p.display_name, avatar: pictureOf(p.avatar) } });
}

export const routes = [
  {
    method: 'POST', path: '/m/indiemdb-connector/sign-in/code', module: ID, allow: member,
    handler: async ({ env, actor, request }) => (await requireLevel(env, actor, ID)) ?? createCode(env, actor, request),
  },
  {
    method: 'POST', path: '/m/indiemdb-connector/sign-in/redeem', module: ID, allow: anyone,
    handler: async ({ env, actor, request }) => (await requireLevel(env, actor, ID)) ?? redeemCode(env, request),
  },
];
