/**
 * Messenger chat heads and one-to-one calls (MSG-001, switch messenger_chat_heads, off to start). A call rings the other
 * member, who accepts or declines; nothing about it is recorded (R-003).
 */
import type { MockStill } from '../types';
import type { WriteResult } from '../profile/schema';

export type CallKind = 'voice' | 'video';
export type CallStatus = 'ringing' | 'accepted' | 'declined' | 'missed' | 'cancelled' | 'ended';

/** Someone in a group call, or being rung for it (MSG-003). */
export interface CallPerson {
  id: string; handle: string; displayName: string; avatar: MockStill;
  state: 'in' | 'ringing';
  muted: boolean;
  cameraOff: boolean;
}

/** One call, as one of its people sees it: one-to-one, or a group once somebody has been added (`people`). */
export interface MessengerCall {
  id: string;
  kind: CallKind;
  status: CallStatus;
  direction: 'outgoing' | 'incoming';
  /** The other person of the call; in a group, who rang me (or, for the one who started it, the first person called). */
  other: { id: string; handle: string; displayName: string; avatar: MockStill };
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  /** A group call: everyone in it or being rung, me included. Missing for a one-to-one call. */
  people?: CallPerson[];
  /** The most people this call may have, me included; only there while people can be added (messenger_group_calls). */
  maxPeople?: number;
}

/** What GET /calls/incoming answers: a call ringing for me, and my own call if one is going on. */
export interface CallSignal { incoming: MessengerCall | null; current: MessengerCall | null }

/** How long a call rings before it reads missed. */
export const RING_MS = 45_000;
/** How often the app asks whether someone is calling (no push path exists for one member). */
export const RING_POLL_MS = 4_000;
/** In a background tab, often enough to hear most of a 45 second ring (was 15 seconds until MSG-004). */
export const RING_POLL_HIDDEN_MS = 8_000;

export const isOver = (s: CallStatus) => s !== 'ringing' && s !== 'accepted';

/** busy: the other person is on another call. */
export type CallResult = { ok: true; value: MessengerCall } | { ok: false; errors: string[]; busy?: boolean };
/** Adding people: the call now, and who couldn't be added. The reason is never given, so a block can't be read from it. */
export type AddResult = WriteResult<{ call: MessengerCall; notAdded: string[] }>;
