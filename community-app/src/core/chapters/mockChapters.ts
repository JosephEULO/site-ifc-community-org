/** The preview's chapters, kept in this browser tab, with the same rules as the live site (./types.ts). */
import { t } from '@/core/i18n';
import { adminStore, spaceStore } from '../api/adminStore';
import { store } from '../api/store';
import { previewRoomPosts } from '../api/mockApi';
import { placeForChapters } from '../location/mockLocation';
import { foldText } from '../location/places';
import { settingsFor, useSettingsStore } from '../settings/settingsStore';
import type { ChapterGap } from './directory';
import { seedAreasFor } from './seedAreas';
import type { WriteResult } from '../profile/schema';
import type { MockStill, Viewer } from '../types';
import {
  CHAPTER_MODULE_IDS, areaLabel, areaProblems, canEditChapterPage, canInviteToChapter, canJoinChapter, canManageChapters, canSeeChapter,
  chapterProblems, chapterStill, placeInArea, takesPartIn,
  DEFAULT_LEADERSHIP_SETTINGS, GUIDE_KINDS, LEADERSHIP_ROLES, NO_PLACEMENT, type ChapterBoardRow, type ChapterChallengeEntry, type ChapterElection, type ChapterGuide, type ChapterMeetup,
  type ChapterVenue, type ChapterVenueInput, type ChapterVenues, type GuideEntry, type GuideEntryInput, type MeetupRule, type ChapterLeadership, type ElectionOpening, type LeadershipApplication, type LeadershipApplicationInput,
  WALL_PREVIEW, type ChapterWall,
  type LeadershipRole, type LeadershipSettings, type Chapter, type ChapterAccess, type ChapterPlacement, type ChapterRoomPlan, type ChapterRoomsMade, type ChapterArea, type ChapterDetail, type ChapterDraft, type ChapterLanguage, type ChapterModuleId,
} from './types';

interface Row {
  id: string; slug: string; name: string; area: string; description: string; cover: MockStill | null; picture?: MockStill | null; spaceId: string | null; position: number;
  timeZone: string; language: ChapterLanguage; isOpen: boolean; guestPreview: boolean; modules: Partial<Record<ChapterModuleId, boolean>>;
  areas: ChapterArea[];
  archivedAt?: string | null;
}
interface Coordinator { chapterId: string; profileId: string; madeSpaceModerator: boolean }

// Joey's ten, in his order (Nov 20). Each starts closed, with the community's pages on.
const allOn = () => Object.fromEntries(CHAPTER_MODULE_IDS.map((id) => [id, true])) as Row['modules'];
const seed = (id: string, slug: string, name: string, area: string, description: string, timeZone: string, language: ChapterLanguage, position: number): Row =>
  ({ id, slug, name, area, description, cover: null, spaceId: null, position, timeZone, language, isOpen: false, guestPreview: false, modules: allOn(), areas: seedAreasFor(slug) });
const SEED: Row[] = [
  seed('chapter-nyc', 'nyc', 'New York City', 'New York, NY', 'Indie filmmakers in the five boroughs: meetups, shoots and screenings across New York City.', 'America/New_York', 'en', 1),
  seed('chapter-nj', 'newjersey', 'New Jersey', 'Statewide', 'Indie filmmakers across New Jersey, from Jersey City to Cape May: meetups, shoots and screenings.', 'America/New_York', 'en', 2),
  seed('chapter-chi', 'chicago', 'Chicago', 'Chicago, IL', 'Indie filmmakers in Chicago and around it: meetups, shoots and screenings.', 'America/Chicago', 'en', 3),
  seed('chapter-phl', 'philly', 'Philadelphia', 'Philadelphia, PA', 'Indie filmmakers in Philadelphia: meetups, shoots and screenings.', 'America/New_York', 'en', 4),
  seed('chapter-orl', 'orlando', 'Orlando', 'Orlando, FL', 'Indie filmmakers in Orlando and Central Florida: meetups, shoots and screenings.', 'America/New_York', 'en', 5),
  seed('chapter-lv', 'vegas', 'Las Vegas', 'Las Vegas, NV', 'Indie filmmakers in Las Vegas: meetups, shoots and screenings.', 'America/Los_Angeles', 'en', 6),
  seed('chapter-ldn', 'london', 'London', 'London, UK', 'Indie filmmakers in London: meetups, shoots and screenings.', 'Europe/London', 'en', 7),
  seed('chapter-par', 'paris', 'Paris', 'Paris, France', 'Indie filmmakers in Paris: meetups, shoots and screenings.', 'Europe/Paris', 'fr', 8),
  seed('chapter-bkk', 'bangkok', 'Bangkok', 'Bangkok, Thailand', 'Indie filmmakers in Bangkok: meetups, shoots and screenings.', 'Asia/Bangkok', 'en', 9),
  seed('chapter-bra', 'brazil', 'Brazil', 'Countrywide', 'Indie filmmakers across Brazil: meetups, shoots and screenings.', 'America/Sao_Paulo', 'pt', 10),
];
const copy = (r: Row): Row => ({ ...r, modules: { ...r.modules }, areas: r.areas.map((a) => ({ ...a })) });

