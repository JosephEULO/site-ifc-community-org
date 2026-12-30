/**
 * Access policy. Every read in the mock API goes through these rules, so hidden content
 * never reaches the screen for the wrong account (not just hidden by the UI).
 * In Phase 2 the same rules move to the server; this module is the reference.
 */
import type { CommunityEvent, Member, Post, Space, Viewer } from '../types';
import { viewAsRoleFor, viewAsTierFor } from '../viewAs';

/**
 * While a Super Admin views the site as a member level (core/viewAs), every role check below answers as it would for a
 * plain member of that tier, so admin and moderator links, buttons and menus go away. Ownership (your own posts, events
 * and profile) still counts. The View as switcher and banner use isRealSuperAdmin instead.
 * Viewing as a role (SA-001): Moderator answers as a community Moderator (canModerate), Space Admin as the moderator of
 * every Space (canManageSpace and friends), Sponsor as a plain member. Never as the Super Admin.
 */
const viewingAs = (viewer: Viewer): boolean => viewAsTierFor(viewer.member?.id) !== null;
const viewingAsRole = (viewer: Viewer, role: 'moderator' | 'space_admin'): boolean => viewAsRoleFor(viewer.member?.id) === role;

export function isSignedIn(viewer: Viewer): boolean {
  return viewer.member !== null;
}

/** The account's real role, even while it views the site as a member level: only for View as itself (its menu and banner). */
export function isRealSuperAdmin(viewer: Viewer): boolean {
  return viewer.member?.platformRole === 'super_admin';
}

export function isSuperAdmin(viewer: Viewer): boolean {
  return isRealSuperAdmin(viewer) && !viewingAs(viewer);
}

/** Community moderators (made by the super-admin) and the super-admin: hide, pin and edit posts, change pictures. */
export function canModerate(viewer: Viewer): boolean {
  if (viewingAs(viewer)) return viewingAsRole(viewer, 'moderator');
  const role = viewer.member?.platformRole;
  return role === 'moderator' || role === 'super_admin';
}

/** @everyone notifies every member who can read the post: admins and moderators only (Joey, 2026-11-14). */
export function canMentionEveryone(member: (Pick<Member, 'platformRole'> & { id?: string }) | null | undefined): boolean {
  if (viewAsTierFor(member?.id)) return viewAsRoleFor(member?.id) === 'moderator';
  return member?.platformRole === 'moderator' || member?.platformRole === 'super_admin';
}

/**
 * Hide and restore posts and comments: community moderators and the super-admin anywhere, and a Space's
 * own moderators inside that Space (Joey, option B). Editing other people's words and pinning stay with
 * community moderators and the super-admin.
 */
export function canModerateInSpace(viewer: Viewer, space: Pick<Space, 'moderatorIds'> | undefined): boolean {
  if (canModerate(viewer)) return true;
  if (viewingAsRole(viewer, 'space_admin')) return true;
  const me = viewer.member?.id;
  return Boolean(me && !viewingAs(viewer) && space?.moderatorIds?.includes(me));
}

export function isSpaceMember(viewer: Viewer, spaceId: string): boolean {
  return viewer.spaceIds.includes(spaceId);
}

/**
 * Inside a Room the way a member is, even without a membership row: its members, its own moderators (its "Room Admin")
 * and Super Admins (Joey, Nov 29: "I am the admin for Indie film lab section. its asking me to Apply to Join the Lab").
 * They never see Join or Apply and they see the members-only content; member counts and "My Rooms" still count real
 * members only. View as drops it, like every other team right. The server holds the same rule (posts.js insideSpaceSql).
 */
export function isSpaceInsider(viewer: Viewer, space: Pick<Space, 'id' | 'moderatorIds'>): boolean {
  if (isSpaceMember(viewer, space.id)) return true;
  if (canManageSpace(viewer, space)) return true;
  return Boolean(viewer.member && !viewingAs(viewer) && viewer.moderatedSpaceIds?.includes(space.id));
}

/** Looks after a Room without being one of its members: shown as the Room's admin, never offered Join or Apply. */
export function isSpaceStaffOnly(viewer: Viewer, space: Pick<Space, 'id' | 'moderatorIds'>): boolean {
  return !isSpaceMember(viewer, space.id) && isSpaceInsider(viewer, space);
}

export function canReadPost(viewer: Viewer, post: Post): boolean {
  switch (post.visibility.kind) {
    case 'public':
      return true;
    case 'members':
      return isSignedIn(viewer);
    case 'space':
      // Space content requires membership, or looking after the Room (its moderators and Super Admins). For Indie Film
      // Lab, membership exists only after a super-admin approval; a pending application is not access.
      return isSpaceInsider(viewer, { id: post.visibility.spaceId });
  }
}

