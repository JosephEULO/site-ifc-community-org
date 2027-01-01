/**
 * Chapters (Joey, Nov 18: "Build it"; Nov 20: ten chapters, each on its own subdomain, one template, module switches
 * per chapter, guest preview). Local chapters of the one Collective, in his order: New York City, New Jersey
 * (statewide), Chicago, Philadelphia, Orlando, Las Vegas, London, Paris, Bangkok, Brazil (a country chapter).
 *
 * Every chapter is a site at <slug>.theindiefilmcollective.org, served by this same app and the same database: the app
 * reads the address and opens that chapter's home (./site.ts). What differs between chapters is data: name, area, cover,
 * time zone, language, which modules show, and whether guests may look around.
 *
 * The rules below are plain functions, so they can move to a Worker as they are (the community is moving to D1);
 * the data Worker checks the same (cloudflare/data/src/modules/chapters.js, which keeps a copy of placeInArea and
 * takesPartIn because this file needs the site's translations; keep the two in step).
 */
import { t } from '@/core/i18n';
import { foldText, type MemberPlace } from '../location/places';
import type { MockStill, Viewer } from '../types';
import type { FeedItem } from '../api/mockApi';

export const FESTIVAL_SITE_URL = 'https://festivals.theindiefilmcollective.org';
export const CHAPTER_LIMITS = { name: 80, area: 80, description: 1000, slug: 32 } as const;
/** The languages a chapter's site can open in: every one the site has. It opens in one only while that language is switched on
 *  (core/languages/choose.ts); otherwise the reader's browser language or English shows, as on the main site. */
export const CHAPTER_LANGUAGES = ['en', 'es', 'fr', 'pt', 'zh', 'ja', 'ko', 'hi', 'it', 'de', 'tl', 'ar', 'fa', 'ru', 'vi', 'th'] as const;
export type ChapterLanguage = (typeof CHAPTER_LANGUAGES)[number];
/** Subdomains the Collective keeps for itself; the database refuses them too. */
export const RESERVED_SUBDOMAINS = [
  'www', 'api', 'api-dev', 'api-staging', 'app', 'admin', 'community', 'staging', 'dev', 'mail', 'email', 'smtp', 'festival',
  'festivals', 'lab', 'help', 'support', 'status', 'cdn', 'media', 'static', 'assets', 'auth', 'login', 'blog', 'shop', 'docs',
  'ns1', 'ns2', 'actorsstudio',
] as const;
/**
 * The pages a chapter's site can switch on or off, by menu id (src/core/modules/registry.ts). Staff pages, search,
 * saved, help and Chapters itself are always there; Rough Cuts and Challenges live on the festival site.
 */
export const CHAPTER_MODULE_IDS = [
  'feed', 'discover', 'spaces', 'lounge', 'lab', 'members', 'projects', 'casting', 'jobs', 'screening', 'events', 'talent',
  'resources', 'fiscal', 'perks', 'connections', 'messages',
] as const;
export type ChapterModuleId = (typeof CHAPTER_MODULE_IDS)[number];

/**
 * A place a chapter covers (Joey, Nov 20: "Only filmmakers from that chapter area can participate"): a country, a state
 * or region in it (city empty), or a city in that. Names as the city list has them ("New Jersey", "Île-de-France").
 */
export interface ChapterArea { id: string; countryCode: string; region: string; city: string }

/** An invite (allowed) from the Super Admin or a coordinator, or a hold (not allowed) from the Super Admin. */
export interface ChapterAccess { profileId: string; allowed: boolean; setAt: string; setBy: string | null }

