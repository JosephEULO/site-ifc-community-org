/**
 * Member location on the Cloudflare data service (VITE_BACKEND=cloudflare). The data service ports
 * 20261117710000_member_places.sql one for one (data-worker/src/modules/people.js) and answers in the shapes the
 * Supabase functions did; these shape them exactly as ./supabaseLocation.ts.
 */
import { call, read, type DataError } from '../api/cloudflareClient';
import type { WriteResult } from '../profile/schema';
import { cleanPlace, placeProblems } from './places';
import type * as Mock from './mockLocation';
import type { PlaceCount, SavedPlace } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors.length ? e.errors : ['That didn’t work. Try again.'] });

export const getMemberPlace: typeof Mock.getMemberPlace = async (claimed, memberId) => {
  if (!claimed.member) return null;
  const r = await call<SavedPlace | null>(`/places/${encodeURIComponent(memberId)}`);
  return !r.ok || !r.value ? null : r.value;
};

export const saveMemberPlace: typeof Mock.saveMemberPlace = async (_claimed, memberId, place, fromList = true) => {
  const p = cleanPlace(place);
  const problems = placeProblems(p);
  if (problems.length) return { ok: false, errors: problems };
  const r = await call<string>(`/places/${encodeURIComponent(memberId)}`, { body: { country: p.countryCode, region: p.region, city: p.city, from_list: fromList } });
  return r.ok ? { ok: true, value: r.value } : fail(r.error);
};

export const isPlaceNeeded: typeof Mock.isPlaceNeeded = async (claimed) => {
  if (!claimed.member) return false;
  const r = await call<boolean>('/places/needed');
  return r.ok && r.value === true;
};

/** Throws on a refusal, like the Supabase twin. */
export const getLocationStats: typeof Mock.getLocationStats = async () => (await read<PlaceCount[] | null>('/places/stats')) ?? null;
