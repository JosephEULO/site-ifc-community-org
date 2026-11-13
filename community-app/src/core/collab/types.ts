/** Community features II (milestone 9): messages, the Lounge chat, teams, casting calls, jobs and films. */
import type { Member } from '../types';

export type MemberCard = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'> & { isAi?: boolean };

// Direct messages and the Lounge chat -------------------------------------------------------------------------

export interface Conversation {
  id: string;
  member: MemberCard;
  lastBody: string | null;
  lastFromMe: boolean;
  lastMessageAt: string;
  unread: number;
  archived: boolean;
  /** False when they've closed their messages to you or blocked you: you can read, not write. */
  canReply: boolean;
}

export interface DirectMessage { id: string; senderId: string | null; body: string; createdAt: string }

export interface LoungeMessage { id: string; author: MemberCard; body: string; createdAt: string; hidden: boolean }

export const MESSAGE_LIMITS = { body: 2000, lounge: 1000, perTenMinutes: 30, newPerDay: 20, loungePerMinute: 10 } as const;

export interface ChatReportItem {
  where: 'lounge' | 'direct';
  loungeMessageId: string | null;
  directMessageId: string | null;
  author: MemberCard | null;
  body: string;
  reports: { id: string; reason: string; note: string; createdAt: string }[];
}

// Projects & Challenges -----------------------------------------------------------------------------------------

export interface TeamMember { member: MemberCard; role: string; joinedAt: string }

export type JoinRequestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';
export interface JoinRequest { id: string; projectId: string; requester: MemberCard; role: string; message: string; status: JoinRequestStatus; createdAt: string }

export interface ProjectDetail {
  team: TeamMember[];
  /** The owner (or the Super Admin) sees every request; a member sees only their own. */
  requests: JoinRequest[];
  isOwner: boolean;
  isOnTeam: boolean;
  canAskToJoin: boolean;
  /** Why asking to join isn't open to this person, when it isn't. */
  joinBlockedReason: string | null;
}

// Casting calls, jobs and applications ---------------------------------------------------------------------------

export interface CastingCall {
  id: string; projectId: string | null; title: string; roleName: string; description: string; paid: boolean; pay: string;
  shootDates: string; location: string; remote: boolean; applyBy: string | null; status: 'open' | 'closed';
  postedBy: MemberCard | null; createdAt: string;
}
export type NewCastingCall = Pick<CastingCall, 'title' | 'roleName' | 'description' | 'paid' | 'pay' | 'shootDates' | 'location' | 'remote' | 'applyBy'>
  & { projectId?: string | null; status?: CastingCall['status'] };

export type JobKind = 'gig' | 'crew_call';
export interface Job {
  id: string; title: string; kind: JobKind; department: string; rate: string; dates: string; location: string; remote: boolean;
  description: string; applyBy: string | null; status: 'open' | 'filled' | 'closed'; postedBy: MemberCard | null; createdAt: string;
}
export type NewJob = Pick<Job, 'title' | 'kind' | 'department' | 'rate' | 'dates' | 'location' | 'remote' | 'description' | 'applyBy'> & { status?: Job['status'] };

export type ApplicationStatus = 'submitted' | 'shortlisted' | 'declined' | 'hired' | 'withdrawn';
export interface Application {
  id: string; castingCallId: string | null; jobId: string | null; applicant: MemberCard; message: string; link: string | null;
  status: ApplicationStatus; createdAt: string;
}

export const APPLICATION_LABELS: Record<ApplicationStatus, string> = {
  submitted: 'Sent', shortlisted: 'Shortlisted', declined: 'Not this time', hired: 'Hired', withdrawn: 'Withdrawn',
};

// Rough Cuts and the Screening room ---------------------------------------------------------------------------

export type FilmKind = 'rough_cut' | 'screening';
export type FilmAudience = 'members' | 'filmmakers' | 'team';
export type FilmStatus = 'pending' | 'listed' | 'declined' | 'withdrawn';
export interface Film {
  id: string; kind: FilmKind; owner: MemberCard; title: string; logline: string; videoUrl: string; runtimeMinutes: number | null;
  credits: string; feedbackWanted: string; audience: FilmAudience; challengeId: string | null; status: FilmStatus; reviewNote: string | null;
  createdAt: string; listedAt: string | null; votes: number; votedByMe: boolean; awards: { id: string; title: string }[];
}
export interface NewFilm {
  kind: FilmKind; title: string; logline: string; videoUrl: string; runtimeMinutes: number | null; credits: string; feedbackWanted: string;
  audience: FilmAudience; challengeId: string | null; consentRights: boolean; consentPeople: boolean;
}
export interface FilmFeedback { id: string; author: MemberCard; body: string; atSeconds: number | null; createdAt: string; hidden: boolean }

export const AUDIENCE_LABELS: Record<FilmAudience, string> = {
  members: 'All members', filmmakers: 'Filmmaker tier and up', team: 'Only me and the moderators',
};

/** "1:05" or "1:02:03" from seconds, and back. */
export function formatTimecode(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
export function parseTimecode(t: string): number | null {
  const parts = t.trim().split(':');
  if (!t.trim() || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const n = parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  return n <= 18000 ? n : null;
}