export interface Chapter {
  id: string;
  /** Its subdomain and its address in the app (/chapters/<slug>). */
  slug: string;
  name: string;
  /** Where it is, in a few words: "New York, NY", "Statewide", "Countrywide". */
  area: string;
  description: string;
  /** The header picture, or a gradient while there's none. */
  cover: MockStill;
  hasCover: boolean;
  /** Its own picture (square, like an avatar), or null while there's none (migration 0040). */
  picture: MockStill | null;
  /** Times on its site show in this zone ("America/New_York"). */
  timeZone: string;
  /** The language its site opens in until a visitor picks one. */
  language: ChapterLanguage;
  /** Closed chapters show only to the Super Admin and their coordinators. */
  isOpen: boolean;
  archivedAt?: string | null;
  /** Guests may look around its site (when the Guest preview module is on too). */
  guestPreview: boolean;
  /** Its module switches; a missing one is off. */
  modules: Partial<Record<ChapterModuleId, boolean>>;
  /** The places it covers. */
  areas: ChapterArea[];
  /**
   * The viewer takes part (joins, and posts, comments, reacts and creates in its Space): the Super Admin, its
   * coordinators, invited members, and members whose place it covers. Everyone else visits. The database decides.
   */
  takesPart: boolean;
  /** The linked Space for local talk; its events are the chapter's events. */
  spaceId: string | null;
  position: number;
  coordinatorIds: string[];
  memberCount: number;
  /** The viewer has joined it. */
  joined: boolean;
}

/** Chapter auto-join, for the member's notice: where they were placed, where they can switch to, and a suggestion. */
export interface ChapterPlacement {
  joined: Pick<Chapter, 'id' | 'slug' | 'name'> | null;
  switchTo: Pick<Chapter, 'id' | 'slug' | 'name'>[];
  suggested: Pick<Chapter, 'id' | 'slug' | 'name'> | null;
}
export const NO_PLACEMENT: ChapterPlacement = Object.freeze({ joined: null, switchTo: [], suggested: null }) as ChapterPlacement;

/** Chapter Rooms: the dry run (which Rooms the backfill would make) and what the backfill made. */
/**
 * The chapter wall (switch chapter_wall, off to start): what the chapter's page shows of its Room's wall to this reader.
 * full: they read and take part through the Room itself (the chapter's members and coordinators, and the Super Admin).
 * preview: a few of the newest posts, read-only, for visitors and members who haven't joined, on a chapter with guest
 * preview on. locked: a note to join. none: the chapter has no Room.
 */
export type ChapterWallMode = 'full' | 'preview' | 'locked' | 'none';
export interface ChapterWall {
  mode: ChapterWallMode;
  canPost: boolean;
  canModerate: boolean;
  /** Chapter leads pin on their chapter's wall, as site moderators do anywhere. */
  canPin: boolean;
  space: { id: string; slug: string; name: string } | null;
  /** Filled in preview mode only: the newest few posts, without replies or who reacted. */
  preview: FeedItem[];
}
/** How many posts a guest preview shows (the data service's WALL_PREVIEW). */
export const WALL_PREVIEW = 5;

export interface ChapterRoomPlan { on: boolean; chapters: { chapterId: string; name: string; moderators: number; members: number }[] }
export interface ChapterRoomsMade { created: number }
// Chapter leadership (switches chapter_roles and chapter_leadership_calls) --------------------------------------------

export const LEADERSHIP_ROLES = ['chapter', 'events', 'outreach', 'challenge'] as const;
export type LeadershipRole = (typeof LEADERSHIP_ROLES)[number];
/** The titles the roles start with; the Super Admin can rename them (chapter_role_settings). A title left as it started
 *  shows in the reader's language; a renamed one shows as written. */