// Kept in this browser like the preview's other stores, so a chapter the Super Admin opens is still open after a reload.
const KEY = 'ifc-demo-chapters-v2';
interface Saved { rows: Row[]; members: { chapterId: string; profileId: string }[]; coordinators: Coordinator[]; access: (ChapterAccess & { chapterId: string })[] }
function loadSaved(): Saved | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const v = raw ? (JSON.parse(raw) as Saved) : null;
    return v && Array.isArray(v.rows) && Array.isArray(v.members) && Array.isArray(v.coordinators) && Array.isArray(v.access) ? v : null;
  } catch { return null; }
}
const saved = loadSaved();
let rows: Row[] = saved?.rows ?? SEED.map(copy);
let members: { chapterId: string; profileId: string }[] = saved?.members ?? [];
let coordinators: Coordinator[] = saved?.coordinators ?? [];
let access: (ChapterAccess & { chapterId: string })[] = saved?.access ?? [];
let seq = 0;
function keep() {
  try { localStorage.setItem(KEY, JSON.stringify({ rows, members, coordinators, access } satisfies Saved)); } catch { /* private window: memory only */ }
}
export function resetDemoChapters() {
  rows = SEED.map(copy); members = []; coordinators = []; access = []; placements = [];
  leadSettings = structuredClone(DEFAULT_LEADERSHIP_SETTINGS); terms = []; applications = [];
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
/** Tests and the preview: open every chapter (and let guests look around when asked), as the Super Admin would in Admin. */
export function openDemoChapters(guestPreview = false) { rows = rows.map((r) => ({ ...r, isOpen: true, guestPreview })); keep(); }

const on = () => adminStore.isModuleOn('chapters');
/** Every write that went through ends here, so it's kept for the next reload. */
const ok = <T,>(value: T): WriteResult<T> => { keep(); return { ok: true, value }; };
const no = <T,>(error: string): WriteResult<T> => ({ ok: false, errors: [error] });
const log = (v: Viewer, summary: string, detail?: string) => adminStore.log({ actorId: v.member!.id, area: 'site', summary, detail });
const shown = (id: string) => { const m = store.byId(id); return Boolean(m && !m.deletedAt); };

function toChapter(r: Row, v: Viewer): Chapter {
  const me = v.member?.id;
  const coordinatorIds = coordinators.filter((c) => c.chapterId === r.id && shown(c.profileId)).map((c) => c.profileId);
  const areas = r.areas.map((a) => ({ ...a }));
  const mine = me ? access.find((a) => a.chapterId === r.id && a.profileId === me)?.allowed : undefined;
  return {
    id: r.id, slug: r.slug, name: r.name, area: r.area, description: r.description, cover: r.cover ?? chapterStill(r.name), hasCover: Boolean(r.cover?.src),
    picture: r.picture ?? null,
    timeZone: r.timeZone, language: r.language, archivedAt: r.archivedAt ?? null, isOpen: !r.archivedAt && r.isOpen, guestPreview: !r.archivedAt && r.guestPreview, modules: { ...r.modules },
    spaceId: r.spaceId, position: r.position,
    coordinatorIds, areas, takesPart: !r.archivedAt && takesPartIn(v, { coordinatorIds, areas }, me ? placeForChapters(me) : null, mine),
    memberCount: members.filter((m) => m.chapterId === r.id && shown(m.profileId)).length,
    joined: Boolean(me && members.some((m) => m.chapterId === r.id && m.profileId === me)),
  };
}

const ordered = () => [...rows].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

export async function listChapters(v: Viewer): Promise<Chapter[]> {
  return ordered().map((r) => toChapter(r, v)).filter((c) => canSeeChapter(v, c, on()));
}

export async function getChapter(v: Viewer, slug: string): Promise<ChapterDetail | null> {
  const r = rows.find((x) => x.slug === slug);
  if (!r || !canSeeChapter(v, toChapter(r, v), on())) return null;
  const memberIds = v.member ? members.filter((m) => m.chapterId === r.id && shown(m.profileId)).map((m) => m.profileId) : [];
  return { ...toChapter(r, v), memberIds };
}

/** The chapter wall (switch chapter_wall): what this reader gets of the chapter's Room wall; null while it's off. */
export async function getChapterWall(v: Viewer, chapterId: string): Promise<ChapterWall | null> {
  if (!on() || !adminStore.isModuleOn('chapter_wall')) return null;
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return null;
  const c = toChapter(r, v);
  if (!canSeeChapter(v, c, on())) return null;
  const space = r.spaceId ? spaceStore.byId(r.spaceId) : undefined;
  const none: ChapterWall = { mode: 'none', canPost: false, canModerate: false, canPin: false, space: null, preview: [] };
  if (!space) return none;
  const me = v.member?.id;
  const superAdmin = v.member?.platformRole === 'super_admin';
  const lead = Boolean(me && c.coordinatorIds.includes(me));
  const joined = Boolean(me && members.some((m) => m.chapterId === r.id && m.profileId === me));
  const canPost = Boolean(me) && (superAdmin || (!r.archivedAt && (lead || joined)));
  const moderates = Boolean(me && (superAdmin || v.member?.platformRole === 'moderator' || space.moderatorIds?.includes(me)));
  const ref = { id: space.id, slug: space.slug, name: space.name };
  if (canPost || moderates) return { mode: 'full', canPost, canModerate: moderates, canPin: moderates, space: ref, preview: [] };
  if (!r.guestPreview || r.archivedAt || !adminStore.isModuleOn('guest_preview')) return { ...none, mode: 'locked', space: ref };
  return { ...none, mode: 'preview', space: ref, preview: previewRoomPosts(v, space.id, WALL_PREVIEW) };
}

export async function joinChapter(v: Viewer, chapterId: string): Promise<WriteResult<true>> {
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  const c = toChapter(r, v);
  if (!canJoinChapter(v, c, on())) return no(t(c.takesPart || !v.member ? 'core:Chapters.signInToJoin' : 'core:Chapters.areaOnly'));
  if (!members.some((m) => m.chapterId === chapterId && m.profileId === v.member!.id)) members.push({ chapterId, profileId: v.member!.id });
  return ok(true);
}

export async function leaveChapter(v: Viewer, chapterId: string): Promise<WriteResult<true>> {
  if (!v.member) return no(t('core:Chapters.signIn'));
  members = members.filter((m) => !(m.chapterId === chapterId && m.profileId === v.member!.id));
  return ok(true);
}

/** The Space side of the coordinator role: moderate the chapter's Space, and take away only what this added. */
function setSpaceModerator(spaceId: string | null, profileId: string, add: boolean): boolean {
  const space = spaceId ? spaceStore.byId(spaceId) : undefined;
  if (!space) return false;
  const ids = space.moderatorIds ?? [];
  if (add === ids.includes(profileId)) return false;
  adminStore.setSpaceSettings(space.id, { ...adminStore.spaceSettings(space.id), moderatorIds: add ? [...ids, profileId] : ids.filter((x) => x !== profileId) });
  return true;
}

export async function saveChapter(v: Viewer, id: string | null, d: ChapterDraft): Promise<WriteResult<Chapter>> {
  const r = id ? rows.find((x) => x.id === id) : undefined;
  if (id && !r) return no(t('core:Chapters.notHere'));
  const manage = canManageChapters(v);
  if (!manage) {
    if (!r || !canEditChapterPage(v, toChapter(r, v), on())) return no(t('core:Chapters.editorsOnly'));
    if (d.name.trim() !== r.name || d.slug !== r.slug || d.area.trim() !== r.area || d.spaceId !== r.spaceId || d.timeZone !== r.timeZone
      || d.language !== r.language || d.isOpen !== r.isOpen || d.guestPreview !== r.guestPreview) return no(t('core:Chapters.adminFields'));
  }
  const problems = chapterProblems(d);
  if (problems.length) return { ok: false, errors: problems };
  if (rows.some((x) => x.slug === d.slug && x.id !== id)) return no(t('core:Chapters.slugTaken'));
  if (d.spaceId && rows.some((x) => x.spaceId === d.spaceId && x.id !== id)) return no(t('core:Chapters.spaceTaken'));
  // A new chapter starts with no modules on, as in the database (only the ten get the community's pages to start).
  const next: Row = { ...(r ?? { id: `chapter-${Date.now().toString(36)}-${++seq}`, cover: null, modules: {}, areas: [], position: Math.max(0, ...rows.map((x) => x.position)) + 1 }),
    slug: d.slug, name: d.name.trim(), area: d.area.trim(), description: d.description.trim(), spaceId: d.spaceId,
    timeZone: d.timeZone, language: d.language, isOpen: d.isOpen, guestPreview: d.guestPreview } as Row;
  if (r && r.spaceId !== next.spaceId) {
    for (const c of coordinators.filter((x) => x.chapterId === r.id)) {
      if (c.madeSpaceModerator) setSpaceModerator(r.spaceId, c.profileId, false);
      c.madeSpaceModerator = setSpaceModerator(next.spaceId, c.profileId, true);
    }
  }
  rows = r ? rows.map((x) => (x.id === r.id ? next : x)) : [...rows, next];
  log(v, r ? `Edited the ${next.name} chapter` : `Added the ${next.name} chapter`);
  return ok(toChapter(next, v));
}

export async function setChapterCover(v: Viewer, chapterId: string, picture: { src: string; focusX: number; focusY: number; zoom: number } | null): Promise<WriteResult<Chapter>> {
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (!canEditChapterPage(v, toChapter(r, v), on())) return no(t('core:Chapters.editorsOnly'));
  const next: Row = { ...r, cover: picture ? { ...chapterStill(r.name), src: picture.src, focusX: Math.round(picture.focusX), focusY: Math.round(picture.focusY), zoom: Math.round(picture.zoom * 100) / 100 } : null };
  rows = rows.map((x) => (x.id === r.id ? next : x));
  log(v, `Edited the ${r.name} chapter`, 'Changed cover picture');
  return ok(toChapter(next, v));
}

/** The chapter's own picture (its avatar): the Super Admin, member or not, and its coordinators while the switch is on. */
export async function setChapterPicture(v: Viewer, chapterId: string, picture: { src: string; focusX: number; focusY: number; zoom: number } | null): Promise<WriteResult<Chapter>> {
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (!canEditChapterPage(v, toChapter(r, v), on())) return no(t('core:Chapters.editorsOnly'));
  const next: Row = { ...r, picture: picture ? { ...chapterStill(r.name), src: picture.src, focusX: Math.round(picture.focusX), focusY: Math.round(picture.focusY), zoom: Math.round(picture.zoom * 100) / 100 } : null };
  rows = rows.map((x) => (x.id === r.id ? next : x));
  log(v, `Edited the ${r.name} chapter`, 'Changed chapter picture');
  return ok(toChapter(next, v));
}

export async function moveChapter(v: Viewer, chapterId: string, direction: 'up' | 'down'): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminOrder'));
  const list = ordered();
  const i = list.findIndex((x) => x.id === chapterId);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return ok(true);
  const a = list[i]!; const b = list[j]!;
  rows = rows.map((x) => (x.id === a.id ? { ...x, position: b.position } : x.id === b.id ? { ...x, position: a.position } : x));
  if (a.position === b.position) rows = rows.map((x) => (x.id === a.id ? { ...x, position: x.position + (direction === 'up' ? -1 : 1) } : x));
  log(v, `Edited the ${a.name} chapter`, 'Changed order');
  return ok(true);
}

