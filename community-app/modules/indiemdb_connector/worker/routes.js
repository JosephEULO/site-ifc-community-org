// The IndieMDb connector's data-service routes (indiemdb_connector, INDIEMDB-001, Collective+ module 03). Mounted by
// `pnpm gen:modules`. Every route names this module and its access rule; the switch (and its parent, app_indiemdb) is
// checked before the handler runs (moduleGate.js: a missing row reads OFF). Uses the data service only through its door.
//
// What IndieMDb gets from the community, read-only:
//   GET  /m/indiemdb-connector/people/:handle   a member's public card: only members whose profile is open to everyone
//   GET  /m/indiemdb-connector/projects/:id     a project's public page data: only projects a visitor can see
//   GET  /m/indiemdb-connector/link             the "View on IndieMDb" address for a member or project, or null
// Signing members in to IndieMDb through the community, like the other sites, without handing IndieMDb a session:
//   POST /m/indiemdb-connector/sign-in/code     a signed-in member gets a one-time code and the address to go back to
//   POST /m/indiemdb-connector/sign-in/redeem   IndieMDb's server trades the code, once, within 5 minutes, for who it is
// Deleted, trashed, demo (while demo content is off), AI and hibernated members never come back, and neither do members
// blocked by or blocking a signed-in caller. INDIEMDB_ORIGIN (the IndieMDb site's https address) must be set for sign-in
// and links; until then they answer "not set up".
import { anyone, json, member, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'indiemdb_connector';
const CODE_MINUTES = 5;
const HANDLE_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;

const notFound = () => json({ error: 'not_found', errors: ['That isn’t on IndieMDb.'] }, 404);
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

/** The IndieMDb site's address (an https origin, no path), or null while it isn't set. */
export function indiemdbOrigin(env) {
  try {
    const u = new URL(String(env.INDIEMDB_ORIGIN ?? ''));
    return u.protocol === 'https:' && u.pathname === '/' && !u.search && !u.hash && !u.username ? u.origin : null;
  } catch { return null; }
}
/** The community's own address, for "on the community" links, or null. */
const appOrigin = (env) => { try { return new URL(String(env.APP_ORIGIN ?? '')).origin; } catch { return null; } };

export const personUrl = (origin, handle) => `${origin}/people/${encodeURIComponent(handle)}`;
export const projectUrl = (origin, id) => `${origin}/projects/${encodeURIComponent(id)}`;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomCode = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A picture's address (the same shapes as the avatar), or null. */
export function pictureOf(raw) {
  let pic = raw;
  if (typeof pic === 'string') { try { pic = JSON.parse(pic); } catch { return null; } }
  if (typeof pic?.url === 'string') return /^https:\/\//.test(pic.url) ? pic.url : null;
  if (typeof pic?.path === 'string') return /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(pic.path) && !pic.path.includes('..') ? pic.path : null;
  return null;
}

/**
 * The SQL that keeps a profile (alias `a`) out unless IndieMDb may show it: not deleted, trashed, AI, demo (unless demo
 * content is on) or hibernated (while hibernation is on), and open to everyone.
 */
const SHOWABLE = (a) => `${a}.deleted_at is null and ${a}.trashed_at is null and ${a}.is_ai = 0
  and (${a}.is_demo = 0 or coalesce((select enabled from community_modules where id = 'demo_content'), 0) = 1)
  and (coalesce((select enabled from community_modules where id = 'account_hibernation'), 0) = 0
       or not exists (select 1 from member_activity h where h.profile_id = ${a}.id and h.hibernated_at is not null))
  and exists (select 1 from account_settings s where s.profile_id = ${a}.id and s.profile_visible_to = 'everyone')`;

const blockedBetween = async (env, a, b) => Boolean(a && b && a !== b && (await env.DB.prepare(
  'select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first()));

/** The connector's switch and its parent for a public reader (everyone, the team too, once the row exists). */
async function closed(env, actor) {
  return requireLevel(env, actor, ID);
}

export async function publicPerson(env, actor, handle) {
  if (!HANDLE_RE.test(handle ?? '')) return null;
  const p = await env.DB.prepare(`select a.id, a.handle, a.display_name, a.avatar, a.title from profiles a
    where a.handle = ?1 collate nocase and ${SHOWABLE('a')}`).bind(handle).first();
  if (!p || (actor?.signedIn && (await blockedBetween(env, actor.id, p.id)))) return null;
  const roles = (await env.DB.prepare('select role_id, display_label from profile_roles where profile_id = ?1 order by rank limit 5').bind(p.id).all()).results;
  const app = appOrigin(env);
  return {
    id: p.id, handle: p.handle, display_name: p.display_name, title: p.title ?? '', avatar: pictureOf(p.avatar),
    roles: roles.map((r) => ({ id: r.role_id, label: r.display_label ?? null })),
    community_url: app ? `${app}/members/${encodeURIComponent(p.handle)}` : null,
  };
}

export async function publicProject(env, actor, id) {
  if (!UUID_RE.test(id ?? '')) return null;
  const p = await env.DB.prepare(`select id, title, summary, stage_key, genre, format, still, owner_id from projects
    where id = ?1 and kind = 'project' and trashed_at is null and hidden_at is null
      and (is_demo = 0 or coalesce((select enabled from community_modules where id = 'demo_content'), 0) = 1)
      and not exists (select 1 from project_reports r where r.project_id = projects.id and r.status = 'open')`).bind(id).first();
  if (!p) return null;
  const owner = p.owner_id ? await env.DB.prepare(`select a.id, a.handle, a.display_name from profiles a where a.id = ?1 and ${SHOWABLE('a')}`).bind(p.owner_id).first() : null;
  if (owner && actor?.signedIn && (await blockedBetween(env, actor.id, owner.id))) return null;
  const app = appOrigin(env);
  return {
    id: p.id, title: p.title, summary: p.summary, stage: p.stage_key, genre: p.genre, format: p.format, still: pictureOf(p.still),
    owner: owner ? { handle: owner.handle, display_name: owner.display_name } : null,
    community_url: app ? `${app}/projects/${p.id}` : null,
  };
}

async function createCode(env, actor, request) {
  const origin = indiemdbOrigin(env);
  if (!origin) return refused('Signing in to IndieMDb isn’t set up yet.', 409);
  const body = await readJson(request, 2048);
  const state = body?.state ?? null;
  if (state !== null && !STATE_RE.test(String(state))) return refused('That sign-in link isn’t complete. Please start again from IndieMDb.');
  const ok = await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null and is_ai = 0 and is_demo = 0').bind(actor.id).first();
  if (!ok) return refused('This account can’t sign in to IndieMDb.', 403);
  const code = randomCode();
  const now = nowIso();
  const expires = new Date(Date.now() + CODE_MINUTES * 60e3).toISOString();
  await env.DB.batch([
    env.DB.prepare('delete from indiemdb_connector_signin_codes where expires_at <= ?1').bind(now),
    env.DB.prepare('insert into indiemdb_connector_signin_codes (code_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(code), actor.id, expires),
  ]);
  const back = new URL(origin + '/auth/community/callback');
  back.searchParams.set('code', code);
  if (state) back.searchParams.set('state', String(state));
  return json({ redirect: back.toString(), expires_at: expires });
}

async function redeemCode(env, request) {
  const body = await readJson(request, 2048);
  const code = typeof body?.code === 'string' ? body.code : '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(code)) return refused('That sign-in code isn’t valid.', 400);
  const row = await env.DB.prepare('delete from indiemdb_connector_signin_codes where code_hash = ?1 returning profile_id, expires_at')
    .bind(await sha256Hex(code)).first();
  if (!row || row.expires_at <= nowIso()) return refused('That sign-in code has ended or was already used. Please sign in again.', 400);
  const p = await env.DB.prepare('select id, handle, display_name, avatar from profiles where id = ?1 and deleted_at is null and trashed_at is null and is_ai = 0 and is_demo = 0')
    .bind(row.profile_id).first();
  if (!p) return refused('This account can’t sign in to IndieMDb.', 403);
  return json({ member: { id: p.id, handle: p.handle, display_name: p.display_name, avatar: pictureOf(p.avatar) } });
}

/** The switch first: off (or never switched on) answers 404 module_off, as every kit module does. */
const guard = (fn) => async (ctx) => (await closed(ctx.env, ctx.actor)) ?? fn(ctx);

export const routes = [
  {
    method: 'GET', path: '/m/indiemdb-connector/people/:handle', module: ID, allow: anyone,
    handler: guard(async ({ env, actor, params }) => {
      const person = await publicPerson(env, actor, params.handle);
      return person ? json({ person }) : notFound();
    }),
  },
  {
    method: 'GET', path: '/m/indiemdb-connector/projects/:id', module: ID, allow: anyone,
    handler: guard(async ({ env, actor, params }) => {
      const project = await publicProject(env, actor, params.id);
      return project ? json({ project }) : notFound();
    }),
  },
  {
    method: 'GET', path: '/m/indiemdb-connector/link', module: ID, allow: anyone,
    handler: guard(async ({ env, actor, url }) => {
      const origin = indiemdbOrigin(env);
      const kind = url.searchParams.get('kind');
      const key = url.searchParams.get('id') ?? '';
      if (!origin) return json({ url: null });
      if (kind === 'person') { const p = await publicPerson(env, actor, key); return json({ url: p ? personUrl(origin, p.handle) : null }); }
      if (kind === 'project') { const p = await publicProject(env, actor, key); return json({ url: p ? projectUrl(origin, p.id) : null }); }
      return refused('Ask for a person or a project.');
    }),
  },
  {
    method: 'POST', path: '/m/indiemdb-connector/sign-in/code', module: ID, allow: member,
    handler: async ({ env, actor, request }) => {
      const off = await closed(env, actor);
      if (off) return off;
      return createCode(env, actor, request);
    },
  },
  {
    method: 'POST', path: '/m/indiemdb-connector/sign-in/redeem', module: ID, allow: anyone,
    handler: guard(async ({ env, request }) => redeemCode(env, request)),
  },
];
