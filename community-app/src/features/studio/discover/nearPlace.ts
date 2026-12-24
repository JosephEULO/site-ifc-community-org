import { placeText } from '@/core/api/placesOverview';

const cityOf = (text: string) => text.split(',')[0]?.trim().toLowerCase() ?? '';

/** How near a typed place is to the member's own: 2 the same city, 1 the same US state, 0 neither (or online). */
export function nearness(mine: string, place: string | undefined): 0 | 1 | 2 {
  const here = placeText(mine), there = placeText(place);
  if (!here || !there || 'online' in here || 'online' in there) return 0;
  const sameState = here.region === there.region;
  if (sameState && cityOf(mine).length > 1 && cityOf(mine) === cityOf(place ?? '')) return 2;
  // "Venue, City, ST": the city is the part before the state.
  if (sameState && here.region && there.city.split(',').pop()?.trim().toLowerCase() === cityOf(mine)) return 2;
  return sameState && here.region ? 1 : 0;
}

/** Held online, by the place typed on it ("Online (Zoom)"). */
export function isOnline(place: string | undefined): boolean {
  const p = placeText(place);
  return p !== null && 'online' in p;
}

/** What's near, the member's city before the rest of the state, otherwise in the order given. */
export const nearOnly = <T,>(mine: string, items: T[], place: (x: T) => string | undefined): T[] => items
  .map((x) => ({ x, n: nearness(mine, place(x)) })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n).map((r) => r.x);
