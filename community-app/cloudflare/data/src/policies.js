// Shared access rules. Every route must name one of these (or its own function); a route without a rule never loads.
// They replace private.is_super_admin(), private.can_moderate() and the "to anon / to authenticated" grants.
export const anyone = Object.assign(() => true, { label: 'anyone' });
export const member = Object.assign((a) => a.signedIn, { label: 'member' });
export const moderator = Object.assign((a) => a.signedIn && (a.role === 'moderator' || a.role === 'super_admin'), { label: 'moderator' });
export const superAdmin = Object.assign((a) => a.signedIn && a.role === 'super_admin', { label: 'super_admin' });
// For rules that depend on the row (author, Space member, ...): checked inside the handler with ownerOr().
export const ownerOr = (fallback) => (a, ownerId) => a.signedIn && (a.id === ownerId || fallback(a));
