// Who is asking. The browser sends "Authorization: Bearer <session token>"; only its SHA-256 is stored in D1.
// This is the seam where the sign-in library (Better Auth or another) plugs in once Joey picks it.
import { touchActivity } from './modules/hibernation.js';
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
// Roles (SA-001, owner, Dec 22, 2026: "In my Profile VIEW AS, I need a View as Moderator, and a View as Sponsor, and a View
// as Space Admin"). Look-only, like the levels; each is answered at the free tier (community) for tier rules, with the role
// put in place of the Super Admin's: moderator = a community Moderator (platform_role 'moderator'); sponsor = a member with
// the Sponsor role category (ROLES-002), which carries no rights, so a plain member; space_admin = a Space's own moderator
// (space_moderators, the owner's "Room Admin"), previewed as the moderator of every Space (posts.js viewerOf).
export const VIEW_AS_ROLES = ['moderator', 'sponsor', 'space_admin'];
export const VIEW_AS_LEVELS = ['visitor', ...VIEW_AS_TIERS, ...VIEW_AS_ROLES];
// Collective+ Talent & Creator (src/modules/collectivePlus.js) can be viewed as only while collective_plus is on.
export const VIEW_AS_PLUS = 'talent_creator';
export async function applyViewAs(request, env, actor) {
  const want = request.headers.get('X-View-As');
  if (!want || !actor.signedIn || actor.role !== 'super_admin' || !(VIEW_AS_LEVELS.includes(want) || want === VIEW_AS_PLUS)) return actor;
  const on = (await env.DB.prepare("select enabled from community_modules where id = 'view_as'").first())?.enabled === 1;
  if (!on) return actor;
  if (want === VIEW_AS_PLUS && (await env.DB.prepare("select enabled from community_modules where id = 'collective_plus'").first())?.enabled !== 1) return actor;
  if (want === 'visitor') return Object.freeze({ ...VISITOR, viewAs: 'visitor' });
  if (VIEW_AS_ROLES.includes(want)) {
    return Object.freeze({ id: actor.id, role: want === 'moderator' ? 'moderator' : 'member', signedIn: true, viewAs: 'community', viewAsRole: want });
  }
  return Object.freeze({ id: actor.id, role: 'member', signedIn: true, viewAs: want });
}

// Audit M3: a session is also refused once it is SESSION_MAX_DAYS old (default 90, the owner's choice), counted from when it was made, however
// often it was renewed. The rolling renewal never moves expires_at past that point, so a stolen token can't be kept alive.
export const DEFAULT_SESSION_MAX_DAYS = 90;
export function sessionMaxDays(env) {
  const n = Number(env?.SESSION_MAX_DAYS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SESSION_MAX_DAYS;
}
/** The last moment a session made at createdAt may be used (ISO). An unreadable createdAt counts as long ago. */
export function sessionHardEnd(env, createdAt) {
  const t = Date.parse(createdAt);
  return new Date((Number.isFinite(t) ? t : 0) + sessionMaxDays(env) * 86400e3).toISOString();
}
// A request that carried a token for a session that has ended (idle 30 days, or older than SESSION_MAX_DAYS) is answered as
// a visitor; a route that needs sign-in then says "session_expired", so the app can send the member to sign in again.
export const EXPIRED_VISITOR = Object.freeze({ ...VISITOR, sessionExpired: true });

/** extend: false skips the rolling extension and the clean-up (the maintenance write-pause, when nothing may be written). */
export async function resolveActor(request, env, { extend = true } = {}) {
  const auth = request.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_\-\.]{32,512})$/.exec(auth);
  if (!m) return VISITOR;
  const hash = await sha256Hex(m[1]);
  // hibernation_on rides along in the same read (no extra D1 query): the account_hibernation switch, as hibernationOn
  // reads it (a missing row reads as off).
  const row = await env.DB.prepare(
    `select p.id, p.platform_role as role, s.*,
       (select enabled from community_modules where id = 'account_hibernation') as hibernation_on
     from sessions s join profiles p on p.id = s.profile_id
     where s.token_hash = ?1 and p.is_ai = 0 and p.is_demo = 0`
  ).bind(hash).first();
  if (!row) return VISITOR; // no session (signed out, or never one), or a demo person's or AI guide's (they never sign in)
  const now = new Date().toISOString();
  const hardEnd = sessionHardEnd(env, row.created_at);
  if (row.expires_at <= now || hardEnd <= now) {
    if (extend) await env.DB.prepare('delete from sessions where token_hash = ?1').bind(hash).run();
    return EXPIRED_VISITOR;
  }
  // Rolling 30-day sessions: extended at most about twice a month, so reads rarely cost a write; never past the hard end.
  if (extend && row.expires_at < new Date(Date.now() + 15 * 86400e3).toISOString()) {
    const rolled = new Date(Date.now() + 30 * 86400e3).toISOString();
    const next = rolled < hardEnd ? rolled : hardEnd;
    if (next > row.expires_at) await env.DB.prepare('update sessions set expires_at = ?2 where token_hash = ?1').bind(hash, next).run();
  }
  // Account hibernation (migrations/0058): the day this session was last used, written at most once a day, records the
  // member's activity and wakes a hibernated account. s.* reads seen_on only once that migration has added it. Only while
  // account_hibernation is on: with it off nothing extra is written (no seen_on, no member_activity), as before it existed.
  const today = now.slice(0, 10);
  if (extend && row.hibernation_on === 1 && 'seen_on' in row && row.seen_on !== today) {
    try {
      await env.DB.prepare('update sessions set seen_on = ?2 where token_hash = ?1').bind(hash, today).run();
      await touchActivity(env, row.id, now);
    } catch (e) {
      console.error('session seen_on:', e?.message ?? e);
    }
  }
  return Object.freeze({ id: row.id, role: row.role, signedIn: true });
}
