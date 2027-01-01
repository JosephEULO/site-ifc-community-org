/** DEMO for the preview and the tests: the same rules as the data service, kept in this tab only. */
import { adminStore } from '../api/adminStore';
import { buildViewer, profileIsPublic } from '../api/mockApi';
import { store } from '../api/store';
import { blockedBetween } from '../collab/mockCollab';
import { t } from '../i18n';
import { reportProblems, type ReportReason } from '../moderation/reports';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import {
  MAX_PHOTO_DESCRIPTION, MAX_PHOTOS, NO_PHOTOS, PHOTO_COLLECTIONS, PHOTO_VISIBLE_TO,
  type NewPhoto, type PhotoDetails, type PhotoReportItem, type PhotoVisibleTo, type ProfilePhoto, type ProfilePhotos,
} from './types';

interface Row extends ProfilePhoto { ownerId: string; visibleTo: PhotoVisibleTo; hidden: boolean }
interface Report { photoId: string; reporterId: string; reason: ReportReason; note: string; at: string; open: boolean }

const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T15:00:00.000Z`;
const demo = (ownerId: string, n: number, file: string, collection: Row['collection'], description: string, visibleTo: PhotoVisibleTo = 'everyone'): Row =>
  ({ id: `photo-${ownerId}-${n}`, ownerId, path: `${ownerId}/${file}`, src: `/demo/${file}.webp`, collection, description, visibleTo, hidden: false, createdAt: at(20 - n) });
/** Made-up people, with the pictures the preview already ships. */
const sample = (): Row[] => [
  demo('m-maya', 1, 'space-indie-filmmakers', 'on_set', 'Waiting for the last ten minutes of light.'),
  demo('m-maya', 2, 'person-maya-okafor', 'headshots', 'Headshot, 2026.'),
  demo('m-maya', 3, 'demo-daemons', 'stills', 'Still from a short about night-shift nurses.'),
  demo('m-maya', 4, 'demo-persona', 'stills', 'Night exterior, one light on the street.'),
  demo('m-maya', 5, 'demo-help-next-door', 'on_set', 'Camera test on the roof.'),
  demo('m-maya', 6, 'space-cinematography', 'on_set', '', 'members'),
  demo('m-maya', 7, 'demo-its-okay', 'stills', 'A frame I haven’t shared yet.', 'me'),
  demo('m-theo', 1, 'person-theo-marsh', 'headshots', 'Headshot, 2026.'),
  demo('m-theo', 2, 'event-rough-cuts', 'on_set', 'First day in the chair.'),
];
let rows = sample();
let reports: Report[] = [];
let seq = 0;

const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
const no = (...errors: string[]) => ({ ok: false as const, errors });
const say = (key: string, values?: Record<string, unknown>) => t(`mod_profile_photos:errors.${key}`, values);
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const openReport = (r: Row) => reports.some((x) => x.photoId === r.id && x.open);

function sees(viewer: Viewer, r: Row): boolean {
  const me = viewer.member?.id;
  if (me === r.ownerId || isSuperAdmin(viewer)) return true;
  const staff = canModerate(viewer);
  if (me && !staff && blockedBetween(me, r.ownerId)) return false;
  if (!me && !profileIsPublic(r.ownerId)) return false;
  if (staff && (r.hidden || openReport(r))) return true;
  if (r.hidden || r.visibleTo === 'me') return false;
  if (!me) return r.visibleTo === 'everyone';
  return !reports.some((x) => x.photoId === r.id && x.reporterId === me);
}
const out = (r: Row, inside: boolean): ProfilePhoto => ({
  id: r.id, path: r.path, src: r.src, collection: r.collection, description: r.description, createdAt: r.createdAt,
  ...(inside ? { visibleTo: r.visibleTo, hidden: r.hidden } : {}),
});

export async function getProfilePhotos(claimed: Viewer, memberId: string): Promise<ProfilePhotos> {
  if (!adminStore.isModuleOn('profile_photos')) return NO_PHOTOS;
  const viewer = trusted(claimed);
  const mine = viewer.member?.id === memberId;
  return { mine, limit: MAX_PHOTOS, photos: rows.filter((r) => r.ownerId === memberId && sees(viewer, r)).map((r) => out(r, mine || canModerate(viewer))) };
}

function problemIn(d: PhotoDetails): string | null {
  if (!PHOTO_COLLECTIONS.includes(d.collection)) return say('collection');
  if (!PHOTO_VISIBLE_TO.includes(d.visibleTo)) return say('who');
  return [...tidy(d.description)].length > MAX_PHOTO_DESCRIPTION ? say('long', { max: MAX_PHOTO_DESCRIPTION }) : null;
}

export async function addPhoto(claimed: Viewer, photo: NewPhoto): Promise<WriteResult<ProfilePhoto>> {
  const me = trusted(claimed).member?.id;
  if (!me) return no(say('signIn'));
  const problem = problemIn(photo);
  if (problem) return no(problem);
  if (rows.filter((r) => r.ownerId === me).length >= MAX_PHOTOS) return no(say('full', { max: MAX_PHOTOS }));
  const row: Row = { ...photo, description: tidy(photo.description), id: `photo-new-${++seq}`, ownerId: me, hidden: false, createdAt: new Date().toISOString() };
  rows = [...rows, row];
  return { ok: true, value: out(row, true) };
}

export async function changePhoto(claimed: Viewer, id: string, details: PhotoDetails): Promise<WriteResult<ProfilePhoto>> {
  const me = trusted(claimed).member?.id;
  const row = rows.find((r) => r.id === id && r.ownerId === me);
  if (!row) return no(say('gone'));
  const problem = problemIn(details);
  if (problem) return no(problem);
  const next = { ...row, ...details, description: tidy(details.description) };
  rows = rows.map((r) => (r === row ? next : r));
  return { ok: true, value: out(next, true) };
}

export async function setPhotoOrder(claimed: Viewer, ids: string[]): Promise<WriteResult<true>> {
  const me = trusted(claimed).member?.id;
  const own = rows.filter((r) => r.ownerId === me);
  if (!me || ids.length !== own.length || !own.every((r) => ids.includes(r.id))) return no(say('changed'));
  rows = [...rows.filter((r) => r.ownerId !== me), ...own.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))];
  return { ok: true, value: true };
}

export async function removePhoto(claimed: Viewer, id: string): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const row = rows.find((r) => r.id === id);
  if (!row || !viewer.member || !(row.ownerId === viewer.member.id || isSuperAdmin(viewer))) return no(say('gone'));
  rows = rows.filter((r) => r !== row);
  reports = reports.filter((r) => r.photoId !== id);
  if (row.ownerId !== viewer.member.id) adminStore.log({ actorId: viewer.member.id, area: 'content', summary: `Removed a photo from ${store.byId(row.ownerId)?.displayName ?? 'a member'}'s profile`, detail: '' });
  return { ok: true, value: true };
}