export async function setChapterArchived(v: Viewer, chapterId: string, archived: boolean): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminRemove'));
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (Boolean(r.archivedAt) === archived) return ok(true);
  r.archivedAt = archived ? new Date().toISOString() : null;
  log(v, `${archived ? 'Archived' : 'Restored'} the ${r.name} chapter`);
  return ok(true);
}

/** Compatibility for older admin clients. */
export const removeChapter = (v: Viewer, chapterId: string) => setChapterArchived(v, chapterId, true);

export async function addCoordinator(v: Viewer, chapterId: string, profileId: string): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminCoordinators'));
  const r = rows.find((x) => x.id === chapterId);
  const m = store.byId(profileId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (!m || m.deletedAt) return no(t('core:Chapters.pickMember'));
  if (m.isAi) return no(t('core:Chapters.noAi'));
  if (coordinators.some((c) => c.chapterId === chapterId && c.profileId === profileId)) return ok(true);
  coordinators.push({ chapterId, profileId, madeSpaceModerator: setSpaceModerator(r.spaceId, profileId, true) });
  log(v, `Made ${m.displayName} a coordinator of the ${r.name} chapter`);
  return ok(true);
}

export async function removeCoordinator(v: Viewer, chapterId: string, profileId: string): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminCoordinators'));
  const r = rows.find((x) => x.id === chapterId);
  const c = coordinators.find((x) => x.chapterId === chapterId && x.profileId === profileId);
  if (!r || !c) return ok(true);
  if (c.madeSpaceModerator) setSpaceModerator(r.spaceId, profileId, false);
  coordinators = coordinators.filter((x) => x !== c);
  log(v, `${store.byId(profileId)?.displayName ?? 'A member'} no longer coordinates the ${r.name} chapter`);
  return ok(true);
}

