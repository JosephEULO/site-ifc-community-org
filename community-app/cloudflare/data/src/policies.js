// Shared access rules. Every route must name one of these (or its own function); a route without a rule never loads.
// They replace private.is_super_admin(), private.can_moderate() and the "to anon / to authenticated" grants.
export const anyone = Object.assign(() => true, { label: 'anyone' });
export const member = Object.assign((a) => a.signedIn, { label: 'member' });
export const moderator = Object.assign((a) => a.signedIn && (a.role === 'moderator' || a.role === 'super_admin'), { label: 'moderator' });
export const superAdmin = Object.assign((a) => a.signedIn && a.role === 'super_admin', { label: 'super_admin' });
/**
 * The owner's rule (Joseph, Dec 13, 2026): "Super Admin has god rights all over the Indie Film Collective ecosystem, I do
 * not need to be member or admin of a group, room, space, event, challenge to be able to modify it." Every check that
 * lets in the owner, author, host, member or moderator of a thing also lets in the Super Admin, without making them a
 * member of it. Works on an actor or a viewer (posts.js viewerOf). View as: the actor is a plain member then, so false.
 * Not opened by it: secret ballots (who voted for what) and one member's privacy from another (DMs, blocks).
 */
export const superAdminPasses = (a) => Boolean(a?.signedIn && !a.viewAs && (a.superAdmin === true || a.role === 'super_admin'));
/** owns: the person the thing belongs to (an id or a list of ids), or the Super Admin. */
export const ownsOrSuperAdmin = (a, owners) => Boolean(a?.signedIn && ([].concat(owners).includes(a.id) || superAdminPasses(a)));

// For rules that depend on the row (author, Space member, ...): checked inside the handler with ownerOr().
export const ownerOr = (fallback) => (a, ownerId) => a.signedIn && (a.id === ownerId || fallback(a));

/**
 * Whether someone may change another person's profile, photo and banner (Joey, Nov 27): Moderators, only for members
 * who aren't staff themselves. Protected from Moderators: Super Admins, Moderators and Room moderators (Joey's "Room
 * Admin"); Crew and Chapter Admins don't exist yet and join this list when they do. The Super Admin edits everyone's,
 * staff included (SA-001, owner, Dec 22, 2026: "Super Admin can edit everything on the site, members profiles, ...").
 * View as: the actor's role is then 'member' or 'moderator' (actor.js applyViewAs), never 'super_admin'.
 * Everyone may edit their own profile (callers check that first). Callers write the audit line.
 */
export async function staffMayEditProfile(env, actorRole, targetId, targetRole) {
  if (actorRole === 'super_admin') return true;
  if (actorRole !== 'moderator') return false;
  if ((targetRole ?? 'member') !== 'member') return false;
  return !(await env.DB.prepare('select 1 from space_moderators where profile_id = ?1 limit 1').bind(targetId).first());
}
