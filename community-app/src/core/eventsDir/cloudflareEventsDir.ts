/**
 * Events on the Cloudflare data service (piece 6 of App-Switch-Map.md): the directory, hosting, editing, approval, Featured
 * picks, pictures, and an event's About text and banner switch. The data service follows the same rules as
 * 20261117110000_events_directory.sql; these only shape rows, with the same toEvent as ./supabaseEventsDir.ts, so the
 * screens get the same objects.
 */
import type * as Mock from '../api/mockApi';
import { toPictureJson } from '../api/supabaseApi';
import { call, read, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type { CommunityEvent, Viewer } from '../types';
import type * as MockDir from './mockEventsDir';
import { toEvent } from './supabaseEventsDir';
import type { HostMode } from './types';

type Row = Parameters<typeof toEvent>[0];
type Answer<T> = { ok: true; value: T } | { ok: false; error: DataError };

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const at = (eventId: string, rest = '') => `/events/${encodeURIComponent(eventId)}${rest}`;

const rows = () => read<Row[]>('/events/directory');

export const getEventDirectory: typeof MockDir.getEventDirectory = async (_claimed) =>
  (await rows()).map((r) => ({
    event: toEvent(r), featuredRank: r.featuredRank, going: Number(r.going), interested: Number(r.interested), myRsvp: r.myRsvp,
    lab: r.lab, locked: r.locked,
  }));

/** Published events, for every page that lists events (Home, the Lounge, Discover, Spaces, search). */
export const getEvents: typeof Mock.getEvents = async () => {
  try { return (await rows()).filter((r) => r.approval === 'approved').map(toEvent); } catch { return []; }
};

export const getSpaceEvents: typeof Mock.getSpaceEvents = async (spaceId) => (await getEvents()).filter((e) => e.spaceId === spaceId);

export const myEventHostMode: typeof MockDir.myEventHostMode = async (claimed) => {
  if (!claimed.member) return 'none';
  const r = await call<HostMode>('/events/host-mode');
  return r.ok ? r.value : 'none';
};

const payload = (i: Mock.NewEventInput) => ({
  title: i.title.trim(), kind: i.kind, startsAt: i.startsAt, endsAt: i.endsAt || null, location: i.location.trim(), online: Boolean(i.online),
  spaceId: i.spaceId || null, summary: i.summary.trim(), description: i.description ?? '', status: i.status ?? 'scheduled',
});

async function byId(id: string): Promise<CommunityEvent | null> {
  const r = (await rows()).find((x) => x.id === id);
  return r ? toEvent(r) : null;
}

/** After a write, the event as the directory now shows it. */
async function shown(r: Answer<unknown>, id: string, missing: string): Promise<WriteResult<CommunityEvent>> {
  if (!r.ok) return fail(r.error);
  try {
    const saved = await byId(id);
    return saved ? { ok: true, value: saved } : fail(missing);
  } catch (e) { return fail(e instanceof Error ? e.message : missing); }
}

export const createEvent: typeof Mock.createEvent = async (_claimed, input) => {
  const r = await call<{ id: string; approval: string }>('/events', { body: payload(input) });
  return shown(r, r.ok ? r.value.id : '', 'The event was saved, but it can’t be shown yet.');
};

export const updateEvent: typeof Mock.updateEvent = async (_claimed, eventId, input) =>
  shown(await call(at(eventId, '/save'), { body: payload(input) }), eventId, 'That event isn’t here.');

/** The event's banner or picture, for whoever may manage it (the data service decides). */
export const setEventPicture: typeof Mock.setEventPicture = async (_claimed, eventId, slot, picture) => {
  const body = { slot: slot === 'banner' ? 'banner' : 'image', picture: picture ? toPictureJson(picture) : null };
  return shown(await call(at(eventId, '/picture'), { body }), eventId, 'That event isn’t here.');
};

export const reviewEvent: typeof MockDir.reviewEvent = async (_claimed: Viewer, eventId, approve, note = '') =>
  shown(await call(at(eventId, '/review'), { body: { approve, note } }), eventId, 'That event isn’t here.');

export const saveFeaturedEvents: typeof MockDir.saveFeaturedEvents = async (_claimed, ids) => {
  const r = await call<string[]>('/events/featured', { body: { events: ids } });
  return r.ok ? { ok: true, value: ids } : fail(r.error);
};

/** An event's About text, for setPageAbout (which checks it with checkAbout first). The cleaned text as saved. */
export async function setEventAbout(eventId: string, about: string): Promise<WriteResult<string>> {
  const r = await call<{ description: string }>(at(eventId, '/about'), { body: { text: about } });
  return r.ok ? { ok: true, value: r.value.description } : fail(r.error);
}

/** The event picture over its banner, on or off, for setPageShowAvatar. */
export async function setEventShowAvatar(eventId: string, on: boolean): Promise<WriteResult<boolean>> {
  const r = await call<{ show_avatar: boolean }>(at(eventId, '/show-avatar'), { body: { on } });
  return r.ok ? { ok: true, value: r.value.show_avatar } : fail(r.error);
}