/** Turns one page on or off for a chapter's site (the Super Admin, Admin > Chapters). */
export async function setChapterModule(v: Viewer, chapterId: string, moduleId: ChapterModuleId, enabled: boolean): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminModules'));
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (!(CHAPTER_MODULE_IDS as readonly string[]).includes(moduleId)) return no(t('core:Chapters.tryAgain'));
  if ((r.modules[moduleId] === true) === enabled) return ok(true);
  rows = rows.map((x) => (x.id === r.id ? { ...x, modules: { ...x.modules, [moduleId]: enabled } } : x));
  log(v, `Turned ${moduleId} ${enabled ? 'on' : 'off'} for the ${r.name} chapter`);
  return ok(true);
}

/** Adds a place the chapter covers (the Super Admin). */
export async function addChapterArea(v: Viewer, chapterId: string, area: Omit<ChapterArea, 'id'>): Promise<WriteResult<ChapterArea>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminAreas'));
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  const a = { countryCode: area.countryCode.trim().toUpperCase(), region: area.region.trim(), city: area.city.trim() };
  const problems = areaProblems(a);
  if (problems.length) return { ok: false, errors: problems };
  const key = (x: Omit<ChapterArea, 'id'>) => `${x.countryCode}|${x.region.toLowerCase()}|${x.city.toLowerCase()}`;
  if (r.areas.some((x) => key(x) === key(a))) return no(t('core:Chapters.areaThere'));
  const added = { id: `area-${Date.now().toString(36)}-${++seq}`, ...a };
  rows = rows.map((x) => (x.id === r.id ? { ...x, areas: [...x.areas, added] } : x));
  log(v, `Added ${areaLabel(a)} to the ${r.name} chapter's area`);
  return ok(added);
}

export async function removeChapterArea(v: Viewer, chapterId: string, areaId: string): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminAreas'));
  const r = rows.find((x) => x.id === chapterId);
  const a = r?.areas.find((x) => x.id === areaId);
  if (!r || !a) return ok(true);
  rows = rows.map((x) => (x.id === r.id ? { ...x, areas: x.areas.filter((y) => y.id !== areaId) } : x));
  log(v, `Took ${areaLabel(a)} out of the ${r.name} chapter's area`);
  return ok(true);
}

/** Invites and holds on one chapter, for the Super Admin and its coordinators. */
export async function listChapterAccess(v: Viewer, chapterId: string): Promise<ChapterAccess[]> {
  const r = rows.find((x) => x.id === chapterId);
  if (!r || !canInviteToChapter(v, toChapter(r, v), on())) return [];
  return access.filter((a) => a.chapterId === chapterId && shown(a.profileId)).map(({ chapterId: _c, ...a }) => a);
}

/**
 * Invites a member from elsewhere (allowed true: the Super Admin or a coordinator), keeps one out (allowed false: the
 * Super Admin), or takes either back (null). Logged with who and when.
 */
export async function setChapterAccess(v: Viewer, chapterId: string, profileId: string, allowed: boolean | null): Promise<WriteResult<true>> {
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  const m = store.byId(profileId);
  if (!m || m.deletedAt) return no(t('core:Chapters.pickMember'));
  const admin = canManageChapters(v);
  const current = access.find((a) => a.chapterId === chapterId && a.profileId === profileId);
  if (!canInviteToChapter(v, toChapter(r, v), on())) return no(t('core:Chapters.inviteWho'));
  // Coordinators invite and take back invites; holds are the Super Admin's.
  if (!admin && (allowed === false || current?.allowed === false)) return no(t('core:Chapters.holdAdmin'));
  if (allowed === null) {
    if (!current) return ok(true);
    access = access.filter((a) => a !== current);
    log(v, current.allowed ? `Took back ${m.displayName}'s invite to the ${r.name} chapter` : `Stopped keeping ${m.displayName} out of the ${r.name} chapter`);
    return ok(true);
  }
  if (current?.allowed === allowed) return ok(true);
  access = [...access.filter((a) => a !== current), { chapterId, profileId, allowed, setAt: new Date().toISOString(), setBy: v.member!.id }];
  log(v, allowed ? `Invited ${m.displayName} to the ${r.name} chapter` : `Kept ${m.displayName} out of the ${r.name} chapter`);
  return ok(true);
}

/** The chapters a member joined, for their profile (members only, as on the live site). */
export async function chaptersOf(v: Viewer, profileId: string): Promise<string[]> {
  if (!v.member || !shown(profileId)) return [];
  const visible = new Set((await listChapters(v)).map((c) => c.id));
  return members.filter((m) => m.profileId === profileId && visible.has(m.chapterId)).map((m) => m.chapterId);
}

/**
 * "No chapter yet" (switch chapter_gap_hints, off to start): per city, how many members' places no chapter covers, top
 * 10, counts only. The Super Admin and chapter coordinators only; members who hide their location aren't counted. The
 * data service's GET /chapters/gaps does the same.
 */
export async function listChapterGaps(v: Viewer): Promise<ChapterGap[]> {
  if (!adminStore.isModuleOn('chapter_gap_hints')) return [];
  const me = v.member?.id;
  if (!canManageChapters(v) && !(me && on() && coordinators.some((c) => c.profileId === me))) return [];
  const areas = rows.flatMap((r) => r.areas);
  const byMember = useSettingsStore.getState().byMember;
  const groups = new Map<string, ChapterGap>();
  for (const m of store.all()) {
    if (m.deletedAt || m.isAi || !settingsFor(byMember, m.id).privacy.showLocation) continue;
    const place = placeForChapters(m.id);
    if (!place || placeInArea(place, areas)) continue;
    const key = [place.countryCode, foldText(place.region), foldText(place.city)].join('|');
    const g = groups.get(key) ?? { countryCode: place.countryCode, region: place.region.trim(), city: place.city.trim(), members: 0 };
    g.members++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.members - a.members || `${a.countryCode}${a.region}${a.city}`.localeCompare(`${b.countryCode}${b.region}${b.city}`)).slice(0, 10);
}