export const DEFAULT_ROLE_TITLES: Record<LeadershipRole, string> = {
  chapter: 'Chapter Producer', events: 'Events Producer', outreach: 'Outreach Producer', challenge: 'Challenge Producer',
};
export interface LeadershipRoleState {
  role: LeadershipRole; title: string; holders: { profileId: string; endsAt: string | null }[]; max: number;
  /** "This chapter is looking for a Chapter Producer — step in?": the threshold is reached and nobody holds the role. */
  call: boolean;
}
export interface ChapterLeadership {
  roles: LeadershipRoleState[]; pending: { id: string; role: LeadershipRole }[]; canApply: boolean; agreement: string;
  /** Chapter elections are on (switch chapter_elections): roles are filled by eligibility, offers and a secret vote. */
  elections: boolean;
}
export interface LeadershipApplicationInput { role: LeadershipRole; why: string; availability: string; agreed: boolean }
export interface LeadershipApplication {
  id: string; chapterId: string; chapterName: string; chapterSlug: string; role: LeadershipRole; title: string; profileId: string;
  name: string | null; handle: string | null; why: string; availability: string; status: 'pending' | 'approved' | 'declined' | 'withdrawn'; createdAt: string;
  /** Chapter elections: the opening the application is in (it is made eligible rather than approved), and whether it is. */
  openingId: string | null; eligible: boolean;
}
export interface LeadershipSettings {
  titles: Record<LeadershipRole, string>; callProducerAt: number; callOthersAt: number; termMonths: number; perRole: number; remindDays: number;
  /** Chapter elections: days applications stay open, days voting lasts, how old a voter's account must be, and the fewest votes that decide. */
  applyDays: number; voteDays: number; voterMinAgeDays: number; minVotes: number;
}
export const DEFAULT_LEADERSHIP_SETTINGS: LeadershipSettings = {
  titles: { ...DEFAULT_ROLE_TITLES }, callProducerAt: 15, callOthersAt: 30, termMonths: 6, perRole: 2, remindDays: 30,
  applyDays: 7, voteDays: 7, voterMinAgeDays: 30, minVotes: 3,
};

// Chapter elections (switch chapter_elections; cloudflare/data/src/modules/chapterElections.js) ---------------------------

export type ElectionState = 'applying' | 'offer' | 'voting' | 'confirm' | 'deciding' | 'done';
/** An offer to co-produce: two eligible candidates ('pre'), a tie ('tie'), or the runner-up after the result ('runner_up'). */
export type LeadershipOfferKind = 'pre' | 'tie' | 'runner_up';
/** A live opening as a chapter member sees it. The ballot carries no counts, and nothing anywhere says who voted for whom. */
export interface ChapterElection {
  id: string; role: LeadershipRole; title: string; state: ElectionState; applicationsCloseAt: string; votingClosesAt: string | null;
  ballot: { applicationId: string; name: string; craft: string | null; why: string }[];
  canVote: boolean; hasVoted: boolean; myOffer: LeadershipOfferKind | null;
}
/** An opening as the Super Admin sees it: candidates, and each one's count only once voting has closed. */
export interface ElectionOpening {
  id: string; chapterId: string; chapterName: string; chapterSlug: string; role: LeadershipRole; title: string; state: ElectionState;
  outcome: string | null; applicationsCloseAt: string; votingClosesAt: string | null; winnerApplication: string | null;
  /** How many have voted so far, while voting (a number only). */
  votesCast: number | null;
  candidates: { applicationId: string; name: string; status: LeadershipApplication['status']; eligible: boolean; votes: number | null }[];
}

export interface ChapterDetail extends Chapter {
  /** Members who joined, as the viewer may see them (none for visitors). */
  memberIds: string[];
}

export interface ChapterDraft {
  slug: string; name: string; area: string; description: string; spaceId: string | null;
  timeZone: string; language: ChapterLanguage; isOpen: boolean; guestPreview: boolean;
}

export const chapterStill = (name: string): MockStill => ({ from: '#3a2c14', to: '#0b0b0d', angle: 160, alt: name });
export const draftOf = (c: Chapter): ChapterDraft => ({
  slug: c.slug, name: c.name, area: c.area, description: c.description, spaceId: c.spaceId, timeZone: c.timeZone, language: c.language,
  isOpen: c.isOpen, guestPreview: c.guestPreview,
});

// Who may do what. The same rules as the data Worker (src/modules/chapters.js).

