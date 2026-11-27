// Shared access rules. Every route must name one of these (or its own function); a route without a rule never loads.
// They replace private.is_super_admin(), private.can_moderate() and the "to anon / to authenticated" grants.
export const anyone = Object.assign(() => true, { label: 'anyone' });
export const member = Object.assign((a) => a.signedIn, { label: 'member' });
export const moderator = Object.assign((a) => a.signedIn && (a.role === 'moderator' || a.role === 'super_admin'), { label: 'moderator' });
export const superAdmin = Object.assign((a) => a.signedIn && a.role === 'super_admin', { label: 'super_admin' });
// For rules that depend on the row (author, Space member, ...): checked inside the handler with ownerOr().
export const ownerOr = (fallback) => (a, ownerId) => a.signedIn && (a.id === ownerId || fallback(a));

/**
 * Whether someone may change another person's profile, photo and banner (Joey, Nov 27): only Moderators and the
 * Super Admin, and only for members who aren't staff themselves. Protected: Super Admins, Moderators and Room
 * moderators (Joey's "Room Admin"); Crew and Chapter Admins don't exist yet and join this list when they do.
 * Everyone may edit their own profile (callers check that first).
 */
export async function staffMayEditProfile(env, actorRole, targetId, targetRole) {
  if (actorRole !== 'moderator' && actorRole !== 'super_admin') return false;
  if ((targetRole ?? 'member') !== 'member') return false;
  return !(await env.DB.prepare('select 1 from space_moderators where profile_id = ?1 limit 1').bind(targetId).first());
}