// Chapter auto-join in the preview. The data service places members itself (src/modules/chapters.js, autoPlace); the
// preview keeps placements made with placeDemoMember (tests and the demo), with the same notice, switch and leave.
let placements: { profileId: string; chapterId: string; kind: 'joined' | 'suggested'; dismissed: boolean }[] = [];
/** The preview's stand-in for the data service placing a member (joined adds them to the chapter). */
export function placeDemoMember(profileId: string, chapterId: string, kind: 'joined' | 'suggested') {
  placements = [{ profileId, chapterId, kind, dismissed: false }, ...placements.filter((p) => !(p.profileId === profileId && p.chapterId === chapterId))];
  if (kind === 'joined' && !members.some((m) => m.chapterId === chapterId && m.profileId === profileId)) members.push({ chapterId, profileId });
}

export async function getChapterPlacement(v: Viewer): Promise<ChapterPlacement> {
  const me = v.member?.id;
  if (!me || !adminStore.isModuleOn('chapter_auto_join')) return NO_PLACEMENT;
  const card = (id: string) => { const r = rows.find((x) => x.id === id); return r ? { id: r.id, slug: r.slug, name: r.name } : null; };
  const inIt = (id: string) => members.some((m) => m.chapterId === id && m.profileId === me);
  const mine = placements.filter((p) => p.profileId === me && !p.dismissed);
  const joined = mine.find((p) => p.kind === 'joined' && inIt(p.chapterId));
  const suggested = mine.find((p) => p.kind === 'suggested' && !inIt(p.chapterId) && rows.find((r) => r.id === p.chapterId)?.isOpen);
  const place = placeForChapters(me);
  const switchTo = joined && place
    ? rows.filter((r) => r.id !== joined.chapterId && r.isOpen && !inIt(r.id) && placeInArea(place, r.areas)).map((r) => ({ id: r.id, slug: r.slug, name: r.name }))
    : [];
  return { joined: joined ? card(joined.chapterId) : null, switchTo, suggested: suggested ? card(suggested.chapterId) : null };
}
export async function dismissChapterPlacement(v: Viewer, chapterId: string): Promise<WriteResult<true>> {
  placements = placements.map((p) => (p.profileId === v.member?.id && p.chapterId === chapterId ? { ...p, dismissed: true } : p));
  return ok(true);
}
export async function switchChapter(v: Viewer, fromId: string, toId: string): Promise<WriteResult<true>> {
  const target = rows.find((r) => r.id === toId);
  if (!target || toId === fromId) return no(t('core:Chapters.notHere'));
  if (!canJoinChapter(v, toChapter(target, v), on())) return no(t('core:Chapters.areaOnly'));
  await leaveChapter(v, fromId);
  return joinChapter(v, toId);
}

// Chapter Rooms: the data service makes them (src/modules/chapters.js). The preview lists the chapters without a Space
// the same way, and says the Rooms are made by the data service.
export async function planChapterRooms(v: Viewer): Promise<ChapterRoomPlan | null> {
  if (!canManageChapters(v)) return null;
  return {
    on: adminStore.isModuleOn('chapter_rooms'),
    chapters: ordered().filter((r) => !r.spaceId).map((r) => {
      const coords = coordinators.filter((c) => c.chapterId === r.id).map((c) => c.profileId);
      const people = new Set([...coords, ...members.filter((m) => m.chapterId === r.id).map((m) => m.profileId)]);
      return { chapterId: r.id, name: r.name, moderators: coords.length, members: people.size };
    }),
  };
}
export async function createChapterRooms(v: Viewer): Promise<WriteResult<ChapterRoomsMade>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminModules'));
  return no(t('admin:Chapters.roomsPreviewOnly'));
}

// Chapter leadership in the preview, with the data service's rules (src/modules/chapterRoles.js): the Chapter Producer is
// the coordinator role; only the Super Admin approves or declines; up to perRole people; terms; one-click step down.
// Leadership calls here count members who joined (the data service counts those active in the last 90 days).
let leadSettings: LeadershipSettings = structuredClone(DEFAULT_LEADERSHIP_SETTINGS);
let terms: { chapterId: string; profileId: string; role: LeadershipRole; endsAt: string }[] = [];
let applications: (LeadershipApplication & { agreedAt: string })[] = [];
const leadOn = () => adminStore.isModuleOn('chapter_roles');
const roleHolders = (chapterId: string, role: LeadershipRole) => role === 'chapter'
  ? coordinators.filter((c) => c.chapterId === chapterId).map((c) => ({ profileId: c.profileId, endsAt: terms.find((x) => x.chapterId === chapterId && x.role === 'chapter' && x.profileId === c.profileId)?.endsAt ?? null }))
  : terms.filter((x) => x.chapterId === chapterId && x.role === role).map((x) => ({ profileId: x.profileId, endsAt: x.endsAt }));

export async function getChapterLeadership(v: Viewer, chapterId: string): Promise<ChapterLeadership | null> {
  const r = rows.find((x) => x.id === chapterId);
  if (!leadOn() || !r || !canSeeChapter(v, toChapter(r, v), on())) return null;
  const me = v.member?.id;
  const count = members.filter((m) => m.chapterId === chapterId && shown(m.profileId)).length;
  const calls = adminStore.isModuleOn('chapter_leadership_calls');
  return {
    roles: LEADERSHIP_ROLES.map((role) => {
      const holders = roleHolders(chapterId, role);
      return { role, title: leadSettings.titles[role], holders, max: leadSettings.perRole,
        call: calls && holders.length === 0 && count >= (role === 'chapter' ? leadSettings.callProducerAt : leadSettings.callOthersAt) };
    }),
    pending: me ? applications.filter((a) => a.chapterId === chapterId && a.profileId === me && a.status === 'pending').map((a) => ({ id: a.id, role: a.role })) : [],
    canApply: Boolean(me && members.some((m) => m.chapterId === chapterId && m.profileId === me) && !v.member?.isAi),
    agreement: '2026-12-13-draft.2',
    // The preview doesn't run elections (the data service's daily job does); here the Super Admin approves directly.
    elections: false,
  };
}