export async function reportPhoto(claimed: Viewer, id: string, reason: ReportReason, note: string): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const row = rows.find((r) => r.id === id);
  if (!viewer.member || !row || !sees(viewer, row)) return no(say('gone'));
  if (row.ownerId === viewer.member.id) return no(say('own'));
  const problems = reportProblems(reason, note);
  if (problems.length) return no(...problems);
  if (reports.some((r) => r.photoId === id && r.reporterId === viewer.member!.id)) return no(say('reported'));
  reports = [...reports, { photoId: id, reporterId: viewer.member.id, reason, note: note.trim(), at: new Date().toISOString(), open: true }];
  return { ok: true, value: true };
}

export async function getPhotoReports(claimed: Viewer): Promise<PhotoReportItem[] | null> {
  if (!canModerate(trusted(claimed))) return null;
  return rows.filter(openReport).flatMap((r) => {
    const owner = store.byId(r.ownerId);
    const mine = reports.filter((x) => x.photoId === r.id && x.open);
    return owner && mine[0] ? [{
      id: r.id, path: r.path, src: r.src, description: r.description, collection: r.collection, hidden: r.hidden, firstReportedAt: mine[0].at,
      owner: { id: owner.id, handle: owner.handle, displayName: owner.displayName, avatar: owner.avatar }, reports: mine.map(({ reason, note }) => ({ reason, note })),
    }] : [];
  });
}

export async function reviewPhoto(claimed: Viewer, id: string, action: 'hide' | 'keep'): Promise<WriteResult<true>> {
  const viewer = trusted(claimed);
  const row = rows.find((r) => r.id === id);
  if (!canModerate(viewer) || !row || !(row.hidden || reports.some((r) => r.photoId === id))) return no(say('gone'));
  if (row.ownerId === viewer.member!.id && !isSuperAdmin(viewer)) return no(say('ownReview'));
  rows = rows.map((r) => (r === row ? { ...r, hidden: action === 'hide' } : r));
  reports = reports.map((r) => (r.photoId === id ? { ...r, open: false } : r));
  adminStore.log({ actorId: viewer.member!.id, area: 'content', summary: `${action === 'hide' ? 'Hid a photo' : 'Left a photo up'} on ${store.byId(row.ownerId)?.displayName ?? 'a member'}'s profile`, detail: '' });
  return { ok: true, value: true };
}

/** Tests: the sample photos again, with no reports. */
export function resetDemoPhotos(): void { rows = sample(); reports = []; }
