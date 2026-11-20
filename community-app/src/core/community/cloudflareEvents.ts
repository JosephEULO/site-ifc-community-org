/**
 * RSVPs, the waitlist and sign-ups on the Cloudflare data service (piece 6 of App-Switch-Map.md). The data service follows the
 * rules of 20261113120000_community_features.sql (check_rsvp, promote_waitlist and the event_rsvps row rules); these only
 * shape its answers, as the event functions in ./supabaseCommunity.ts shape the Supabase rows.
 */
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import type { Member } from '../types';
import type * as Mock from './mockCommunity';
import type { Attendance, EventRegistration, RsvpStatus } from './types';

const fail = <T,>(e: DataError | string): WriteResult<T> => ({ ok: false, errors: typeof e === 'string' ? [e] : e.errors });
const at = (eventId: string, rest: string) => `/events/${encodeURIComponent(eventId)}${rest}`;

type Card = Pick<Member, 'id' | 'handle' | 'displayName' | 'avatar'>;
interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null }
/** The same card as supabaseCommunity.ts makes. */
const toCard = (r: CardRow): Card => {
  const name = r.display_name ?? r.displayName ?? '';
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) } };
};

export const getAttendance: typeof Mock.getAttendance = async (_claimed, eventId) => {
  const r = await call<(Omit<Attendance, 'goingPeople'> & { goingPeople?: CardRow[] }) | null>(at(eventId, '/attendance'));
  if (!r.ok || !r.value) return null;
  const a = r.value;
  return { ...a, going: Number(a.going), interested: Number(a.interested), waitlist: Number(a.waitlist), goingPeople: (a.goingPeople ?? []).map(toCard) };
};

export const setRsvp: typeof Mock.setRsvp = async (claimed, eventId, wanted) => {
  if (!claimed.member) return fail('Sign in to RSVP.');
  const r = await call<RsvpStatus | null>(at(eventId, '/rsvp'), { body: { status: wanted } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

const NONE: EventRegistration = { capacity: null, registrationRequired: false, registrationClosesAt: null };

export const getRegistration: typeof Mock.getRegistration = async (eventId) => {
  const r = await call<EventRegistration>(at(eventId, '/registration'));
  return r.ok && r.value ? { capacity: r.value.capacity ?? null, registrationRequired: Boolean(r.value.registrationRequired), registrationClosesAt: r.value.registrationClosesAt ?? null } : NONE;
};

export const setEventRegistration: typeof Mock.setEventRegistration = async (_claimed, eventId, reg) => {
  const r = await call<EventRegistration>(at(eventId, '/registration'), { body: reg });
  return r.ok ? { ok: true, value: reg } : fail(r.error);
};
