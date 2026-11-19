// IFC Challenges API (dev). Every request that needs a member asks the community sign-in
// service (ifc-data-dev, bound as COMMUNITY) who the session token belongs to, then reads or
// writes the ifc-challenges-dev D1 database. Members are keyed by their community profile id.

const CACHE_MS = 60 * 1000;           // remember a token's member for a minute, to spare the community service
const cache = new Map();              // sha256(token) -> { at, member }

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class AuthError extends Error {
  constructor(code, status = 401) { super(code); this.code = code; this.status = status; }
}

// Returns { id, display_name, platform_role } for a valid community session, or throws AuthError.
export async function lookupMember(token, env, now = Date.now()) {
  if (!/^[A-Za-z0-9_\-\.]{32,512}$/.test(token || '')) throw new AuthError('malformed');
  const key = await sha256Hex(token);
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.member;
  if (!env.COMMUNITY) throw new AuthError('community_not_bound', 503);
  let res;
  try {
    res = await env.COMMUNITY.fetch(new Request('https://community.internal/me', { headers: { Authorization: 'Bearer ' + token } }));
  } catch { throw new AuthError('community_unavailable', 503); }
  if (res.status === 401 || res.status === 403) { cache.delete(key); throw new AuthError('not_signed_in'); }
  if (!res.ok) throw new AuthError('community_unavailable', 503);
  const body = await res.json().catch(() => null);
  const me = body && body.me;
  if (!me || !me.id) throw new AuthError('not_signed_in');
  const member = { id: String(me.id), display_name: me.display_name || 'IFC member', platform_role: me.platform_role || 'member' };
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: now, member });
  return member;
}

function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const h = { 'Vary': 'Origin' };
  if (allowed.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
  }
  return h;
}
function json(body, status, req, env) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(req, env) } });
}

async function requireMember(req, env) {
  const m = /^Bearer (.+)$/.exec(req.headers.get('Authorization') || '');
  if (!m) throw new AuthError('no_token');
  return lookupMember(m[1], env);
}

// Keep a light copy of the member's name, so crew lists don't ask the community every time.
async function upsertMember(env, member) {
  await env.DB.prepare(
    `INSERT INTO members (user_id, display_name, synced_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name, synced_at = excluded.synced_at`
  ).bind(member.id, member.display_name, new Date().toISOString()).run();
  const row = await env.DB.prepare('SELECT user_id, display_name, avatar_url, casting_pool FROM members WHERE user_id = ?1').bind(member.id).first();
  return row;
}

export async function handle(req, env) {
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req, env) });
  try {
    if (url.pathname === '/health' && req.method === 'GET') {
      const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`).first();
      return json({ ok: true, tables: r ? r.n : 0, community_linked: !!env.COMMUNITY }, 200, req, env);
    }
    if (url.pathname === '/challenges' && req.method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT id, slug, kind, craft, title, status, accent FROM challenges WHERE status != 'draft' ORDER BY created_at DESC LIMIT 100`
      ).all();
      return json({ challenges: results }, 200, req, env);
    }
    if (url.pathname === '/me' && req.method === 'GET') {
      const member = await requireMember(req, env);
      const saved = await upsertMember(env, member);
      return json({ member: saved, role: member.platform_role }, 200, req, env);
    }
    return json({ error: 'not_found' }, 404, req, env);
  } catch (e) {
    if (e instanceof AuthError) return json({ error: e.status === 401 ? 'not_signed_in' : 'community_unavailable', reason: e.code }, e.status, req, env);
    return json({ error: 'server_error' }, 500, req, env);
  }
}

export default { fetch: (req, env) => handle(req, env) };
