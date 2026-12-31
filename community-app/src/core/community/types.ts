/** Milestone 8, community features I: the shapes the screens use, the same for the demo and the live backend. */
import type { Member, MockStill } from '../types';
import type { TierId } from '../membership/moduleAccess';

// Search ------------------------------------------------------------------------------------------------

export interface SearchPostHit { id: string; kind: PostKind; title: string | null; body: string; spaceId: string | null; authorId: string; createdAt: string }
export interface SearchResults {
  query: string;
  posts?: SearchPostHit[];
  members?: Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>[];
  spaces?: { id: string; slug: string; name: string; tagline: string }[];
  events?: { id: string; title: string; kind: string; startsAt: string; location: string }[];
  projects?: { id: string; title: string; kind: string; summary: string }[];
  resources?: { id: string; title: string; categoryId: string }[];
  tags?: { tag: string; uses: number }[];
}
export const SEARCH_MIN = 2;

// Posts with more to them --------------------------------------------------------------------------------

export type PostKind = 'post' | 'poll' | 'question' | 'discussion';

export interface PollOption { idx: number; label: string; votes: number | null }
export interface Poll {
  options: PollOption[];
  mine: number | null;
  closesAt: string | null;
  closed: boolean;
  /** Results show once you've voted, once it closes, or to its author. */
  showingResults: boolean;
  total: number | null;
}
export const POLL_LIMITS = { minOptions: 2, maxOptions: 10, maxLabel: 80, maxDays: 90 } as const;

export interface QuestionState {
  bestAnswerId: string | null;
  /** Votes up per answer (comment id), and whether you voted. */
  votes: Record<string, { count: number; mine: boolean }>;
}

// Events --------------------------------------------------------------------------------------------------

export type RsvpStatus = 'going' | 'interested' | 'waitlist';
export interface Attendance {
  going: number;
  interested: number;
  waitlist: number;
  capacity: number | null;
  registrationRequired: boolean;
  registrationClosesAt: string | null;
  mine: RsvpStatus | null;
  /** The first few people going, for the faces row. */
  goingPeople?: Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>[];
}
export interface EventRegistration { capacity: number | null; registrationRequired: boolean; registrationClosesAt: string | null }

// Actors & Crew -------------------------------------------------------------------------------------------

export type TalentSide = 'actors' | 'crew';
export type Availability = 'open' | 'from' | 'booked';
export type Travel = 'local' | 'regional' | 'anywhere' | 'remote';
export type UnionStatus = 'non_union' | 'sag_eligible' | 'sag_aftra' | 'equity' | 'other';
export type Experience = 'new' | 'some' | 'experienced' | 'head_of_department';

export interface TalentListing {
  listed: boolean;
  headline: string;
  availability: Availability;
  availableFrom: string | null;
  travel: Travel;
  skills: string[];
  reelUrl: string | null;
  playingAgeMin: number | null;
  playingAgeMax: number | null;
  unionStatus: UnionStatus | null;
  experience: Experience | null;
  gear: string[];
  dayRate: string;
  updatedAt?: string;
  /** union_status_consent: whether the member agreed to us keeping their union status. Only on your own listing, only while the switch is on. */
  unionAgreed?: boolean;
}
/** Whether the listing form asks before keeping a union status (union_status_consent), and whether they already agreed. */
export interface UnionAsk { ask: boolean; agreed: boolean }
export const EMPTY_LISTING: TalentListing = {
  listed: true, headline: '', availability: 'open', availableFrom: null, travel: 'local', skills: [], reelUrl: null,
  playingAgeMin: null, playingAgeMax: null, unionStatus: null, experience: null, gear: [], dayRate: '',
};

export interface TalentFilters { roleId?: string; skill?: string; place?: string; availableOnly?: boolean }
export interface TalentResult { member: Member; listing: TalentListing }

/** What Actors & Crew lets this person do: be listed (Talent and up), search (Filmmaker and up). */
export interface TalentAccess { canList: boolean; canSearch: boolean; listTier: TierId; searchTier: TierId }

export interface ContactInput { project: string; message: string }
export interface TalentContact { id: string; from: Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>; project: string; message: string; createdAt: string; readAt: string | null }

