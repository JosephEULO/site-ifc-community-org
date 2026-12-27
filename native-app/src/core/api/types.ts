import type { Comment, Conversation, Member, Message, Picture, Post, ReactionKind, Result, Room, Switches, Viewer } from '../types';

/** Everything the screens may ask for. One door, two sources: sample.ts and live.ts. */
export interface Api {
  kind: 'sample' | 'live';
  switches(): Promise<Switches>;
  startCode(email: string): Promise<Result<true>>;
  /** Answers the session token; the caller keeps it (see state/session.ts). */
  verifyCode(email: string, code: string): Promise<Result<string>>;
  signOut(): Promise<void>;
  viewer(): Promise<Viewer | null>;
  feed(roomId?: string): Promise<Post[]>;
  react(postId: string, kind: ReactionKind): Promise<Result<Post>>;
  comment(postId: string, body: string): Promise<Result<Comment>>;
  publish(body: string, audience: string): Promise<Result<Post>>;
  rooms(): Promise<Room[]>;
  setJoined(roomId: string, joined: boolean): Promise<Result<true>>;
  members(query: string): Promise<Member[]>;
  /** Null when there is no such member for this viewer. Any other trouble is an error, so it is never told as a fact about a person. */
  member(id: string): Promise<Member | null>;
  /** The service's own rule: a member takes messages from everyone, from people they share a Room or connection with, or nobody. */
  canMessage(memberId: string): Promise<boolean>;
  /** Archived ones too: the list leaves them out, but opening a member shows what was said before. */
  conversations(): Promise<Conversation[]>;
  messages(conversationId: string): Promise<Message[]>;
  send(memberId: string, body: string): Promise<Result<string>>;
  markRead(conversationId: string): Promise<void>;
  /** A short-lived link to a picture only members may see; null when it can't be shown. */
  privatePicture(path: string): Promise<Picture>;
}
