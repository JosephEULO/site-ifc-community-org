/**
 * Events on the live site (20261117110000_events_directory.sql). Until the Events redesign, events lived only in the
 * browser; now the list, creating, editing, approval and Featured picks all go through the database. The preview's twin
 * is ./mockEventsDir.ts (and the mock functions in ../api/mockApi.ts).
 */
import type * as Mock from '../api/mockApi';
import { pictureSrc, toPictureJson } from '../api/supabaseApi';
import { supabase } from '../api/supabaseClient';
import type { RsvpStatus } from '../community/types';
import type { WriteResult } from '../profile/schema';
import type { CommunityEvent, EventKind, EventStatus, MockStill, Viewer } from '../types';
import type { EventDirEntry, HostMode } from './types';

type PictureJson = Parameters<typeof pictureSrc>[0];
interface Row {
  id: string; title: string; kind: string; startsAt: string; endsAt: string | null; location: string; online: boolean;
  spaceId: string | null; lab: boolean; locked: boolean; summary: string; description: string; banner: PictureJson | null; image: PictureJson | null;
  status: EventStatus; createdBy: string | null; showAvatar: boolean; isDemo: boolean; approval: 'approved' | 'pending' | 'declined';
  approvalNote: string; featuredRank: number | null; going: number; interested: number; myRsvp: RsvpStatus | null;
}

const KINDS: Record<string, EventKind> = {
  workshop: 'Workshop', screening: 'Screening', meetup: 'Meetup', rough_cuts: 'Rough Cuts', panel: 'Panel', challenge: 'Challenge',
};
const TONES: Record<EventKind, [string, string]> = {
  Workshop: ['#6b4f1d', '#0b0b0d'], Screening: ['#3b2a4f', '#0b0b0d'], Meetup: ['#1f4a44', '#0b0b0d'], 'Rough Cuts': ['#5a2a1e', '#0b0b0d'],
  Panel: ['#5a3a1f', '#0b0b0d'], Challenge: ['#5a1f2a', '#0b0b0d'],
};
const fail = <T,>(e: { message: string } | string): WriteResult<T> => ({ ok: false, errors: [(typeof e === 'string' ? e : e.message).replace(/^.*?:\s*/, '')] });

function still(pic: PictureJson | null, alt: string, kind: EventKind): MockStill | undefined {
  if (!pic) return undefined;
  const [from, to] = TONES[kind];
  return { from, to, alt, src: pictureSrc(pic), focusX: pic?.focusX, focusY: pic?.focusY, zoom: pic?.zoom };
}

export function toEvent(r: Row): CommunityEvent {
  const kind = KINDS[r.kind] ?? 'Meetup';
  const banner = still(r.banner, r.title, kind);
  const image = still(r.image, r.title, kind);
  return {
    id: r.id, title: r.title, kind, startsAt: r.startsAt, location: r.location, summary: r.summary,
    ...(r.endsAt ? { endsAt: r.endsAt } : {}), ...(r.online ? { online: true } : {}), ...(r.spaceId ? { spaceId: r.spaceId } : {}),
    ...(r.description ? { description: r.description } : {}), ...(banner ? { banner } : {}), ...(image ? { image } : {}),
    ...(r.createdBy ? { createdBy: r.createdBy } : {}), ...(r.status !== 'scheduled' ? { status: r.status } : {}),
    ...(r.showAvatar === false ? { showAvatar: false } : {}), ...(r.isDemo ? { isDemo: true } : {}),
    ...(r.approval !== 'approved' ? { approval: r.approval } : {}), ...(r.approvalNote ? { approvalNote: r.approvalNote } : {}),
  };
}

async function rows(): Promise<Row[]> {
  const { data, error } = await supabase().rpc('event_directory');
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

export async function getEventDirectory(_claimed: Viewer): Promise<EventDirEntry[]> {
  return (await rows()).map((r) => ({
    event: toEvent(r), featuredRank: r.featuredRank, going: Number(r.going), interested: Number(r.interested), myRsvp: r.myRsvp,
    lab: r.lab, locked: r.locked,
  }));
}

/** Published events, for every page that lists events (Home, the Lounge, Discover, Spaces, search). */
export async function getEvents(): Promise<CommunityEvent[]> {
  try { return (await rows()).filter((r) => r.approval === 'approved').map(toEvent); } catch { return []; }
}

export async function getSpaceEvents(spaceId: string): Promise<CommunityEvent[]> {
  return (await getEvents()).filter((e) => e.spaceId === spaceId);
}

export async function myEventHostMode(claimed: Viewer): Promise<HostMode> {
  if (!claimed.member) return 'none';
  const { data, error } = await supabase().rpc('my_event_host_mode');
  return error ? 'none' : (data as HostMode);
}

const payload = (i: Mock.NewEventInput) => ({
  title: i.title.trim(), kind: i.kind, startsAt: i.startsAt, endsAt: i.endsAt || null, location: i.location.trim(), online: Boolean(i.online),
  spaceId: i.spaceId || null, summary: i.summary.trim(), description: i.description ?? '', status: i.status ?? 'scheduled',
});

async function byId(id: string): Promise<CommunityEvent | null> {
  const r = (await rows()).find((x) => x.id === id);
  return r ? toEvent(r) : null;
}

export const createEvent: typeof Mock.createEvent = async (_claimed, input) => {
  const { data, error } = await supabase().rpc('create_event', { d: payload(input) });
  if (error) return fail(error);
  const saved = await byId((data as { id: string }).id);
  return saved ? { ok: true, value: saved } : fail('The event was saved, but it can’t be shown yet.');
};

export const updateEvent: typeof Mock.updateEvent = async (_claimed, eventId, input) => {
  const { error } = await supabase().rpc('save_event', { event: eventId, d: payload(input) });
  if (error) return fail(error);
  const saved = await byId(eventId);
  return saved ? { ok: true, value: saved } : fail('That event isn’t here.');
};

/** The event's banner or picture, for whoever may manage it (the database decides). */
export const setEventPicture: typeof Mock.setEventPicture = async (_claimed, eventId, slot, picture) => {
  const column = slot === 'banner' ? 'banner' : 'image';
  const { data, error } = await supabase().from('events').update({ [column]: picture ? toPictureJson(picture) : null }).eq('id', eventId).select('id');
  if (error) return fail(error);
  if (!data?.length) return fail('Only the event’s host and the team can change its pictures.');
  const saved = await byId(eventId);
  return saved ? { ok: true, value: saved } : fail('That event isn’t here.');
};

export async function reviewEvent(_claimed: Viewer, eventId: string, approve: boolean, note = ''): Promise<WriteResult<CommunityEvent>> {
  const { error } = await supabase().rpc('review_event', { event: eventId, approve, note });
  if (error) return fail(error);
  const saved = await byId(eventId);
  return saved ? { ok: true, value: saved } : fail('That event isn’t here.');
}

export async function saveFeaturedEvents(_claimed: Viewer, ids: string[]): Promise<WriteResult<string[]>> {
  const { error } = await supabase().rpc('save_featured_events', { events: ids });
  return error ? fail(error) : { ok: true, value: ids };
}