export async function applyForChapterRole(v: Viewer, chapterId: string, input: LeadershipApplicationInput): Promise<WriteResult<string>> {
  if (!leadOn()) return no(t('chapters:Leadership.off'));
  const r = rows.find((x) => x.id === chapterId);
  const me = v.member?.id;
  if (!r || !me) return no(t('core:Chapters.notHere'));
  const problems: string[] = [];
  if (!(LEADERSHIP_ROLES as readonly string[]).includes(input.role)) problems.push(t('chapters:Leadership.pickRole'));
  if (input.why.trim().length < 10 || input.why.trim().length > 600) problems.push(t('chapters:Leadership.whyLength'));
  if (input.availability.trim().length < 2 || input.availability.trim().length > 200) problems.push(t('chapters:Leadership.availabilityLength'));
  if (!input.agreed) problems.push(t('chapters:Leadership.agreeFirst'));
  if (problems.length) return { ok: false, errors: problems };
  if (!members.some((m) => m.chapterId === chapterId && m.profileId === me)) return no(t('chapters:Leadership.joinFirst'));
  if (roleHolders(chapterId, input.role).some((h) => h.profileId === me)) return no(t('chapters:Leadership.alreadyHold'));
  if (applications.some((a) => a.chapterId === chapterId && a.profileId === me && a.role === input.role && a.status === 'pending')) return no(t('chapters:Leadership.alreadyApplied'));
  const m = store.byId(me);
  const id = `lead-${Date.now().toString(36)}-${++seq}`;
  applications = [{ id, chapterId, chapterName: r.name, chapterSlug: r.slug, role: input.role, title: leadSettings.titles[input.role], profileId: me,
    name: m?.displayName ?? null, handle: m?.handle ?? null, why: input.why.trim(), availability: input.availability.trim(), status: 'pending',
    createdAt: new Date().toISOString(), agreedAt: new Date().toISOString(), openingId: null, eligible: false }, ...applications];
  log(v, `Applied to be ${leadSettings.titles[input.role]} of the ${r.name} chapter`);
  return ok(id);
}

export async function stepDownFromChapterRole(v: Viewer, chapterId: string, role: LeadershipRole): Promise<WriteResult<true>> {
  const r = rows.find((x) => x.id === chapterId);
  const me = v.member?.id;
  if (!leadOn() || !r || !me) return no(t('core:Chapters.notHere'));
  if (!roleHolders(chapterId, role).some((h) => h.profileId === me)) return no(t('chapters:Leadership.dontHold'));
  terms = terms.filter((x) => !(x.chapterId === chapterId && x.profileId === me && x.role === role));
  if (role === 'chapter') {
    for (const c of coordinators.filter((x) => x.chapterId === chapterId && x.profileId === me)) if (c.madeSpaceModerator) setSpaceModerator(r.spaceId, me, false);
    coordinators = coordinators.filter((x) => !(x.chapterId === chapterId && x.profileId === me));
  }
  log(v, `Stepped down as ${leadSettings.titles[role]} of the ${r.name} chapter`);
  return ok(true);
}

export async function listLeadershipApplications(v: Viewer): Promise<LeadershipApplication[]> {
  if (!canManageChapters(v)) return [];
  return applications.map(({ agreedAt: _a, ...a }) => a);
}

/** The Super Admin only (owner rule), as on the data service. */
export async function decideLeadershipApplication(v: Viewer, applicationId: string, approve: boolean): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('chapters:Leadership.adminOnly'));
  if (!leadOn()) return no(t('chapters:Leadership.off'));
  const a = applications.find((x) => x.id === applicationId);
  if (!a) return no(t('core:Chapters.notHere'));
  if (a.status !== 'pending') return no(t('chapters:Leadership.answered'));
  const r = rows.find((x) => x.id === a.chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  if (approve) {
    if (roleHolders(r.id, a.role).length >= leadSettings.perRole) return no(t('chapters:Leadership.full', { title: leadSettings.titles[a.role], n: leadSettings.perRole }));
    terms.push({ chapterId: r.id, profileId: a.profileId, role: a.role, endsAt: new Date(Date.now() + leadSettings.termMonths * 30.44 * 86400e3).toISOString() });
    if (a.role === 'chapter' && !coordinators.some((c) => c.chapterId === r.id && c.profileId === a.profileId)) {
      coordinators.push({ chapterId: r.id, profileId: a.profileId, madeSpaceModerator: setSpaceModerator(r.spaceId, a.profileId, true) });
    }
  }
  applications = applications.map((x) => (x.id === a.id ? { ...x, status: approve ? 'approved' : 'declined' } : x));
  log(v, `${approve ? 'Approved' : 'Declined'} ${a.name ?? 'a member'} as ${leadSettings.titles[a.role]} of the ${r.name} chapter`);
  return ok(true);
}

export async function getLeadershipSettings(v: Viewer): Promise<LeadershipSettings | null> {
  return canManageChapters(v) ? structuredClone(leadSettings) : null;
}
export async function saveLeadershipSettings(v: Viewer, next: LeadershipSettings): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('chapters:Leadership.adminOnly'));
  const problems: string[] = [];
  if (LEADERSHIP_ROLES.some((x) => next.titles[x].trim().length < 2 || next.titles[x].trim().length > 60)) problems.push(t('chapters:Leadership.titleLength'));
  if (!Number.isInteger(next.termMonths) || next.termMonths < 1 || next.termMonths > 36) problems.push(t('chapters:Leadership.termRange'));
  if (![next.callProducerAt, next.callOthersAt].every((x) => Number.isInteger(x) && x >= 1)) problems.push(t('chapters:Leadership.thresholdWhole'));
  if (!Number.isInteger(next.perRole) || next.perRole < 1 || next.perRole > 5) problems.push(t('chapters:Leadership.perRoleRange'));
  if (![next.applyDays, next.voteDays].every((x) => Number.isInteger(x) && x >= 1 && x <= 60)) problems.push(t('chapters:Leadership.daysRange'));
  if (!Number.isInteger(next.voterMinAgeDays) || next.voterMinAgeDays < 0 || next.voterMinAgeDays > 365) problems.push(t('chapters:Leadership.voterAgeRange'));
  if (!Number.isInteger(next.minVotes) || next.minVotes < 1 || next.minVotes > 1000) problems.push(t('chapters:Leadership.minVotesRange'));
  if (problems.length) return { ok: false, errors: problems };
  leadSettings = { ...structuredClone(next), titles: Object.fromEntries(LEADERSHIP_ROLES.map((x) => [x, next.titles[x].trim()])) as LeadershipSettings['titles'] };
  log(v, 'Changed the chapter leadership settings');
  return ok(true);
}