export const isSuperAdminViewer = (v: Viewer) => v.member?.platformRole === 'super_admin';
const isCoordinator = (v: Viewer, c: Pick<Chapter, 'coordinatorIds'>) => Boolean(v.member && c.coordinatorIds.includes(v.member.id));
/** The Chapters list and pages: everyone while the module is on; the Super Admin always. */
export const canSeeChapters = (v: Viewer, on: boolean) => on || isSuperAdminViewer(v);
/** One chapter: open ones while the module is on; closed ones to the Super Admin and their coordinators. */
export const canSeeChapter = (v: Viewer, c: Pick<Chapter, 'coordinatorIds' | 'isOpen' | 'archivedAt'>, on: boolean) =>
  isSuperAdminViewer(v) || (!c.archivedAt && on && (c.isOpen || isCoordinator(v, c)));
/** Signed-in members join and leave open chapters for themselves while it's on. */
export const canJoinChapters = (v: Viewer, on: boolean) => Boolean(v.member && !v.member.isAi) && on;
export const canJoinChapter = (v: Viewer, c: Pick<Chapter, 'isOpen' | 'takesPart'>, on: boolean) => canJoinChapters(v, on) && c.isOpen && c.takesPart;
/** Only the Super Admin adds, renames, links, opens, reorders and removes chapters, switches modules and picks coordinators. */
export const canManageChapters = (v: Viewer) => isSuperAdminViewer(v);
/** The Super Admin, and the chapter's coordinators while the module is on, edit its description and cover. */
export const canEditChapterPage = (v: Viewer, c: Pick<Chapter, 'coordinatorIds' | 'archivedAt'>, on: boolean) =>
  isSuperAdminViewer(v) || (!c.archivedAt && on && isCoordinator(v, c));
/** A page shows on a chapter's site when the community switch and the chapter's own switch are both on. */
export const chapterModuleOn = (c: Pick<Chapter, 'modules'>, id: string) =>
  !(CHAPTER_MODULE_IDS as readonly string[]).includes(id) || c.modules[id as ChapterModuleId] === true;
/** Whether a member's place is one of the chapter's (accents and case don't matter). */
export function placeInArea(place: MemberPlace | null | undefined, areas: readonly Omit<ChapterArea, 'id'>[]): boolean {
  if (!place) return false;
  const same = (a: string, b: string) => foldText(a.trim()) === foldText(b.trim());
  return areas.some((a) => a.countryCode === place.countryCode && (!a.region || same(a.region, place.region)) && (!a.city || same(a.city, place.city)));
}
/**
 * Who takes part in a chapter, as the data Worker's canTakePart: the Super Admin and its coordinators; an invite (allowed)
 * or a hold (not allowed) from the Super Admin; otherwise the member's place.
 */
export function takesPartIn(v: Viewer, c: Pick<Chapter, 'coordinatorIds'> & { areas: readonly Omit<ChapterArea, 'id'>[] }, place: MemberPlace | null, access: boolean | undefined): boolean {
  if (!v.member) return false;
  if (isSuperAdminViewer(v) || c.coordinatorIds.includes(v.member.id)) return true;
  return access ?? placeInArea(place, c.areas);
}
/** The Super Admin, and the chapter's coordinators while the module is on, invite members from elsewhere and take invites back. */
export const canInviteToChapter = (v: Viewer, c: Pick<Chapter, 'coordinatorIds' | 'archivedAt'>, on: boolean) => canEditChapterPage(v, c, on);
/** "Brooklyn, New York, US", "New Jersey, US", "BR". */
export const areaLabel = (a: Omit<ChapterArea, 'id'>) => [a.city, a.region, a.countryCode].map((x) => x.trim()).filter(Boolean).join(', ');
export function areaProblems(a: Omit<ChapterArea, 'id'>): string[] {
  const out: string[] = [];
  if (!/^[A-Z]{2}$/.test(a.countryCode)) out.push(t('core:Chapters.areaCountry'));
  if (a.region.trim().length > 80 || a.city.trim().length > 80) out.push(t('core:Chapters.areaLong'));
  if (a.city.trim() && !a.region.trim()) out.push(t('core:Chapters.areaRegion'));
  return out;
}

/** Guests (signed out) may look around a chapter's site. */
export const guestsMayPreview = (c: Pick<Chapter, 'guestPreview' | 'isOpen'>, guestModuleOn: boolean) => guestModuleOn && c.isOpen && c.guestPreview;

