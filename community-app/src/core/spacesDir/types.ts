import { t } from '@/core/i18n';
import type { MemberCard } from '../collab/types';
import type { MockStill, SpaceVisibility } from '../types';

/** What the Spaces page shows about each Space beyond the Space itself (Joey's mockup 07, 2026-11-16). */
export interface SpaceDirEntry {
  id: string;
  topics: string[];
  /** Its place in the staff-picked Featured Spaces, or null. */
  featuredRank: number | null;
  /** Posts in the last 30 days, for "Most active". */
  activeScore: number;
  /** One of your Spaces with posts you haven't seen since you last opened it. */
  hasNew: boolean;
  /** A few of its newest members, for the faces on its card. */
  faces: MemberCard[];
}

export type OpenVisibility = Exclude<SpaceVisibility, 'application'>;

export interface SpaceRequestInput {
  name: string;
  tagline: string;
  description: string;
  visibility: OpenVisibility;
  topics: string[];
  reason: string;
}

export interface SpaceRequest extends SpaceRequestInput {
  id: string;
  status: 'pending' | 'approved' | 'declined';
  note: string;
  requestedBy: MemberCard | null;
  createdAt: string;
  /** The Space made from it, once approved. */
  spaceSlug: string | null;
}

export interface SpaceInviteView {
  id: string;
  note: string;
  createdAt: string;
  space: { id: string; slug: string; name: string; tagline: string; visibility: SpaceVisibility; cover: MockStill; memberCount: number };
  invitedBy: MemberCard | null;
}

export const TOPIC_LIMIT = 5;
export const FEATURED_LIMIT = 8;
export const PENDING_REQUEST_LIMIT = 3;

/** The same clean-up the database does: trimmed, 2 to 30 characters, no repeats (any case), first spelling kept. */
export function cleanTopics(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const t = w.trim().replace(/\s+/g, ' ');
    if (t.length < 2 || t.length > 30 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

export function requestProblems(input: SpaceRequestInput): string[] {
  const errors: string[] = [];
  const name = input.name.trim();
  if (name.length < 3 || name.length > 60) errors.push(t('core:Spaces.name'));
  const tagline = input.tagline.trim();
  if (tagline.length < 5 || tagline.length > 120) errors.push(t('core:Spaces.tagline'));
  const description = input.description.trim();
  if (description.length < 10 || description.length > 1800) errors.push(t('core:Spaces.description'));
  if (!['public', 'members', 'private'].includes(input.visibility)) errors.push(t('core:Spaces.visibility'));
  if (cleanTopics(input.topics).length > TOPIC_LIMIT) errors.push(t('core:Spaces.topics'));
  if (input.reason.length > 1000) errors.push(t('core:Spaces.reason'));
  return errors;
}