// Chapter elections run on the data service (its daily job opens, closes and counts). The preview shows no openings,
// and its writes say so; the Super Admin-only rule is checked first, as on the data service.
export async function getChapterElections(_v: Viewer, _chapterId: string): Promise<ChapterElection[]> { return []; }
export async function voteInElection(_v: Viewer, _chapterId: string, _openingId: string, _applicationId: string): Promise<WriteResult<true>> {
  return no(t('chapters:Leadership.electionsPreviewOnly'));
}
export async function answerLeadershipOffer(_v: Viewer, _chapterId: string, _openingId: string, _accept: boolean): Promise<WriteResult<true>> {
  return no(t('chapters:Leadership.electionsPreviewOnly'));
}
export async function markLeadershipEligible(v: Viewer, _applicationId: string, _eligible: boolean): Promise<WriteResult<true>> {
  return no(t(canManageChapters(v) ? 'chapters:Leadership.electionsPreviewOnly' : 'chapters:Leadership.adminOnly'));
}
export async function listElectionOpenings(_v: Viewer): Promise<ElectionOpening[]> { return []; }
export async function confirmElection(v: Viewer, _openingId: string, _applicationId: string): Promise<WriteResult<true>> {
  return no(t(canManageChapters(v) ? 'chapters:Leadership.electionsPreviewOnly' : 'chapters:Leadership.adminOnly'));
}

// Part F in the preview, with the data service's rules (chapterLocal.js, chapterMeetups.js, chapterChallenges.js). The
// production guide and venues work here; the meetup rule is kept but its dates are made by the data service's daily job,
// and the chapter leaderboard is the data service's too (the preview shows none).
type GuideRow = GuideEntry & { chapterId: string; area: string; suggestedBy: string };
let guideRows: GuideRow[] = [];
let venueRows: (ChapterVenue & { chapterId: string })[] = [];
let meetupRules: (MeetupRule & { chapterId: string })[] = [];
const switchOn = (id: Parameters<typeof adminStore.isModuleOn>[0]) => on() && adminStore.isModuleOn(id);
const isMember = (chapterId: string, who?: string | null) => Boolean(who && members.some((m) => m.chapterId === chapterId && m.profileId === who));
/** The chapter's Producers: its coordinators always; the other roles while chapter leadership is on. */
const isProducerOf = (chapterId: string, who: string | undefined, roles: LeadershipRole[] = [...LEADERSHIP_ROLES]) =>
  Boolean(who && roles.some((r) => (r === 'chapter' || leadOn()) && roleHolders(chapterId, r).some((h) => h.profileId === who)));
const keepsVenues = (v: Viewer, chapterId: string) => canManageChapters(v) || isProducerOf(chapterId, v.member?.id, ['events']);
const httpsLink = (x: string) => /^https:\/\/\S+$/.test(x);

export async function getChapterGuide(v: Viewer, chapterId: string): Promise<ChapterGuide | null> {
  const r = rows.find((x) => x.id === chapterId);
  if (!switchOn('chapter_production_guide') || !r || !canSeeChapter(v, toChapter(r, v), on())) return null;
  const me = v.member?.id;
  const decides = canManageChapters(v) || isProducerOf(chapterId, me);
  const seesArea = decides || isMember(chapterId, me);
  const shownRows = guideRows.filter((e) => e.chapterId === chapterId && (e.status === 'approved' || (e.status === 'pending' && (decides || e.suggestedBy === me))));
  return {
    entries: shownRows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)).map(({ chapterId: _c, suggestedBy, ...e }) => ({
      ...e, area: seesArea ? e.area : null, mine: suggestedBy === me,
      suggestedByName: decides && e.status === 'pending' ? store.byId(suggestedBy)?.displayName ?? null : null,
    })),
    canSuggest: isMember(chapterId, me) && !v.member?.isAi, canDecide: decides, seesArea,
  };
}
export async function suggestGuideEntry(v: Viewer, chapterId: string, input: GuideEntryInput): Promise<WriteResult<string>> {
  if (!switchOn('chapter_production_guide')) return no(t('chapters:Guide.off'));
  const me = v.member?.id;
  if (!me || !isMember(chapterId, me)) return no(t('chapters:Guide.joinFirst'));
  const e = { kind: input.kind, name: input.name.trim(), link: input.link.trim(), area: input.area.trim(), note: input.note.trim() };
  const problems: string[] = [];
  if (!(GUIDE_KINDS as readonly string[]).includes(e.kind)) problems.push(t('chapters:Guide.pickKind'));
  if (e.name.length < 2 || e.name.length > 120) problems.push(t('chapters:Guide.nameLength'));
  if (e.link && !httpsLink(e.link)) problems.push(t('chapters:Guide.linkHttps'));
  if (e.area.length > 120 || e.note.length > 600) problems.push(t('chapters:Guide.tooLong'));
  if (problems.length) return { ok: false, errors: problems };
  const id = `guide-${Date.now().toString(36)}-${++seq}`;
  guideRows = [...guideRows, { ...e, id, chapterId, status: 'pending', suggestedBy: me, mine: true, suggestedByName: null }];
  log(v, `Suggested ${e.name} for a chapter’s production guide`);
  return ok(id);
}
export async function decideGuideEntry(v: Viewer, chapterId: string, entryId: string, approve: boolean): Promise<WriteResult<true>> {
  if (!switchOn('chapter_production_guide')) return no(t('chapters:Guide.off'));
  if (!canManageChapters(v) && !isProducerOf(chapterId, v.member?.id)) return no(t('chapters:Guide.producersOnly'));
  const e = guideRows.find((x) => x.id === entryId && x.chapterId === chapterId);
  if (!e) return no(t('core:Chapters.notHere'));
  if (e.status !== 'pending') return no(t('chapters:Leadership.answered'));
  guideRows = guideRows.map((x) => (x.id === entryId ? { ...x, status: approve ? 'approved' : 'declined' } : x));
  log(v, `${approve ? 'Approved' : 'Declined'} ${e.name} for a chapter’s production guide`);
  return ok(true);
}
export async function removeGuideEntry(v: Viewer, chapterId: string, entryId: string): Promise<WriteResult<true>> {
  if (!canManageChapters(v) && !isProducerOf(chapterId, v.member?.id)) return no(t('chapters:Guide.producersOnly'));
  guideRows = guideRows.filter((x) => !(x.id === entryId && x.chapterId === chapterId));
  return ok(true);
}

