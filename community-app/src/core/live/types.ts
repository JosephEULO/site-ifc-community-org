/** Live (milestone 9b, plan section 2l items 11 and 12): embedded streams, join links, and camera groundwork. */
import type { MemberCard } from '../collab/types';

export type LiveKind = 'embed' | 'join' | 'camera';

export interface LiveSession {
  id: string;
  space: { id: string; name: string; slug: string };
  host: MemberCard | null;
  kind: LiveKind;
  /** youtube, vimeo, facebook, twitch, streamyard; zoom, riverside, meet; cloudflare_stream or agora for the camera. */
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
  /** Camera Live is switched on (the Super Admin does that once the provider's server secrets are set). */
  cameraConnected: boolean;
  cameraProvider: CameraProvider;
  cameraMinutesLeft: number;
}

export interface NewLiveSession { spaceId: string; kind: 'link' | 'camera'; link: string; title: string; description: string }

export type CameraHosts = 'same_as_embedded' | 'moderators' | 'super_admin';
/** Cloudflare Stream Live is the default; Agora is the alternative the Super Admin can switch to (Joey, 2026-11-13). */
export type CameraProvider = 'cloudflare_stream' | 'agora';
export const CAMERA_PROVIDER_LABELS: Record<CameraProvider, string> = {
  cloudflare_stream: 'Cloudflare Stream Live (default)',
  agora: 'Agora',
};
export interface LiveSettings {
  cameraHosts: CameraHosts;
  cameraProvider: CameraProvider;
  /** Off until the Super Admin switches it on, after the provider's server secrets are set. */
  cameraOn: boolean;
  monthlyMinuteCeiling: number;
  warnAtPercent: number;
  /** Null: keep every replay; nothing is deleted on its own. */
  replayRetentionDays: number | null;
}
export interface LiveUsage { settings: LiveSettings; minutesThisMonth: number; nearLimit: boolean; atLimit: boolean }

export const DEFAULT_LIVE_SETTINGS: LiveSettings = { cameraHosts: 'same_as_embedded', cameraProvider: 'cloudflare_stream', cameraOn: false, monthlyMinuteCeiling: 10000, warnAtPercent: 80, replayRetentionDays: null };

export const CAMERA_HOST_LABELS: Record<CameraHosts, string> = {
  same_as_embedded: 'Same as embedded Live (the Super Admin, community moderators and a Space’s moderators)',
  moderators: 'Community moderators and the Super Admin',
  super_admin: 'Only the Super Admin',
};

export const LIVE_LIMITS = { title: 120, description: 1000, message: 500, perMinute: 10 } as const;

export function liveSessionProblems(input: NewLiveSession): string[] {
  const out: string[] = [];
  const t = input.title.trim();
  if (t.length < 3 || t.length > LIVE_LIMITS.title) out.push('Give the session a title of 3 to 120 characters.');
  if (input.description.length > LIVE_LIMITS.description) out.push('Keep the description to 1,000 characters.');
  return out;
}