/** Can the viewer see that a Space exists (directory listing, preview page)? */
export function canDiscoverSpace(viewer: Viewer, space: Space): boolean {
  if (space.visibility === 'private') return isSpaceInsider(viewer, space);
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
      return isSpaceInsider(viewer, space);
  }
}

export function canAccessAdmin(viewer: Viewer): boolean {
  return isSuperAdmin(viewer);
}

/** Space moderators (listed on the Space) and the super-admin look after a Space. */
export function canManageSpace(viewer: Viewer, space: Pick<Space, 'moderatorIds'>): boolean {
  if (isSuperAdmin(viewer)) return true;
  if (viewingAsRole(viewer, 'space_admin')) return true;
  const me = viewer.member?.id;
  return Boolean(me && !viewingAs(viewer) && space.moderatorIds?.includes(me));
}

/**
 * Staff profiles nobody else edits (Joey, Nov 27): Super Admins, Moderators and Room moderators (his "Room Admin").
 * Crew and Chapter Admins join this when those roles exist. The server holds the same rule.
 */
export function isEditProtected(member: Pick<Member, 'platformRole' | 'moderatesRoom'>): boolean {
  return (member.platformRole ?? 'member') !== 'member' || member.moderatesRoom === true;
}

/**
 * Members change their own pictures; Moderators change members' pictures, never other staff's (Joey, Nov 27). The Super
 * Admin changes everyone's, staff included (SA-001, owner, Dec 22, 2026: "Super Admin can edit everything on the site,
 * members profiles, ..."). The server checks it again and logs it.
 */
export function canEditMemberImages(viewer: Viewer, member: Pick<Member, 'id' | 'platformRole' | 'moderatesRoom'>): boolean {
  if (viewer.member?.id === member.id) return true;
  if (isSuperAdmin(viewer)) return true;
  return canModerate(viewer) && !isEditProtected(member);
}

/**
 * Editing a member's profile (basics, roles, portfolio): the member themselves, Moderators for members who aren't staff
 * themselves (Joey, Nov 27), and the Super Admin for everyone (SA-001). AI guides are edited in Admin, Guides, and a deleted member's
 * profile stays as it is. Sign-in details are separate (Super Admin only).
 */
export function canEditMemberProfile(viewer: Viewer, member: Pick<Member, 'id' | 'platformRole' | 'isAi' | 'deletedAt' | 'moderatesRoom'>): boolean {
  const me = viewer.member;
  if (!me) return false;
  if (me.id === member.id) return true;
  if (member.isAi || member.deletedAt) return false;
  // SA-001: the Super Admin edits every member's profile, staff (Moderators, Room Admins, Super Admins) included.
  if (isSuperAdmin(viewer)) return true;
  return canModerate(viewer) && !isEditProtected(member);
}

/** Changing a member's sign-in email or password: the Super Admin only, through the server (Joey, 2026-11-14). */
export function canManageSignIn(viewer: Viewer, member: Pick<Member, 'id' | 'isAi' | 'deletedAt'>): boolean {
  return isSuperAdmin(viewer) && viewer.member?.id !== member.id && !member.isAi && !member.deletedAt;
}

/**
 * Creating and editing Events, Projects and Challenges: community moderators and the super-admin
 * (Joey, 2026-11-12). Deleting isn't part of this.
 */
export function canManageCommunityContent(viewer: Viewer): boolean {
  return canModerate(viewer);
}

/** Events: whoever created it, the moderators of its Space, community moderators and the super-admin. */
export function canManageEvent(viewer: Viewer, event: CommunityEvent, space?: Space): boolean {
  if (canManageCommunityContent(viewer)) return true;
  const me = viewer.member?.id;
  if (!me) return false;
  if (event.createdBy === me) return true;
  if (space && viewingAsRole(viewer, 'space_admin')) return true;
  return Boolean(space && !viewingAs(viewer) && space.moderatorIds?.includes(me));
}

/** Space banners and pictures: the Space's own moderators, community moderators and the super-admin (Joey, 2026-11-12). */
export function canEditSpacePictures(viewer: Viewer, space: Space): boolean {
  return canManageSpace(viewer, space) || canModerate(viewer);
}

/**
 * A Space's About text and its Admin tab (banner, picture, slides, the picture-over-banner switch):
 * the same people who change its pictures (Joey, 2026-11-12). Its name, visibility, moderators and
 * modules stay Super Admin only (Admin, Spaces).
 */
export function canEditSpaceAbout(viewer: Viewer, space: Space): boolean {
  return canEditSpacePictures(viewer, space);
}

/** Event banners and pictures: whoever can manage the event, plus community moderators (Joey, 2026-11-12). */
export function canEditEventPictures(viewer: Viewer, event: CommunityEvent, space?: Space): boolean {
  return canManageEvent(viewer, event, space) || canModerate(viewer);
}
