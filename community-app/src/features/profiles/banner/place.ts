/**
 * The city and state links on the profile banner v2 (owner-approved, Dec 13, 2026): each place opens its own chapter when
 * a live chapter covers it, otherwise the members from there. A member's location is saved as text, "City, Region" or
 * "City, Country" (location/places.ts displayLocation), so each part is matched to chapter areas without minding accents
 * or case, as the chapter directory does.
 *
 *   the city    a live chapter with an area for that city (and, when the area names one, that region)
 *   the region  a live chapter with an area for that whole region (no city)
 *
 * Live means open: an archived or closed chapter is never linked. Pure: no requests, no translations.
 */
import { foldText } from '@/core/location/places';
import type { Chapter } from '@/core/chapters/types';

export type PlaceChapter = Pick<Chapter, 'slug' | 'name' | 'isOpen' | 'areas'>;
export interface PlaceLink { text: string; to: string; chapter: string | null }

const fold = (s: string) => foldText(s.trim());

/** "Elizabeth, New Jersey" → city and region; a single part is a city with no region. */
export function splitLocation(location: string | null | undefined): { city: string; region: string } | null {
  const parts = (location ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  return { city: parts[0]!, region: parts.length > 1 ? parts[parts.length - 1]! : '' };
}

const membersFrom = (place: string) => `/members?location=${encodeURIComponent(place)}`;

/** The links for a member's location: city, then region, each to its chapter or to the members list. */
export function placeLinks(location: string | null | undefined, chapters: readonly PlaceChapter[]): PlaceLink[] {
  const p = splitLocation(location);
  if (!p) return [];
  const live = chapters.filter((c) => c.isOpen);
  const cityChapter = live.find((c) => c.areas.some((a) => a.city.trim() && fold(a.city) === fold(p.city)
    && (!a.region.trim() || !p.region || fold(a.region) === fold(p.region))));
  const regionChapter = p.region ? live.find((c) => c.areas.some((a) => !a.city.trim() && a.region.trim() && fold(a.region) === fold(p.region))) : undefined;
  const link = (text: string, c: PlaceChapter | undefined): PlaceLink => (c
    ? { text, to: `/chapters/${encodeURIComponent(c.slug)}`, chapter: c.name }
    : { text, to: membersFrom(text), chapter: null });
  return [link(p.city, cityChapter), ...(p.region ? [link(p.region, regionChapter)] : [])];
}
