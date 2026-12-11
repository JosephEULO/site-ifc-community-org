// Who is asking. The browser sends "Authorization: Bearer <session token>"; only its SHA-256 is stored in D1.
// This is the seam where the sign-in library (Better Auth or another) plugs in once Joey picks it.
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const VISITOR = Object.freeze({ id: null, role: 'visitor', signedIn: false });

// Super Admin "View as" a member level (Joey, Nov 28, 2026: "as a Super Admin, to be able to view the site as a Free Member,
// Emerging Member, Talent Member, and Studio Member", then "Yes, all five"). The site sends X-View-As: <tier> while a Super
// Admin has picked a level. With the view_as switch on, that request is answered as a plain member of that tier: no team
// rights, the chosen tier for every tier rule (grants and plans aside). Anyone else's header, an unknown tier or the switch
// off changes nothing. Changes are refused while viewing (see index.js).
export const VIEW_AS_TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
// "visitor" (Joey, Nov 29: "add a view as a visitor to the view as list"): the request is answered as a signed-out
// visitor's would be. The session itself is untouched (no sign-out); every change is refused as for the levels.
export const VIEW_AS_LEVELS = ['visitor', ...VIEW_AS_TIERS];
export async function applyViewAs(request, env, actor) {
  const want = request.headers.get('X-View-As');
  if (!want || !actor.signedIn || actor.role !== 'super_admin' || !VIEW_AS_LEVELS.includes(want)) return actor;
  const on = (await env.DB.prepare("select enabled from community_modules where id = 'view_as'").first())?.enabled === 1;
  if (!on) return actor;
  if (want === 'visitor') return Object.freeze({ ...VISITOR, viewAs: 'visitor' });
  return Object.freeze({ id: actor.id, role: 'member', signedIn: true, viewAs: want });
}

/** extend: false skips the rolling extension (the maintenance write-pause, when nothing may be written). */
export async function resolveActor(request, env, { extend = true } = {}) {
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
  if (extend && row.expires_at < new Date(Date.now() + 15 * 86400e3).toISOString()) {
    await env.DB.prepare('update sessions set expires_at = ?2 where token_hash = ?1')
      .bind(hash, new Date(Date.now() + 30 * 86400e3).toISOString()).run();
  }
  return Object.freeze({ id: row.id, role: row.role, signedIn: true });
}
