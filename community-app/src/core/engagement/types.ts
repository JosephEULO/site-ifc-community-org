/**
 * Engagement Tracker (Joey, Nov 30, 2026: "Allow the app to scan an Event Qr Code that will feed into the Engagement Tracker
 * Module in the Community ... The purpose is keep track of member engagment at inperson events.", and "The tracker Module
 * captures the date, time, and location of where the scan was taken, and also how many people the member share thier contact
 * care through the member app. and who they met."). Switch engagement_tracker, off to start.
 */
import type { MemberCard } from '../collab/types';

/** The answer to a write, with the data service's reason code when it gave one (check-in refusals). */
export type EngagementResult<T> = { ok: true; value: T } | { ok: false; errors: string[]; reason?: string };

/** Why a check-in can't happen (the data service's reason codes; docs/engagement-tracker-check-in-format.md). */
export type CheckInReason = 'switched_off' | 'bad_code' | 'online_event' | 'cancelled' | 'not_open_yet' | 'closed' | 'slow_down' | 'account';

export interface EngagementEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string;
  /** Check-in opens 12 hours before the start and closes 12 hours after the end (or the start, with no end). */
  opensAt: string;
  closesAt: string;
}

/** An event's check-in code, for its hosts. token and url are null until a host makes the code. */
export interface CheckInCode {
  event: EngagementEvent;
  token: string | null;
  url: string | null;
  rotatedAt: string | null;
  checkIns: number;
}

/** What a scanned code is for, before the member checks in. */
export interface CheckInPreview {
  event: EngagementEvent;
  open: boolean;
  reason: CheckInReason | null;
  message: string | null;
  checkedInAt: string | null;
  shareLocation: boolean;
}

export interface CheckInDone {
  result: 'checked_in' | 'already';
  event: EngagementEvent;
  checkedInAt: string;
  locationSaved: boolean;
}

export interface CheckInRow {
  event: { id: string; title: string; startsAt: string; location: string };
  checkedInAt: string;
  source: 'card_app' | 'site';
  /** Rounded to 3 decimals (about 100 metres); null when the member didn't allow it. Only for the member and the Super Admin. */
  lat: number | null;
  lng: number | null;
}

export interface CardShare {
  id: string;
  /** The member it was shared with, or null for someone who isn't one (then name). */
  member: MemberCard | null;
  name: string | null;
  sharedAt: string;
  event: { id: string; title: string } | null;
}

/** Someone a member met: they shared a card with them, or the other way round. */
export interface MetPerson {
  member: MemberCard | null;
  name: string | null;
  times: number;
  lastAt: string;
  shared: boolean;
  received: boolean;
}

export interface MemberActivity {
  shareLocation: boolean;
  /** Show the Engagement Card's numbers to other members on the profile (off to start). */
  showCard: boolean;
  checkIns: CheckInRow[];
  shares: CardShare[];
  sharesCount: number;
  receivedCount: number;
  met: MetPerson[];
}

/**
 * The Engagement Card on a member's profile (Joey, Nov 30: "members should also be able to see thier own engagment on
 * thier profiles ... Thier Engament Card"). Numbers only: never places, names or which events.
 */
export interface EngagementCard {
  memberId: string;
  /** The reader is the card's owner. */
  own: boolean;
  /** The owner turned on "Show my Engagement Card to other members". */
  shownToMembers: boolean;
  /** In-person events checked in to. */
  checkIns: number;
  cardsShared: number;
  cardsReceived: number;
  peopleMet: number;
  firstCheckInAt: string | null;
  lastCheckInAt: string | null;
}

export interface EventCheckIns {
  event: EngagementEvent;
  count: number;
  cardShares: number;
  checkIns: { member: MemberCard; checkedInAt: string; source: 'card_app' | 'site'; lat?: number | null; lng?: number | null }[];
}

export interface EngagementSummary {
  days: number;
  since: string;
  totals: { checkIns: number; membersCheckedIn: number; events: number; cardShares: number; membersSharing: number; peopleMet: number };
  months: { month: string; checkIns: number; cardShares: number }[];
  events: { id: string; title: string; startsAt: string; location: string; checkIns: number; cardShares: number }[];
  members: { member: MemberCard; checkIns: number; cardShares: number; met: number }[];
}

/** The path a check-in code opens on the community site (the QR code holds the full address). */
export const checkInPath = (token: string) => `/check-in/${token}`;
/** Pulls the token out of a scanned address, or null when it isn't a check-in link. */
export function tokenFromCheckInUrl(url: string): string | null {
  const m = /\/check-in\/([A-Za-z0-9_-]{32})(?:[/?#]|$)/.exec(url);
  return m ? m[1]! : null;
}
