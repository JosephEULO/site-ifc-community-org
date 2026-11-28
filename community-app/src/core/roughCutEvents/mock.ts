/**
 * Rough Cuts Events in the preview: a sample event kept in this tab, following the data service's rules
 * (cloudflare/data/src/modules/roughCutEvents.js) so the screens behave the same. Films come from the Rough Cuts demo.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { adminStore } from '../api/adminStore';
import { isSuperAdmin } from '../permissions';
import * as films from '../collab/mockCollab';
import type { EligibleFilm, EventCover, EntryDecision, EntryFeedback, EntryStatus, EventEntry, EventInput, EventStatus, MyEntry, RoughCutEvent, RoughCutEventDetail } from './types';

interface StoredEvent extends EventInput { id: string; createdAt: string; cover: EventCover | null }
interface StoredEntry { id: string; eventId: string; filmId: string; memberId: string; status: EntryStatus; hostNote: string; position: number | null; createdAt: string }

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString();
const now = () => new Date().toISOString();
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `e-${Math.random().toString(36).slice(2)}`);
const ok = <T,>(value: T): WriteResult<T> => ({ ok: true, value });
const fail = <T,>(...errors: string[]): WriteResult<T> => ({ ok: false, errors });

const SAMPLE_ID = 'rce-sample-winter';
let state: { events: StoredEvent[]; entries: StoredEntry[] } = {
  events: [{
    id: SAMPLE_ID, title: 'Rough Cuts Night: Winter Shorts (sample)', createdAt: now(), status: 'open', slots: 6, maxMinutes: 15, cover: null,
    description: 'Bring a short that’s still in the edit. Each film screens, then gets honest, kind notes from the room.',
    startsAt: inDays(14), place: 'Online in the Screening Room', submissionsCloseAt: inDays(7),
  }],
  entries: [],
};
let seeded = false;
/** The sample event starts with the Rough Cuts demo's sample film (Tollbooth, mockCollab.ts sampleInsight) in its lineup. */
async function seed() {
  if (seeded) return;
  seeded = true;
  state.entries.push({ id: 'rce-entry-sample', eventId: SAMPLE_ID, filmId: 'film-tollbooth', memberId: 'm-joseph', status: 'approved', hostNote: '', position: 1, createdAt: now() });
}

/** Tests start from the sample again. */
export function resetRoughCutEvents() {
  state = { events: state.events.filter((e) => e.id === SAMPLE_ID).map((e) => ({ ...e, status: 'open' as EventStatus })), entries: [] };
  seeded = false;
}

const on = () => adminStore.isModuleOn('rough_cut_events');
const me = (v: Viewer) => v.member?.id ?? null;
const accepting = (e: StoredEvent) => e.status === 'open' && (!e.submissionsCloseAt || now() < e.submissionsCloseAt);
const mayRead = (v: Viewer, e: StoredEvent | undefined) => Boolean(e) && (isSuperAdmin(v) || (on() && (e!.status === 'open' || e!.status === 'closed')));
const approvedOf = (eventId: string) => state.entries.filter((n) => n.eventId === eventId && n.status === 'approved').sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
const renumber = (eventId: string) => approvedOf(eventId).forEach((n, i) => { n.position = i + 1; });

async function feedbackOf(v: Viewer, filmId: string): Promise<EntryFeedback> {
  const f = await films.getInsightFilm(v, filmId);
  return f ? { categories: f.config.categories, questions: f.config.questions } : { categories: [], questions: [] };
}
async function myEntry(v: Viewer, eventId: string): Promise<MyEntry | null> {
  const n = state.entries.find((x) => x.eventId === eventId && x.memberId === me(v) && x.status !== 'withdrawn');
  if (!n) return null;
  const f = await films.getFilm(v, n.filmId);
  return { id: n.id, filmId: n.filmId, filmTitle: f?.title ?? '', status: n.status, hostNote: n.hostNote };
}
async function summary(v: Viewer, e: StoredEvent): Promise<RoughCutEvent> {
  const line = approvedOf(e.id);
  const people = (await Promise.all(line.map((n) => films.getFilm(v, n.filmId)))).flatMap((f) => (f ? [f.owner] : [])).slice(0, 6);
  return {
    ...e, accepting: accepting(e), approvedCount: line.length, lineupPeople: people, myEntry: await myEntry(v, e.id),
    ...(isSuperAdmin(v) ? { waitingCount: state.entries.filter((n) => n.eventId === e.id && n.status === 'waiting').length } : {}),
  };
}