export async function getChapterVenues(v: Viewer, chapterId: string): Promise<ChapterVenues | null> {
  const r = rows.find((x) => x.id === chapterId);
  if (!switchOn('chapter_venues') || !r || !canSeeChapter(v, toChapter(r, v), on())) return null;
  return { venues: venueRows.filter((x) => x.chapterId === chapterId).map(({ chapterId: _c, ...x }) => x).sort((a, b) => a.name.localeCompare(b.name)), canEdit: keepsVenues(v, chapterId) };
}
export async function saveChapterVenue(v: Viewer, chapterId: string, venue: ChapterVenueInput): Promise<WriteResult<string>> {
  if (!switchOn('chapter_venues')) return no(t('chapters:Venues.off'));
  if (!keepsVenues(v, chapterId)) return no(t('chapters:Venues.keepersOnly'));
  const x = { name: venue.name.trim(), address: venue.address.trim(), kind: venue.kind.trim(), notes: venue.notes.trim(), contactLink: venue.contactLink.trim() };
  if (x.name.length < 2 || x.name.length > 120) return no(t('chapters:Venues.nameLength'));
  if (x.contactLink && !(httpsLink(x.contactLink) || /^mailto:[^\s@]+@[^\s@]+$/.test(x.contactLink))) return no(t('chapters:Venues.contactLink'));
  if (venue.id) {
    if (!venueRows.some((y) => y.id === venue.id && y.chapterId === chapterId)) return no(t('core:Chapters.notHere'));
    venueRows = venueRows.map((y) => (y.id === venue.id ? { ...y, ...x } : y));
    return ok(venue.id);
  }
  const id = `venue-${Date.now().toString(36)}-${++seq}`;
  venueRows = [...venueRows, { ...x, id, chapterId }];
  log(v, `Added the venue ${x.name} to a chapter`);
  return ok(id);
}
export async function removeChapterVenue(v: Viewer, chapterId: string, venueId: string): Promise<WriteResult<true>> {
  if (!keepsVenues(v, chapterId)) return no(t('chapters:Venues.keepersOnly'));
  venueRows = venueRows.filter((x) => !(x.id === venueId && x.chapterId === chapterId));
  return ok(true);
}
export async function venuesForSpace(v: Viewer, spaceId: string): Promise<ChapterVenue[]> {
  const r = rows.find((x) => x.spaceId === spaceId);
  if (!switchOn('chapter_venues') || !r || !keepsVenues(v, r.id)) return [];
  return venueRows.filter((x) => x.chapterId === r.id).map(({ chapterId: _c, ...x }) => x);
}

export async function getChapterMeetup(v: Viewer, chapterId: string): Promise<ChapterMeetup | null> {
  const r = rows.find((x) => x.id === chapterId);
  if (!switchOn('chapter_meetup_rhythm') || !r || !canSeeChapter(v, toChapter(r, v), on())) return null;
  const rule = meetupRules.find((x) => x.chapterId === chapterId);
  return { rule: rule ? (({ chapterId: _c, ...x }) => x)(rule) : null, upcoming: [], canEdit: keepsVenues(v, chapterId), hasRoom: Boolean(r.spaceId) };
}
export async function setChapterMeetup(v: Viewer, chapterId: string, rule: MeetupRule): Promise<WriteResult<true>> {
  if (!switchOn('chapter_meetup_rhythm')) return no(t('chapters:Meetup.off'));
  if (!keepsVenues(v, chapterId)) return no(t('chapters:Venues.keepersOnly'));
  const problems: string[] = [];
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) problems.push(t('chapters:Meetup.pickTime'));
  if (rule.title.trim().length < 2 || rule.title.trim().length > 120) problems.push(t('chapters:Meetup.titleLength'));
  const venue = rule.venueId ? venueRows.find((x) => x.id === rule.venueId && x.chapterId === chapterId) : null;
  const location = venue ? [venue.name, venue.address].filter(Boolean).join(', ') : rule.location.trim();
  if (location.length < 2) problems.push(t('chapters:Meetup.where'));
  if (problems.length) return { ok: false, errors: problems };
  meetupRules = [...meetupRules.filter((x) => x.chapterId !== chapterId), { ...rule, title: rule.title.trim(), location, chapterId }];
  log(v, 'Set a chapter’s monthly meetup');
  return ok(true);
}
export async function removeChapterMeetup(v: Viewer, chapterId: string): Promise<WriteResult<true>> {
  if (!keepsVenues(v, chapterId)) return no(t('chapters:Venues.keepersOnly'));
  meetupRules = meetupRules.filter((x) => x.chapterId !== chapterId);
  return ok(true);
}

export async function getChapterBoard(_v: Viewer, _challengeId: string): Promise<ChapterBoardRow[]> { return []; }
export async function setInterChapter(v: Viewer, _challengeId: string, _on: boolean): Promise<WriteResult<true>> {
  return no(t(canManageChapters(v) ? 'chapters:Versus.previewOnly' : 'chapters:Leadership.adminOnly'));
}
export async function setShowOnChapterBoard(_v: Viewer, _entryId: string, _show: boolean): Promise<WriteResult<true>> { return no(t('chapters:Versus.previewOnly')); }
export async function listChapterChallengeEntries(_v: Viewer, _chapterId: string): Promise<ChapterChallengeEntry[]> { return []; }
export async function setEntryChapterCounted(_v: Viewer, _entryId: string, _counted: boolean): Promise<WriteResult<true>> { return no(t('chapters:Versus.previewOnly')); }

/** Tests: forget the preview's part F data. */
export function resetDemoPartF() { guideRows = []; venueRows = []; meetupRules = []; }

