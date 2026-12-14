/**
 * Green Rooms (switch green_rooms, off to start; cloudflare/data/src/modules/greenRooms.js). When someone becomes a member
 * through a member's invite link, that member gets one Room of their own, "<name>'s Green Room", and everyone who joins
 * through their link is added to it. It's a Room with the "Application only" visibility: others ask to join and the host
 * (or a Super Admin) approves by hand.
 */
export type GreenRoomRequestStatus = 'waiting' | 'accepted' | 'declined' | 'withdrawn';

export interface GreenRoomRequest {
  id: string;
  message: string | null;
  createdAt: string;
  member: { id: string; handle: string; displayName: string };
}

/** A Green Room as its page reads it. */
export interface GreenRoomState {
  spaceId: string;
  host: { id: string; handle: string; displayName: string } | null;
  /** The switch, as the data service sees it. */
  on: boolean;
  isHost: boolean;
  /** The host or a Super Admin: answers requests. */
  canManage: boolean;
  isMember: boolean;
  /** In the room because they joined through the host's link: the page shows the join note. */
  addedAutomatically: boolean;
  myRequest: GreenRoomRequestStatus | null;
  /** Waiting requests, for those who answer them; empty for everyone else. */
  requests: GreenRoomRequest[];
}