export async function listEvents(claimed: Viewer, archived = false): Promise<RoughCutEvent[]> {
  await seed();
  const admin = isSuperAdmin(claimed);
  if (!on() && !admin) return [];
  const want: EventStatus[] = admin ? (archived ? ['archived'] : ['draft', 'open', 'closed']) : ['open', 'closed'];
  const order = (s: EventStatus) => (s === 'open' ? 0 : s === 'draft' ? 1 : 2);
  const list = state.events.filter((e) => want.includes(e.status)).sort((a, b) => order(a.status) - order(b.status) || a.startsAt.localeCompare(b.startsAt));
  return Promise.all(list.map((e) => summary(claimed, e)));
}

export async function getEvent(claimed: Viewer, eventId: string): Promise<RoughCutEventDetail | null> {
  await seed();
  const e = state.events.find((x) => x.id === eventId);
  if (!mayRead(claimed, e)) return null;
  const admin = isSuperAdmin(claimed);
  const rank = (s: EntryStatus) => ['approved', 'waiting', 'declined', 'withdrawn'].indexOf(s);
  const list = state.entries.filter((n) => n.eventId === e!.id && (admin || n.status === 'approved'))
    .sort((a, b) => rank(a.status) - rank(b.status) || (a.position ?? 0) - (b.position ?? 0) || a.createdAt.localeCompare(b.createdAt));
  const out: EventEntry[] = await Promise.all(list.map(async (n) => {
    const f = await films.getFilm(claimed, n.filmId);
    return { id: n.id, status: n.status, position: n.position, hostNote: n.hostNote, createdAt: n.createdAt, member: f?.owner ?? null, film: f, feedback: await feedbackOf(claimed, n.filmId) };
  }));
  return { ...(await summary(claimed, e!)), lineup: out.filter((x) => x.status === 'approved' && x.film), ...(admin ? { entries: out } : {}) };
}

export async function myEligibleFilms(claimed: Viewer): Promise<EligibleFilm[]> {
  const mine = (await films.listFilms(claimed, 'rough_cut')).filter((f) => f.insight && f.status === 'listed' && f.owner.id === me(claimed));
  return Promise.all(mine.map(async (f) => ({ id: f.id, title: f.title, runtimeMinutes: f.runtimeMinutes, createdAt: f.createdAt, feedback: await feedbackOf(claimed, f.id) })));
}

function check(x: EventInput): string[] {
  const p: string[] = [];
  if (x.title.trim().length < 3 || x.title.trim().length > 120) p.push('Give the event a name (3 to 120 characters).');
  if (x.description.length > 2000) p.push('Keep the description under 2,000 characters.');
  if (!x.startsAt || Number.isNaN(Date.parse(x.startsAt))) p.push('Pick the date and time the event starts.');
  if (x.submissionsCloseAt && x.startsAt && x.submissionsCloseAt > x.startsAt) p.push('Submissions have to close before the event starts.');
  if (!Number.isInteger(x.slots) || x.slots < 1 || x.slots > 50) p.push('The lineup holds 1 to 50 films.');
  if (x.maxMinutes !== null && (!Number.isInteger(x.maxMinutes) || x.maxMinutes < 1 || x.maxMinutes > 300)) p.push('The longest film allowed is 1 to 300 minutes, or no limit.');
  return p;
}

export async function createEvent(claimed: Viewer, input: EventInput): Promise<WriteResult<string>> {
  if (!isSuperAdmin(claimed)) return fail('Only the Super Admin makes Rough Cuts events.');
  const p = check(input);
  if (p.length) return fail(...p);
  const id = newId();
  state.events.push({ ...input, title: input.title.trim(), cover: null, id, createdAt: now() });
  return ok(id);
}

export async function editEvent(claimed: Viewer, eventId: string, input: EventInput): Promise<WriteResult<true>> {
  if (!isSuperAdmin(claimed)) return fail('Only the Super Admin changes Rough Cuts events.');
  const e = state.events.find((x) => x.id === eventId);
  if (!e) return fail("That event isn't here.");
  const p = check(input);
  if (p.length) return fail(...p);
  const approved = approvedOf(eventId).length;
  if (input.slots < approved) return fail(`The lineup already has ${approved} films. Remove some before lowering the number.`);
  Object.assign(e, { ...input, title: input.title.trim() });
  return ok(true);
}

