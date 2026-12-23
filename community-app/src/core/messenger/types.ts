/**
 * Messenger chat heads and one-to-one calls (MSG-001, switch messenger_chat_heads, off to start). A call rings the other
 * member, who accepts or declines; nothing about it is recorded (R-003).
 */
import type { MockStill } from '../types';
import type { WriteResult } from '../profile/schema';

export type CallKind = 'voice' | 'video';
export type CallStatus = 'ringing' | 'accepted' | 'declined' | 'missed' | 'cancelled' | 'ended';

/** One call, as either of its two people sees it. */
export interface MessengerCall {
  id: string;
  kind: CallKind;
  status: CallStatus;
  direction: 'outgoing' | 'incoming';
  /** The other person of the call. */
  other: { id: string; handle: string; displayName: string; avatar: MockStill };
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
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

export type CallResult = WriteResult<MessengerCall>;
