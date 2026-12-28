/** Report a bug (upgrade, switch bug_report_v2) and Suggest a feature (switch feature_suggestions): the shapes. */
export const BUG_CATEGORIES = ['broken', 'looks_wrong', 'too_slow', 'account', 'messages', 'other'] as const;
export const BUG_SEVERITIES = ['minor', 'annoying', 'blocks_me'] as const;
export const BUG_TRIAGE = ['confirmed', 'duplicate', 'not_a_bug', 'spam'] as const;
export const IDEA_AREAS = ['feed', 'members', 'messages', 'events', 'projects', 'rooms', 'learning', 'account', 'other'] as const;
export const IDEA_STATUSES = ['new', 'under_review', 'planned', 'building', 'done', 'not_planned'] as const;
export const IDEA_TRIAGE = ['duplicate', 'spam'] as const;

export type BugCategory = (typeof BUG_CATEGORIES)[number];
export type BugSeverity = (typeof BUG_SEVERITIES)[number];
export type BugTriage = (typeof BUG_TRIAGE)[number];
export type IdeaArea = (typeof IDEA_AREAS)[number];
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export type IdeaTriage = (typeof IDEA_TRIAGE)[number];

/** A screenshot (a private post image) or a file (PDF, text or log, short video) in the private feedback-files bucket. */
export interface Attachment { bucket: 'post-images' | 'feedback-files'; path: string; name: string; mime: string; size: number }

export interface BugV2Input {
  category: BugCategory; severity: BugSeverity; whatHappened: string; whereSeen: string; device: string; steps: string;
  attachments: Attachment[];
}

export interface FeedbackBug {
  id: string; reporterId: string | null; reporterName: string | null; whatHappened: string; whereSeen: string; device: string; steps: string;
  status: 'new' | 'looking' | 'fixed' | 'closed'; category: BugCategory | null; severity: BugSeverity | null;
  triage: BugTriage | null; duplicateOf: string | null; createdAt: string; attachments: Attachment[];
}

export interface IdeaInput { area: IdeaArea; title: string; body: string; attachments: Attachment[] }

export interface Idea {
  id: string; area: IdeaArea; title: string; body: string; status: IdeaStatus; triage: IdeaTriage | null; duplicateOf: string | null;
  authorId: string | null; authorName: string | null; mine: boolean; votes: number; voted: boolean; createdAt: string; attachments: Attachment[];
}
