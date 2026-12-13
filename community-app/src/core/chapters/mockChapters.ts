/** The preview's chapters, kept in this browser tab, with the same rules as the live site (./types.ts). */
import { t } from '@/core/i18n';
import { adminStore, spaceStore } from '../api/adminStore';
import { store } from '../api/store';
import { placeForChapters } from '../location/mockLocation';
import { seedAreasFor } from './seedAreas';
import type { WriteResult } from '../profile/schema';
import type { MockStill, Viewer } from '../types';
import {
  CHAPTER_MODULE_IDS, areaLabel, areaProblems, canEditChapterPage, canInviteToChapter, canJoinChapter, canManageChapters, canSeeChapter,
  chapterProblems, chapterStill, parentProblem, takesPartIn,
  type Chapter, type ChapterAccess, type ChapterArea, type ChapterDetail, type ChapterDraft, type ChapterLanguage, type ChapterModuleId,
} from './types';

interface Row {
  id: string; slug: string; name: string; area: string; description: string; cover: MockStill | null; spaceId: string | null; position: number;
  timeZone: string; language: ChapterLanguage; isOpen: boolean; guestPreview: boolean; modules: Partial<Record<ChapterModuleId, boolean>>;
  areas: ChapterArea[];
  /** The hub it's under (Chapter hubs); missing in rows kept before hubs. */
  parentId?: string | null;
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
  rows = SEED.map(copy); members = []; coordinators = []; access = [];
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
/** Tests and the preview: open every chapter (and let guests look around when asked), as the Super Admin would in Admin. */
export function openDemoChapters(guestPreview = false) { rows = rows.map((r) => ({ ...r, isOpen: true, guestPreview })); keep(); }

const on = () => adminStore.isModuleOn('chapters');
/** The hub link shows while Chapter hubs is on (it folds under chapters); the Super Admin always sees it. */
const hubsShown = (v: Viewer) => canManageChapters(v) || adminStore.isModuleOn('chapter_hubs');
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
    timeZone: r.timeZone, language: r.language, isOpen: r.isOpen, guestPreview: r.guestPreview, modules: { ...r.modules },
    spaceId: r.spaceId, position: r.position,
    coordinatorIds, areas, takesPart: takesPartIn(v, { coordinatorIds, areas }, me ? placeForChapters(me) : null, mine),
    memberCount: members.filter((m) => m.chapterId === r.id && shown(m.profileId)).length,
    joined: Boolean(me && members.some((m) => m.chapterId === r.id && m.profileId === me)),
    parentId: hubsShown(v) ? r.parentId ?? null : null,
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

/** Puts a chapter (and everything under it) under another, or takes it out (null): the Super Admin; no cycles, at most
 *  MAX_CHAPTER_DEPTH levels (parentProblem). */
export async function setChapterParent(v: Viewer, chapterId: string, parentId: string | null): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminParent'));
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  const problem = parentProblem(rows.map((x) => ({ id: x.id, name: x.name, parentId: x.parentId ?? null })), chapterId, parentId);
  if (problem) return no(t(`core:Chapters.${problem.key}`, { name: problem.name ?? '', max: problem.max ?? 0 }));
  if ((r.parentId ?? null) === parentId) return ok(true);
  const hub = rows.find((x) => x.id === (parentId ?? r.parentId));
  rows = rows.map((x) => (x.id === r.id ? { ...x, parentId } : x));
  log(v, parentId ? `Put the ${r.name} chapter under ${hub?.name ?? 'a hub'}` : `Took the ${r.name} chapter out of ${hub?.name ?? 'its hub'}`);
  return ok(true);
}

export async function removeChapter(v: Viewer, chapterId: string): Promise<WriteResult<true>> {
  if (!canManageChapters(v)) return no(t('core:Chapters.adminRemove'));
  const r = rows.find((x) => x.id === chapterId);
  if (!r) return no(t('core:Chapters.notHere'));
  // As the data service: a chapter with chapters under it isn't taken away until they're moved or taken away first.
  if (rows.some((x) => x.parentId === r.id)) return no(t('core:Chapters.archiveChildren', { name: r.name }));
  for (const c of coordinators.filter((x) => x.chapterId === r.id)) if (c.madeSpaceModerator) setSpaceModerator(r.spaceId, c.profileId, false);
  rows = rows.filter((x) => x.id !== r.id);
  members = members.filter((m) => m.chapterId !== r.id);
  coordinators = coordinators.filter((c) => c.chapterId !== r.id);
  access = access.filter((a) => a.chapterId !== r.id);
  log(v, `Removed the ${r.name} chapter`);
  return ok(true);
}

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
