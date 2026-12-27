/** What the screens show. Both sources (made-up sample members, the community's data service) answer in these shapes. */
export type Picture = number | { uri: string } | null;
export type ReactionKind = 'heart' | 'applause' | 'insight';
export const REACTIONS: ReactionKind[] = ['heart', 'applause', 'insight'];

export interface Member {
  id: string; handle: string; name: string; photo: Picture;
  /** The primary role's title as the member shows it, and its color. Empty when they haven't picked one. */
  role: string; roleColor: string;
  location: string; bio: string; skills: string[]; openToCollaborate: boolean; verified: boolean; online: boolean;
  joinedYear: number | null;
}
export interface Room {
  id: string; slug: string; name: string; tagline: string; description: string; cover: Picture;
  memberCount: number; joined: boolean; hasNew: boolean; isPrivate: boolean; /** False for the Lounge and the Lab, which the service never lets anyone leave. */ canLeave: boolean; topics: string[]; faces: Pick<Member, 'id' | 'name' | 'photo'>[];
}
export interface Comment { id: string; author: Member; body: string; createdAt: string }
export interface Post {
  id: string; author: Member; room: { id: string; name: string } | null; title: string | null; body: string;
  image: { picture: Picture; path?: string; alt: string; ratio: number } | null;
  /** What the post holds that the app can't show yet, in words: a video, more pictures. */
  more: string;
  createdAt: string; pinned: boolean; counts: Record<ReactionKind, number>; mine: ReactionKind[]; comments: Comment[];
}
export interface Conversation { id: string; member: Member; lastBody: string; lastFromMe: boolean; lastAt: string; unread: boolean; canReply: boolean; archived: boolean }
export interface Message { id: string; fromMe: boolean; body: string; hasPhoto: boolean; createdAt: string }
export interface Viewer { member: Member; isSuperAdmin: boolean; roomIds: string[] }
/** The community's own module switches, by id. A module with no entry isn't here. */
export type Switches = Record<string, boolean>;

export type Result<T> = { ok: true; value: T } | { ok: false; message: string; code: string; status?: number };
