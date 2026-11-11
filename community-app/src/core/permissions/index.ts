/**
 * Access policy. Every read in the mock API goes through these rules, so hidden content
 * never reaches the screen for the wrong account (not just hidden by the UI).
 * In Phase 2 the same rules move to the server; this module is the reference.
 */
import type { CommunityEvent, Member, Post, Space, Viewer } from '../types';

export function isSignedIn(viewer: Viewer): boolean {
  return viewer.member !== null;
}

export function isSuperAdmin(viewer: Viewer): boolean {
  return viewer.member?.platformRole === 'super_admin';
}

export function isSpaceMember(viewer: Viewer, spaceId: string): boolean {
  return viewer.spaceIds.includes(spaceId);
}

export function canReadPost(viewer: Viewer, post: Post): boolean {
  switch (post.visibility.kind) {
    case 'public':
      return true;
    case 'members':
      return isSignedIn(viewer);
    case 'space':
      // Space content requires actual membership. For Indie Film Lab, membership exists only
      // after a super-admin approval; a pending application is not access.
      return isSpaceMember(viewer, post.visibility.spaceId);
  }
}

/** Can the viewer see that a Space exists (directory listing, preview page)? */
export function canDiscoverSpace(viewer: Viewer, space: Space): boolean {
  if (space.visibility === 'private') return isSpaceMember(viewer, space.id) || isSuperAdmin(viewer);
  return true; // public, members-only and application-only Spaces are discoverable
}

/** Can the viewer read and post inside a Space? */
export function canParticipateInSpace(viewer: Viewer, space: Space): boolean {
  switch (space.visibility) {
    case 'public':
      return isSignedIn(viewer);
    case 'members':
      return isSignedIn(viewer);
    case 'private':
    case 'application':
      return isSpaceMember(viewer, space.id);
  }
}

export function canAccessAdmin(viewer: Viewer): boolean {
  return isSuperAdmin(viewer);
}

/** Space moderators (listed on the Space) and the super-admin look after a Space. */
export function canManageSpace(viewer: Viewer, space: Space): boolean {
  if (isSuperAdmin(viewer)) return true;
  const me = viewer.member?.id;
  return Boolean(me && space.moderatorIds?.includes(me));
}

/** A member changes their own profile pictures; the super-admin can change anyone's. */
export function canEditMemberImages(viewer: Viewer, member: Member): boolean {
  return isSuperAdmin(viewer) || viewer.member?.id === member.id;
}

/** Events: whoever created it, the moderators of its Space, and the super-admin. */
export function canManageEvent(viewer: Viewer, event: CommunityEvent, space?: Space): boolean {
  if (isSuperAdmin(viewer)) return true;
  const me = viewer.member?.id;
  if (!me) return false;
  if (event.createdBy === me) return true;
  return Boolean(space && space.moderatorIds?.includes(me));
}
