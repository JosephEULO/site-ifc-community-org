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

export const FESTIVAL_SITE_URL = 'https://festivals.theindiefilmcollective.org';
export const CHAPTER_LIMITS = { name: 80, area: 80, description: 1000, slug: 32 } as const;
/** The languages a chapter's site can open in (Thai for Bangkok would come with a Thai translation). */
export const CHAPTER_LANGUAGES = ['en', 'es', 'fr', 'pt'] as const;
export type ChapterLanguage = (typeof CHAPTER_LANGUAGES)[number];
/** Subdomains the Collective keeps for itself; the database refuses them too. */
export const RESERVED_SUBDOMAINS = [
  'www', 'api', 'api-dev', 'api-staging', 'app', 'admin', 'community', 'staging', 'dev', 'mail', 'email', 'smtp', 'festival',
  'festivals', 'lab', 'help', 'support', 'status', 'cdn', 'media', 'static', 'assets', 'auth', 'login', 'blog', 'shop', 'docs',
  'ns1', 'ns2',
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
  /** Times on its site show in this zone ("America/New_York"). */
  timeZone: string;
  /** The language its site opens in until a visitor picks one. */
  language: ChapterLanguage;
  /** Closed chapters show only to the Super Admin and their coordinators. */
  isOpen: boolean;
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
  /**
   * The hub it is part of (Chapter hubs, migration 0036): Newark and Elizabeth under New Jersey; a tree up to MAX_CHAPTER_DEPTH levels. Null while
   * the chapter_hubs switch is off, except for the Super Admin, who sets it in Admin > Chapters.
   */
  parentId: string | null;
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
export const canSeeChapter = (v: Viewer, c: Pick<Chapter, 'coordinatorIds' | 'isOpen'>, on: boolean) =>
  isSuperAdminViewer(v) || (on && (c.isOpen || isCoordinator(v, c)));
/** Signed-in members join and leave open chapters for themselves while it's on. */
export const canJoinChapters = (v: Viewer, on: boolean) => Boolean(v.member && !v.member.isAi) && on;
export const canJoinChapter = (v: Viewer, c: Pick<Chapter, 'isOpen' | 'takesPart'>, on: boolean) => canJoinChapters(v, on) && c.isOpen && c.takesPart;
/** Only the Super Admin adds, renames, links, opens, reorders and removes chapters, switches modules and picks coordinators. */
export const canManageChapters = (v: Viewer) => isSuperAdminViewer(v);
/** The Super Admin, and the chapter's coordinators while the module is on, edit its description and cover. */
export const canEditChapterPage = (v: Viewer, c: Pick<Chapter, 'coordinatorIds'>, on: boolean) =>
  isSuperAdminViewer(v) || (on && isCoordinator(v, c));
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
export const canInviteToChapter = (v: Viewer, c: Pick<Chapter, 'coordinatorIds'>, on: boolean) => canEditChapterPage(v, c, on);
/** "Brooklyn, New York, US", "New Jersey, US", "BR". */
export const areaLabel = (a: Omit<ChapterArea, 'id'>) => [a.city, a.region, a.countryCode].map((x) => x.trim()).filter(Boolean).join(', ');
export function areaProblems(a: Omit<ChapterArea, 'id'>): string[] {
  const out: string[] = [];
  if (!/^[A-Z]{2}$/.test(a.countryCode)) out.push(t('core:Chapters.areaCountry'));
  if (a.region.trim().length > 80 || a.city.trim().length > 80) out.push(t('core:Chapters.areaLong'));
  if (a.city.trim() && !a.region.trim()) out.push(t('core:Chapters.areaRegion'));
  return out;
}

// Chapter hubs ---------------------------------------------------------------------------------------------------------
// A tree, up to MAX_CHAPTER_DEPTH levels (owner, Dec 13): United Kingdom > London > East London; country, state, city,
// neighbourhood. The data Worker's chapters.js keeps the same rules (subtreeIds, depthOf, heightOf, parentRefusal).

export const MAX_CHAPTER_DEPTH = 4;
type Link = Pick<Chapter, 'id' | 'parentId'>;

/** The chapters directly under one, in the list's order (only those the reader may see). */
export const hubChildren = <T extends Link>(list: readonly T[], hubId: string) => list.filter((c) => c.parentId === hubId);
/** The chapter it is part of, when the reader may see it. */
export const hubOf = <T extends Link>(list: readonly T[], c: Pick<Chapter, 'parentId'>) => (c.parentId ? list.find((x) => x.id === c.parentId) ?? null : null);
/** Its chain upwards, nearest first (London, United Kingdom), stopping at a chapter the reader can't see. */
export function ancestorsOf<T extends Link>(list: readonly T[], c: Pick<Chapter, 'parentId'>): T[] {
  const out: T[] = [];
  for (let at = hubOf(list, c); at && !out.includes(at); at = hubOf(list, at)) out.push(at);
  return out;
}
/** The chapter and every chapter under it, at any depth. */
export function subtreeIds(list: readonly Link[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of list) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
  }
  return out;
}
/** How deep it sits: a top-level chapter is 1. */
export const depthOf = (list: readonly Link[], id: string) => { const c = list.find((x) => x.id === id); return c ? 1 + ancestorsOf(list, c).length : 0; };
/** How many levels its own subtree spans: a chapter with nothing under it is 1. */
export const heightOf = (list: readonly Link[], id: string): number => 1 + Math.max(0, ...hubChildren(list, id).map((k) => heightOf(list, k.id)));

export interface ChapterNode { chapter: Chapter; children: ChapterNode[] }
/** The directory as a tree: top-level chapters in order, each with its chapters below. A chapter whose parent the reader
 *  can't see starts its own branch. */
export function chapterTree(list: readonly Chapter[]): ChapterNode[] {
  const ids = new Set(list.map((c) => c.id));
  const node = (chapter: Chapter): ChapterNode => ({ chapter, children: hubChildren(list, chapter.id).map(node) });
  return list.filter((c) => !c.parentId || !ids.has(c.parentId)).map(node);
}
/** "East London › London › United Kingdom" reversed for pickers: "United Kingdom › London › East London". */
export const chapterPath = (list: readonly Chapter[], c: Chapter) => [...ancestorsOf(list, c).reverse(), c].map((x) => x.name).join(' › ');

/**
 * Why `childId` can't move under `parentId` (a translation key and its values), or null when it can. Moving a chapter
 * moves everything under it, so the move is refused when the parent is in its own subtree (a cycle) or when the whole
 * subtree would end up deeper than MAX_CHAPTER_DEPTH.
 */
export function parentProblem(list: readonly Pick<Chapter, 'id' | 'name' | 'parentId'>[], childId: string, parentId: string | null):
  { key: 'parentPick' | 'parentCycle' | 'parentTooDeep'; name?: string; max?: number } | null {
  if (parentId === null) return null;
  const child = list.find((c) => c.id === childId);
  const hub = list.find((c) => c.id === parentId);
  if (!child || !hub) return { key: 'parentPick' };
  if (subtreeIds(list, childId).has(parentId)) return { key: 'parentCycle' };
  if (depthOf(list, parentId) + heightOf(list, childId) > MAX_CHAPTER_DEPTH) return { key: 'parentTooDeep', name: child.name, max: MAX_CHAPTER_DEPTH };
  return null;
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
