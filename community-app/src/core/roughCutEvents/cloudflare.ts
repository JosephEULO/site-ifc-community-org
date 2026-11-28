/**
 * Rough Cuts Events on the Cloudflare data service (cloudflare/data/src/modules/roughCutEvents.js). The data service
 * decides who may read and change what; these only shape rows into the objects the screens use.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { call, type DataError } from '../api/cloudflareClient';
import { pictureSrc, toPictureJson, type PictureJson } from '../api/supabaseApi';
import { toCard, toFilm, type CardRow, type FilmRow } from '../collab/cloudflareFilms';
import type * as Mock from './mock';
import type { EligibleFilm, EventCover, EntryFeedback, EventEntry, EventInput, MyEntry, RoughCutEvent, RoughCutEventDetail } from './types';

const id = (s: string) => encodeURIComponent(s);
const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors?.length ? e.errors : [e.error] });
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));

interface MyEntryRow { id: string; film_id: string; film_title: string; status: MyEntry['status']; host_note: string }
interface EventRow {
  id: string; title: string; description: string; starts_at: string; place: string; submissions_close_at: string | null; slots: number; max_minutes: number | null;
  cover?: PictureJson | null; status: RoughCutEvent['status']; accepting: boolean; approved_count: number; lineup_people?: CardRow[]; my_entry: MyEntryRow | null; waiting_count?: number;
}
interface EntryRow {
  id: string; status: EventEntry['status']; position: number | null; host_note: string; created_at: string; member: CardRow | null;
  film: (FilmRow & { genre?: string; stage?: string; film_format?: string }) | null; feedback: EntryFeedback;
}

/** The picture as the data service keeps it (our path or an https link) becomes one the screens can show. */
const toCover = (p: PictureJson | null | undefined): EventCover | null => {
  const src = pictureSrc(p);
  return src ? { src, focusX: p?.focusX ?? 50, focusY: p?.focusY ?? 50, zoom: p?.zoom ?? 1 } : null;
};
const toMine = (r: MyEntryRow | null): MyEntry | null => (r ? { id: r.id, filmId: r.film_id, filmTitle: r.film_title, status: r.status, hostNote: r.host_note } : null);
const toEvent = (r: EventRow): RoughCutEvent => ({
  id: r.id, title: r.title, description: r.description, startsAt: r.starts_at, place: r.place, submissionsCloseAt: r.submissions_close_at, slots: r.slots,
  maxMinutes: r.max_minutes, cover: toCover(r.cover), status: r.status, accepting: Boolean(r.accepting), approvedCount: Number(r.approved_count ?? 0),
  lineupPeople: (r.lineup_people ?? []).map(toCard).filter((c): c is NonNullable<typeof c> => Boolean(c)), myEntry: toMine(r.my_entry),
  ...(r.waiting_count !== undefined ? { waitingCount: r.waiting_count } : {}),
});
const toEntry = (r: EntryRow): EventEntry => ({
  id: r.id, status: r.status, position: r.position, hostNote: r.host_note, createdAt: r.created_at, member: toCard(r.member),
  film: r.film ? { ...toFilm(r.film), genre: r.film.genre, stage: r.film.stage, filmFormat: r.film.film_format } : null,
  feedback: r.feedback ?? { categories: [], questions: [] },
});
const body = (x: EventInput) => ({
  title: x.title, description: x.description, startsAt: x.startsAt, place: x.place, submissionsCloseAt: x.submissionsCloseAt, slots: x.slots,
  maxMinutes: x.maxMinutes, status: x.status,
});

export const listEvents: typeof Mock.listEvents = async (_claimed: Viewer, archived = false) => {
  const r = await call<EventRow[]>(`/rough-cut-events${archived ? '?archived=1' : ''}`);
  return r.ok && r.value ? r.value.map(toEvent) : [];
};
export const getEvent: typeof Mock.getEvent = async (_claimed, eventId) => {
  const r = await call<(EventRow & { lineup: EntryRow[]; entries?: EntryRow[] }) | null>(`/rough-cut-events/${id(eventId)}`);
  if (!r.ok || !r.value) return null;
  const e = r.value;
  const out: RoughCutEventDetail = { ...toEvent(e), lineup: e.lineup.map(toEntry), ...(e.entries ? { entries: e.entries.map(toEntry) } : {}) };
  return out;
};
export const myEligibleFilms: typeof Mock.myEligibleFilms = async () => {
  const r = await call<{ id: string; title: string; runtime_minutes: number | null; created_at: string; feedback: EntryFeedback }[]>('/rough-cut-events/my-films');
  return r.ok && r.value ? r.value.map((f): EligibleFilm => ({ id: f.id, title: f.title, runtimeMinutes: f.runtime_minutes, createdAt: f.created_at, feedback: f.feedback })) : [];
};
export const createEvent: typeof Mock.createEvent = async (_claimed, input) => value(await call<string>('/rough-cut-events', { body: body(input) }));
export const editEvent: typeof Mock.editEvent = async (_claimed, eventId, input) => done(await call(`/rough-cut-events/${id(eventId)}/edit`, { body: body(input) }));
export const sendFilm: typeof Mock.sendFilm = async (_claimed, eventId, filmId) => value(await call<string>(`/rough-cut-events/${id(eventId)}/entries`, { body: { filmId } }));
export const withdrawEntry: typeof Mock.withdrawEntry = async (_claimed, entryId) => done(await call(`/rough-cut-event-entries/${id(entryId)}/withdraw`, { body: {} }));
export const decideEntry: typeof Mock.decideEntry = async (_claimed, entryId, decision, note) =>
  done(await call(`/rough-cut-event-entries/${id(entryId)}/decide`, { body: { decision, note } }));
export const orderLineup: typeof Mock.orderLineup = async (_claimed, eventId, order) => done(await call(`/rough-cut-events/${id(eventId)}/lineup`, { body: { order } }));
/** The Super Admin sets or removes the cover picture, after uploading it with the picture editor (kind rough_cut_event). */
export const setEventCover: typeof Mock.setEventCover = async (_claimed, eventId, cover) =>
  done(await call(`/rough-cut-events/${id(eventId)}/cover`, { body: { cover: cover ? toPictureJson(cover) : null } }));