/** The Super Admin sets or removes an event's cover picture (uploaded first with the picture editor). */
export async function setEventCover(claimed: Viewer, eventId: string, cover: EventCover | null): Promise<WriteResult<true>> {
  if (!isSuperAdmin(claimed)) return fail('Only the Super Admin changes Rough Cuts events.');
  const e = state.events.find((x) => x.id === eventId);
  if (!e) return fail("That event isn't here.");
  if (cover && (!cover.src || (!/^https:\/\//.test(cover.src) && !cover.src.startsWith('blob:') && !cover.src.startsWith('data:image/')))) return fail('That picture can’t be used.');
  e.cover = cover ? { src: cover.src, focusX: Math.round(cover.focusX), focusY: Math.round(cover.focusY), zoom: Math.round(cover.zoom * 100) / 100 } : null;
  adminStore.log({ actorId: claimed.member!.id, area: 'content', summary: `${cover ? 'Changed' : 'Removed'} the cover picture of the Rough Cuts event "${e.title}"` });
  return ok(true);
}

export async function sendFilm(claimed: Viewer, eventId: string, filmId: string): Promise<WriteResult<string>> {
  await seed();
  if (!on() && !isSuperAdmin(claimed)) return fail('Rough Cuts events are switched off right now.');
  const e = state.events.find((x) => x.id === eventId);
  if (!e || (!isSuperAdmin(claimed) && !['open', 'closed'].includes(e.status))) return fail("That event isn't here.");
  if (!accepting(e)) return fail('Submissions for this event are closed.');
  const f = (await myEligibleFilms(claimed)).find((x) => x.id === filmId);
  if (!f) return fail('Send one of your own Rough Cuts shared with feedback.');
  if (e.maxMinutes && !f.runtimeMinutes) return fail(`Add your film's runtime first. This event takes films up to ${e.maxMinutes} minutes.`);
  if (e.maxMinutes && f.runtimeMinutes && f.runtimeMinutes > e.maxMinutes) return fail(`This event takes films up to ${e.maxMinutes} minutes.`);
  if (state.entries.some((n) => n.eventId === eventId && n.memberId === me(claimed) && (n.status === 'waiting' || n.status === 'approved'))) {
    return fail("You've already sent a film to this event. Withdraw it first to send a different one.");
  }
  const earlier = state.entries.find((n) => n.eventId === eventId && n.filmId === filmId);
  if (earlier) { Object.assign(earlier, { status: 'waiting', hostNote: '', position: null, createdAt: now() }); return ok(earlier.id); }
  const id = newId();
  state.entries.push({ id, eventId, filmId, memberId: me(claimed)!, status: 'waiting', hostNote: '', position: null, createdAt: now() });
  return ok(id);
}

export async function withdrawEntry(claimed: Viewer, entryId: string): Promise<WriteResult<true>> {
  const n = state.entries.find((x) => x.id === entryId && x.memberId === me(claimed));
  if (!n) return fail("That entry isn't here.");
  if (n.status !== 'waiting' && n.status !== 'approved') return fail('This film is no longer in this event.');
  Object.assign(n, { status: 'withdrawn', position: null });
  renumber(n.eventId);
  return ok(true);
}

export async function decideEntry(claimed: Viewer, entryId: string, decision: EntryDecision, note: string): Promise<WriteResult<true>> {
  if (!isSuperAdmin(claimed)) return fail('Only the Super Admin decides the lineup.');
  const n = state.entries.find((x) => x.id === entryId);
  if (!n) return fail("That entry isn't here.");
  if (n.status === 'withdrawn') return fail('The filmmaker withdrew this film.');
  if (note.trim().length > 500) return fail('Keep the note under 500 characters.');
  if (decision === n.status) return ok(true);
  const e = state.events.find((x) => x.id === n.eventId)!;
  if (decision === 'approved') {
    const line = approvedOf(e.id);
    if (line.length >= e.slots) return fail(`The lineup is full (${e.slots} films). Raise the number of films or take one out first.`);
    Object.assign(n, { status: 'approved', hostNote: note.trim(), position: line.length + 1 });
  } else {
    Object.assign(n, { status: decision, hostNote: decision === 'waiting' ? n.hostNote : note.trim(), position: null });
    renumber(e.id);
  }
  return ok(true);
}

export async function orderLineup(claimed: Viewer, eventId: string, order: string[]): Promise<WriteResult<true>> {
  if (!isSuperAdmin(claimed)) return fail('Only the Super Admin orders the lineup.');
  const line = approvedOf(eventId);
  const have = new Set(line.map((n) => n.id));
  if (order.length !== have.size || new Set(order).size !== order.length || order.some((id) => !have.has(id))) return fail('The lineup changed. Reload and try again.');
  order.forEach((id, i) => { line.find((n) => n.id === id)!.position = i + 1; });
  return ok(true);
}
