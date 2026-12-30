/** Live (milestone 9b, plan section 2l items 11 and 12): embedded streams, join links, and camera groundwork. */
import { t } from '@/core/i18n';
import type { MemberCard } from '../collab/types';

export type LiveKind = 'embed' | 'join' | 'camera';

export interface LiveSession {
  id: string;
  space: { id: string; name: string; slug: string };
  host: MemberCard | null;
  /** The event this session is for, when it was started from one (its date tile shows LIVE too). */
  eventId?: string | null;
  kind: LiveKind;
  /**
   * youtube, vimeo, facebook, twitch, streamyard, hls or video (players); zoom, riverside, meet or other (join links);
   * cloudflare_stream, cloudflare_realtime, agora or zoom for the camera.
   */
  provider: string | null;
  title: string;
  description: string;
  status: 'live' | 'ended';
  startedAt: string;
  endedAt: string | null;
  /** The link, rebuilt from the stream's id. Null for people who may not watch (below Live's tier). */
  url: string | null;
  replayUrl: string | null;
  resourceId: string | null;
}

export interface LiveMessage { id: string; author: MemberCard | null; kind: 'chat' | 'question'; body: string; createdAt: string; answered: boolean; hidden: boolean }

export interface LiveAccess {
  /** Signed in with Live's tier: may watch and take part. */
  watch: boolean;
  goLive: boolean;
  goLiveCamera: boolean;
  /** Camera Live can start: switched on by the Super Admin, and the chosen provider's keys are on the server (LIVE-003). */
  cameraConnected: boolean;
  /** Cloudflare Realtime is the provider and this month's Live video is used up (LIVE-004). */
  cameraAtCap: boolean;
  cameraProvider: CameraProvider;
  cameraMinutesLeft: number;
}

/** 'other': any https link, when the Super Admin chose the Other provider (it then takes the camera's place). */
export interface NewLiveSession { spaceId: string; kind: 'link' | 'camera' | 'other'; link: string; title: string; description: string }

export type CameraHosts = 'same_as_embedded' | 'moderators' | 'super_admin';
/**
 * Cloudflare Stream Live is the default; the Super Admin can switch to Agora (Joey, 2026-11-13), Zoom (the Video SDK) or
 * Other, where hosts paste any https link instead of using the camera (Joey, 2026-11-14).
 */
export type CameraProvider = 'cloudflare_stream' | 'cloudflare_realtime' | 'agora' | 'zoom' | 'other';
export const CAMERA_PROVIDERS: readonly CameraProvider[] = ['cloudflare_stream', 'cloudflare_realtime', 'agora', 'zoom', 'other'];
export const CAMERA_PROVIDER_LABELS: Record<CameraProvider, string> = {
  cloudflare_stream: 'Cloudflare Stream Live (default)',
  cloudflare_realtime: 'Cloudflare Realtime (free up to the monthly limit)',
  agora: 'Agora',
  zoom: 'Zoom (Video SDK)',
  other: 'Other: hosts paste any https link',
};
export const asCameraProvider = (v: unknown): CameraProvider => (CAMERA_PROVIDERS.includes(v as CameraProvider) ? v as CameraProvider : 'cloudflare_stream');
export interface LiveSettings {
  cameraHosts: CameraHosts;
  cameraProvider: CameraProvider;
  /** Off until the Super Admin switches it on, after the provider's server secrets are set. */
  cameraOn: boolean;
  monthlyMinuteCeiling: number;
  warnAtPercent: number;
  /** Null: keep every replay; nothing is deleted on its own. */
  replayRetentionDays: number | null;
  /** Meetings: group video in a Space (Zoom Video SDK). Off until switched on. */
  meetingsOn: boolean;
  /** The most people in one meeting at a time, 2 to 200. */
  meetingParticipantCap: number;
  /** Meetings' video: Zoom (the default) or Cloudflare Realtime (used once its module is on with keys). */
  meetingProvider: MeetingProvider;
  /** Cloudflare Realtime: the site's own monthly cap, in GB (the first 1,000 GB a month are free), and when to warn. */
  realtimeMonthlyGbCap: number;
  realtimeWarnPercent: number;
  /** Live from the camera over Cloudflare Realtime (LIVE-004): its part of the cap above, in GB, and the most people watching one session. */
  liveMonthlyGbCap: number;
  liveViewerLimit: number;
}
export interface LiveUsage {
  settings: LiveSettings; minutesThisMonth: number; nearLimit: boolean; atLimit: boolean;
  /** Cloudflare Realtime this month: the site's estimate, in GB. */
  realtimeGbThisMonth: number; realtimeOn: boolean; realtimeNearCap: boolean; realtimeAtCap: boolean;
  /** Live's part of that, and calls and Meetings together. */
  liveGbThisMonth: number; otherGbThisMonth: number; liveNearCap: boolean; liveAtCap: boolean;
}