export const AVAILABILITY_LABEL: Record<Availability, string> = { open: 'Available now', from: 'Available from', booked: 'Booked' };
export const TRAVEL_LABEL: Record<Travel, string> = { local: 'Local only', regional: 'Will travel in the region', anywhere: 'Will travel anywhere', remote: 'Remote work' };
export const UNION_LABEL: Record<UnionStatus, string> = { non_union: 'Non-union', sag_eligible: 'SAG-AFTRA eligible', sag_aftra: 'SAG-AFTRA', equity: 'Equity', other: 'Other union' };
export const EXPERIENCE_LABEL: Record<Experience, string> = { new: 'New to set', some: 'Some credits', experienced: 'Experienced', head_of_department: 'Head of department' };

// Resource library ---------------------------------------------------------------------------------------

export interface ResourceCategory { id: string; label: string }
export interface ResourceVersion { version: number; fileName: string; linkUrl: string | null; filePath: string | null; sizeBytes: number | null; note: string; createdAt: string }
export interface Resource {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  minTier: TierId | null;
  currentVersion: number;
  updatedAt: string;
  /** Empty when you can see the title but not open it (below the library's tier). */
  versions: ResourceVersion[];
  canOpen: boolean;
  /** The picture beside the listing (Joey, 2026-11-15). Without one, the listing shows its category's tile. */
  image?: ResourceImage | null;
  /** The Room the resource is filed under (Room features: Resources tab). Null: community-wide. */
  spaceId?: string | null;
}
/** A chosen picture: where it is and how it's framed. */
export interface ResourceImage { src: string; focusX: number; focusY: number; zoom: number }
/** What staff can change about a resource after adding it (Joey, 2026-11-15: staff only). */
export interface ResourceEdit { title: string; description: string; categoryId: string; minTier: TierId | null; /** Left out: the Room stays as it is. Null: community-wide. */ spaceId?: string | null }
export interface NewResource { title: string; description: string; categoryId: string; minTier: TierId | null; linkUrl: string; fileName: string; note: string; spaceId?: string | null }
export const RESOURCE_CATEGORIES: ResourceCategory[] = [
  { id: 'agreements', label: 'Agreements and contracts' }, { id: 'releases', label: 'Releases and permissions' },
  { id: 'call-sheets', label: 'Call sheets and schedules' }, { id: 'budgets', label: 'Budgets' },
  { id: 'guides', label: 'Guides and checklists' }, { id: 'templates', label: 'Templates' },
  // Filled automatically: every Live that ends (Joey, 2026-11-15).
  { id: 'live-replays', label: 'Live replays' },
];
/** A Live replay entry points at the session's own page; this reads the session back out of its link. */
export function liveSessionIdFromLink(url: string | null | undefined): string | null {
  const m = url ? /^https:\/\/[^/]+\/live\/([A-Za-z0-9-]{1,80})\/?$/.exec(url) : null;
  return m ? m[1]! : null;
}

// Discussions ----------------------------------------------------------------------------------------------

export interface DiscussionCategory { id: string; spaceId: string; name: string; description: string }
export interface DiscussionThread { postId: string; title: string; categoryId: string | null; authorId: string; createdAt: string; replies: number; lastActivity: string; pinned: boolean }
export interface NewDiscussion { title: string; body: string; categoryId: string | null }

// Discovery ------------------------------------------------------------------------------------------------

export type DiscoverySectionId = 'welcome' | 'events' | 'near' | 'calls' | 'posts' | 'spaces';
export interface DiscoverySection { id: DiscoverySectionId; title: string; hidden: boolean }
export const DEFAULT_DISCOVERY: DiscoverySection[] = [
  { id: 'welcome', title: 'Getting started', hidden: false },
  { id: 'events', title: 'Upcoming events and workshops', hidden: false },
  { id: 'near', title: 'Members near you', hidden: false },
  { id: 'calls', title: 'Open calls for actors and crew', hidden: false },
  { id: 'posts', title: 'Top posts this week', hidden: false },
  { id: 'spaces', title: 'New Rooms', hidden: false },
];
export const DISCOVERY_MAX_SHOWN = 8;

export type NearbyMember = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar' | 'location' | 'roles'>
  /** Near Me only: what they set themselves as, and whether they joined in the last 30 days. */
  & { availability?: Member['availability']; isNew?: boolean };
export type { MockStill };