/** A subdomain the chapter can use: one DNS label, 1 to 32 letters, numbers and dashes, not one the Collective keeps. */
export const isChapterSubdomain = (slug: string) =>
  /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug) && !(RESERVED_SUBDOMAINS as readonly string[]).includes(slug);

/** The time zones this browser knows ("America/New_York"…). The database checks against its own list too. */
export function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const list = intl.supportedValuesOf?.('timeZone') ?? [];
  return list.length ? list : ['America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Asia/Bangkok', 'UTC'];
}
export function isTimeZone(zone: string): boolean {
  if (!zone || !(/\//.test(zone) || zone === 'UTC')) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}

export function chapterProblems(d: ChapterDraft): string[] {
  const out: string[] = [];
  const name = d.name.trim();
  if (name.length < 2 || name.length > CHAPTER_LIMITS.name) out.push(t('core:Chapters.name', { max: CHAPTER_LIMITS.name }));
  if (!isChapterSubdomain(d.slug)) out.push(t('core:Chapters.slug'));
  if (d.area.trim().length > CHAPTER_LIMITS.area) out.push(t('core:Chapters.area', { max: CHAPTER_LIMITS.area }));
  if (d.description.trim().length > CHAPTER_LIMITS.description) out.push(t('core:Chapters.description', { max: CHAPTER_LIMITS.description }));
  if (!isTimeZone(d.timeZone)) out.push(t('core:Chapters.timeZone'));
  if (!(CHAPTER_LANGUAGES as readonly string[]).includes(d.language)) out.push(t('core:Chapters.language'));
  return out;
}

/** A chapter's subdomain from its name: "Las Vegas" → "lasvegas". Joey's are shorter ("vegas"); the field can be changed. */
export const slugFor = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, CHAPTER_LIMITS.slug);

// Part F (migration 0041): the production guide, partner venues, the monthly meetup and chapter vs chapter challenges.
// Each has its own switch, off to start: chapter_production_guide, chapter_venues, chapter_meetup_rhythm, chapter_challenges_vs.

export const GUIDE_KINDS = ['permits', 'gear', 'labs', 'locations'] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];
export interface GuideEntry {
  id: string; kind: GuideKind; name: string; link: string; note: string; status: 'pending' | 'approved' | 'declined';
  /** Only for signed-in members of the chapter (its Producers and the Super Admin too); null for everyone else. */
  area: string | null;
  mine: boolean;
  /** Who suggested a pending entry, for the people who decide. */
  suggestedByName: string | null;
}
export interface ChapterGuide { entries: GuideEntry[]; canSuggest: boolean; canDecide: boolean; seesArea: boolean }
export interface GuideEntryInput { kind: GuideKind; name: string; link: string; area: string; note: string }

export interface ChapterVenue { id: string; name: string; address: string; kind: string; notes: string; contactLink: string }
export type ChapterVenueInput = Omit<ChapterVenue, 'id'> & { id?: string };
export interface ChapterVenues { venues: ChapterVenue[]; canEdit: boolean }

/** The nth weekday of the month (1–4, or -1 for the last), at a local time in the chapter's time zone. */
export interface MeetupRule { week: 1 | 2 | 3 | 4 | -1; weekday: number; time: string; title: string; venueId: string | null; location: string; active: boolean }
export interface ChapterMeetup {
  rule: MeetupRule | null;
  /** The next dates the daily job has made into events, with who's going. */
  upcoming: { occursOn: string; eventId: string; startsAt: string; location: string; going: number }[];
  canEdit: boolean; hasRoom: boolean;
}

/** One chapter on a challenge's leaderboard: its counted entries, and only the names entrants chose to show. */
export interface ChapterBoardRow { chapterId: string; chapterName: string; chapterSlug: string; entries: number; shownNames: string[] }
/** A chapter's entries to inter-chapter challenges, for its Challenge Producer. */
export interface ChapterChallengeEntry { id: string; title: string; challengeId: string; challengeTitle: string; entrantName: string; counted: boolean; hidden: boolean }
