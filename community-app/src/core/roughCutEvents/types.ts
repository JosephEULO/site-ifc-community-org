/**
 * Rough Cuts Events (Joey, 2026-11-28). A Super Admin makes an event (a screening night), members send one of their Rough
 * Cuts shared with feedback ("Share a rough cut"), and the Super Admin approves or declines each one. Approved films make
 * the event's lineup, in the order the Super Admin sets, shown on the Rough Cuts page. Switch rough_cut_events, off.
 */
import type { Film, MemberCard } from '../collab/types';

export type EventStatus = 'draft' | 'open' | 'closed' | 'archived';
export type EntryStatus = 'waiting' | 'approved' | 'declined' | 'withdrawn';
export type EntryDecision = 'approved' | 'declined' | 'waiting';

/** The feedback a film asks for, as its Share a rough cut form saved it (its latest set). */
export interface EntryFeedback { categories: { key: string; label?: string; custom?: boolean; rating?: boolean }[]; questions: { id?: string; categoryKey: string | null; text: string }[] }

export interface MyEntry { id: string; filmId: string; filmTitle: string; status: EntryStatus; hostNote: string }

export interface RoughCutEvent {
  id: string; title: string; description: string; startsAt: string; place: string; submissionsCloseAt: string | null;
  slots: number; maxMinutes: number | null; status: EventStatus;
  /** The cover picture the Super Admin uploaded (migration 0024); an older cover link shows here too. */
  cover: EventCover | null;
  /** Members can still send films: the event is open and submissions haven't closed. */
  accepting: boolean;
  approvedCount: number;
  /** Up to six people with a film in the lineup, for the card. */
  lineupPeople: MemberCard[];
  myEntry: MyEntry | null;
  /** The Super Admin only: entries waiting for a decision. */
  waitingCount?: number;
}

export interface EventEntry {
  id: string; status: EntryStatus; position: number | null; hostNote: string; createdAt: string;
  member: MemberCard | null;
  /** Null when the reader may not watch the film. */
  film: (Film & { genre?: string; stage?: string; filmFormat?: string }) | null;
  feedback: EntryFeedback;
}

export interface RoughCutEventDetail extends RoughCutEvent {
  lineup: EventEntry[];
  /** The Super Admin only: every entry, lineup first. */
  entries?: EventEntry[];
}

/** One of your own Rough Cuts shared with feedback, which you could send to an event. */
export interface EligibleFilm { id: string; title: string; runtimeMinutes: number | null; createdAt: string; feedback: EntryFeedback }

export interface EventInput {
  title: string; description: string; startsAt: string; place: string; submissionsCloseAt: string | null;
  slots: number; maxMinutes: number | null; status: EventStatus;
}

/** An event's cover picture: where it is and how it sits in its frame (the same shape as a resource's picture). */
export interface EventCover { src: string; focusX: number; focusY: number; zoom: number }