export const DEFAULT_LIVE_SETTINGS: LiveSettings = { cameraHosts: 'same_as_embedded', cameraProvider: 'cloudflare_stream', cameraOn: false, monthlyMinuteCeiling: 10000, warnAtPercent: 80, replayRetentionDays: null, meetingsOn: false, meetingParticipantCap: 10, meetingProvider: 'zoom', realtimeMonthlyGbCap: 800, realtimeWarnPercent: 80, liveMonthlyGbCap: 400, liveViewerLimit: 100 };
/** The most the viewer limit can be set to. */
export const LIVE_VIEWERS_MAX = 500;
/** Cloudflare Realtime's free amount each month, in GB. */
export const REALTIME_FREE_GB = 1000;

export const CAMERA_HOST_LABELS: Record<CameraHosts, string> = {
  same_as_embedded: 'Same as embedded Live (the Super Admin, community moderators and a Room’s moderators)',
  moderators: 'Community moderators and the Super Admin',
  super_admin: 'Only the Super Admin',
};

export const LIVE_LIMITS = { title: 120, description: 1000, message: 500, perMinute: 10 } as const;

export function liveSessionProblems(input: NewLiveSession): string[] {
  const out: string[] = [];
  const title = input.title.trim();
  if (title.length < 3 || title.length > LIVE_LIMITS.title) out.push(t('core:Live.sessionTitle'));
  if (input.description.length > LIVE_LIMITS.description) out.push(t('core:Live.description'));
  return out;
}

// Meetings: group video in a Space ----------------------------------------------------------------------------------

export interface Meeting {
  id: string;
  space: { id: string; name: string; slug: string };
  host: MemberCard | null;
  title: string;
  description: string;
  startsAt: string;
  status: 'scheduled' | 'live' | 'ended';
  startedAt: string | null;
  endedAt: string | null;
  /** People in it now (live meetings only). */
  inCall: number;
  /**
   * A private call started from a 1:1 chat in Messages (Studio, Joey 2026-11-15): only these two members can see or join it.
   * Private calls belong to no Space, so `space` is a stand-in with an empty id and slug.
   */
  privateFor?: string[];
}

/** Calls from a 1:1 chat: switched on with Meetings (Admin, Live), and only for people with Live's tier. */
export interface CallAccess {
  /** Meetings (the group video provider) are switched on. */
  on: boolean;
  /** This member may start a call (Live's tier, not an AI account). */
  canCall: boolean;
}
export type CallKind = 'voice' | 'video';
export const CALLS_OFF_NOTE = 'Calls aren’t switched on yet.';
/** CALLS_OFF_NOTE in the member's language, for screens. */
export const callsOffNote = () => t('core:Live.callsOff');
/** The stand-in "Space" a private call shows. */
export const PRIVATE_CALL_SPACE = { id: '', name: 'Private call', slug: '' } as const;

export interface MeetingAccess {
  meetingsOn: boolean;
  /** May schedule and start meetings in this Space. */
  canHost: boolean;
  participantCap: number;
  /** Has Live's tier (meetings' hosts and moderators can join without it). */
  canJoinTier: boolean;
  /** Which video service meetings use: Zoom, or Cloudflare Realtime once its module is on (Admin, Live and Modules). */
  provider: MeetingProvider;
}

export type MeetingProvider = 'zoom' | 'cloudflare_realtime';
export const MEETING_PROVIDER_LABELS: Record<MeetingProvider, string> = { zoom: 'Zoom (Video SDK)', cloudflare_realtime: 'Cloudflare Realtime' };

export interface NewMeeting { spaceId: string; title: string; description: string; /** Null: start now. */ startsAt: string | null }

export const MEETING_CAP = { min: 2, max: 200 } as const;

export function meetingProblems(input: NewMeeting, now = Date.now()): string[] {
  const out: string[] = [];
  const title = input.title.trim();
  if (title.length < 3 || title.length > LIVE_LIMITS.title) out.push(t('core:Live.meetingTitle'));
  if (input.description.length > LIVE_LIMITS.description) out.push(t('core:Live.description'));
  if (input.startsAt !== null) {
    const at = new Date(input.startsAt).getTime();
    if (!Number.isFinite(at) || at < now - 5 * 60_000 || at > now + 366 * 86_400_000) out.push(t('core:Live.meetingTime'));
  }
  return out;
}

// Other links ---------------------------------------------------------------------------------------------------------

export type OtherLink = { kind: 'embed'; provider: 'hls' | 'video'; url: string } | { kind: 'join'; provider: 'other'; url: string };

/**
 * An "Other" link, as the database checks it (private.other_live_link): https only, a real host name, no sign-in part,
 * quotes, spaces or brackets, 500 characters at most. HLS streams (.m3u8) and video files play in the page; anything
 * else gets a "Join live" button, because the page never frames a site it doesn't know.
 */
export function otherLiveLink(raw: string): OtherLink | null {
  const u = raw.trim();
  if (u.length > 500) return null;
  if (!/^https:\/\/([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(:[0-9]{2,5})?(\/[^\s\p{Cc}<>"'`\\]*)?$/u.test(u)) return null;
  const path = u.split('#')[0]!.split('?')[0]!.toLowerCase();
  if (path.endsWith('.m3u8')) return { kind: 'embed', provider: 'hls', url: u };
  if (/\.(mp4|webm|m4v|mov)$/.test(path)) return { kind: 'embed', provider: 'video', url: u };
  return { kind: 'join', provider: 'other', url: u };
}
