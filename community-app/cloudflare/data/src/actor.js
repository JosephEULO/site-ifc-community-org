// Who is asking. The browser sends "Authorization: Bearer <session token>"; only its SHA-256 is stored in D1.
// This is the seam where the sign-in library (Better Auth or another) plugs in once Joey picks it.
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const VISITOR = Object.freeze({ id: null, role: 'visitor', signedIn: false });

export async function resolveActor(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_\-\.]{32,512})$/.exec(auth);
  if (!m) return VISITOR;
  const hash = await sha256Hex(m[1]);
  const row = await env.DB.prepare(
    `select p.id, p.platform_role as role, s.expires_at from sessions s join profiles p on p.id = s.profile_id
     where s.token_hash = ?1 and s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') and p.is_ai = 0 and p.is_demo = 0`
  ).bind(hash).first();
  if (!row) return VISITOR; // no session, an ended one, or a demo person's or AI guide's (they never sign in)
  // Rolling 30-day sessions: extended at most about twice a month, so reads rarely cost a write.
  if (row.expires_at < new Date(Date.now() + 15 * 86400e3).toISOString()) {
    await env.DB.prepare('update sessions set expires_at = ?2 where token_hash = ?1')
      .bind(hash, new Date(Date.now() + 30 * 86400e3).toISOString()).run();
  }
  return Object.freeze({ id: row.id, role: row.role, signedIn: true });
}
