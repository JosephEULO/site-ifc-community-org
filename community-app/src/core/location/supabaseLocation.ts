/** Member location on the live site (20261117610000_member_places.sql). The preview's twin is ./mockLocation.ts. */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { cleanPlace, placeProblems, type MemberPlace } from './places';
import type { PlaceCount, SavedPlace } from './types';

const fail = <T,>(e: { message: string }): WriteResult<T> => ({ ok: false, errors: [e.message.replace(/^.*?:\s*/, '')] });

export async function getMemberPlace(claimed: Viewer, memberId: string): Promise<SavedPlace | null> {
  if (!claimed.member) return null;
  const { data, error } = await supabase().rpc('member_place', { member: memberId });
  return error || !data ? null : (data as SavedPlace);
}

export async function saveMemberPlace(_claimed: Viewer, memberId: string, place: MemberPlace, fromList = true): Promise<WriteResult<string>> {
  const p = cleanPlace(place);
  const problems = placeProblems(p);
  if (problems.length) return { ok: false, errors: problems };
  const { data, error } = await supabase().rpc('save_member_place', { member: memberId, country: p.countryCode, region: p.region, city: p.city, from_list: fromList });
  return error ? fail(error) : { ok: true, value: data as string };
}

export async function isPlaceNeeded(claimed: Viewer): Promise<boolean> {
  if (!claimed.member) return false;
  const { data, error } = await supabase().rpc('my_place_needed');
  return !error && data === true;
}

export async function getLocationStats(_claimed: Viewer): Promise<PlaceCount[] | null> {
  const { data, error } = await supabase().rpc('location_stats');
  if (error) throw new Error(error.message);
  return (data as PlaceCount[] | null) ?? null;
}
