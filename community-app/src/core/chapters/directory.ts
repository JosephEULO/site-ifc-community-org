/**
 * The chapter directory by place (owner, Dec 13, 2026: "automatic directory by place"). Nothing is linked by hand: every
 * chapter is placed from its own areas (Admin > Chapters), country → region (state, province) → city.
 *
 *   an area with no region and no city   the chapter is that country's countrywide chapter
 *   an area with a region and no city     the chapter is that region's statewide or regional chapter
 *   an area with a city                   the chapter is a local chapter in that city's region
 *
 * A chapter with areas in several places is listed under each, once per place. Only the chapters the reader may see are
 * given here, so a closed chapter never shows to members through the directory. Pure: no translations, no requests.
 */
import { foldText } from '../location/places';
import type { Chapter, ChapterArea } from './types';

type Place = Omit<ChapterArea, 'id'>;
const fold = (s: string) => foldText(s.trim());

export interface DirectoryRegion {
  /** The region as first written in an area ("New Jersey"); grouped without minding accents and case. */
  name: string;
  /** Chapters covering the whole region. */
  regional: Chapter[];
  /** City chapters in the region, each once, with the cities it covers there. */
  local: { chapter: Chapter; cities: string[] }[];
}
export interface DirectoryCountry {
  code: string;
  /** Chapters covering the whole country. */
  countrywide: Chapter[];
  regions: DirectoryRegion[];
}
export interface ChapterDirectory {
  countries: DirectoryCountry[];
  /** Chapters with no area yet: listed apart so none goes missing. */
  unplaced: Chapter[];
}

const kindOf = (a: Place) => (!a.region.trim() && !a.city.trim() ? 'country' : !a.city.trim() ? 'region' : 'city');

/**
 * The directory, countries ordered by `countryName` (the screen passes the localised name), regions by name, and chapters
 * in the list's own order (Admin's order).
 */
export function chapterDirectory(list: readonly Chapter[], countryName: (code: string) => string = (c) => c): ChapterDirectory {
  const countries = new Map<string, DirectoryCountry>();
  const country = (code: string) => {
    let c = countries.get(code);
    if (!c) { c = { code, countrywide: [], regions: [] }; countries.set(code, c); }
    return c;
  };
  const region = (c: DirectoryCountry, name: string) => {
    let r = c.regions.find((x) => fold(x.name) === fold(name));
    if (!r) { r = { name: name.trim(), regional: [], local: [] }; c.regions.push(r); }
    return r;
  };
  const unplaced: Chapter[] = [];
  for (const ch of list) {
    if (!ch.areas.length) { unplaced.push(ch); continue; }
    for (const a of ch.areas) {
      const c = country(a.countryCode);
      const kind = kindOf(a);
      if (kind === 'country') { if (!c.countrywide.includes(ch)) c.countrywide.push(ch); continue; }
      const r = region(c, a.region);
      if (kind === 'region') { if (!r.regional.includes(ch)) r.regional.push(ch); continue; }
      const entry = r.local.find((x) => x.chapter === ch);
      if (!entry) r.local.push({ chapter: ch, cities: [a.city.trim()] });
      else if (!entry.cities.some((x) => fold(x) === fold(a.city))) entry.cities.push(a.city.trim());
    }
  }
  const out = [...countries.values()].sort((a, b) => countryName(a.code).localeCompare(countryName(b.code)));
  for (const c of out) c.regions.sort((a, b) => a.name.localeCompare(b.name));
  return { countries: out, unplaced };
}

/** The anchor of a place on the directory page: #place-us, #place-us-new-jersey. */
export const placeAnchor = (countryCode: string, region = '') =>
  `place-${countryCode.toLowerCase()}${region.trim() ? '-' + fold(region).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : ''}`;

/** One step of a chapter's breadcrumb: the place, and the chapter covering it when the reader can see one. */
export interface TrailStep { countryCode: string; region: string; chapter: Chapter | null; anchor: string }

/**
 * Where a chapter sits, from its first (primary) area, widest first: a city chapter → [country, region]; a statewide
 * chapter → [country]; a countrywide chapter → []. Each step links to the chapter covering that place, if there is one.
 */
export function chapterTrail(list: readonly Chapter[], ch: Chapter): TrailStep[] {
  const a = ch.areas[0];
  if (!a) return [];
  const kind = kindOf(a);
  if (kind === 'country') return [];
  const covering = (match: (x: Place) => boolean) => list.find((x) => x.id !== ch.id && x.areas.some(match)) ?? null;
  const steps: TrailStep[] = [{
    countryCode: a.countryCode, region: '', anchor: placeAnchor(a.countryCode),
    chapter: covering((x) => x.countryCode === a.countryCode && kindOf(x) === 'country'),
  }];
  if (kind === 'city') {
    steps.push({
      countryCode: a.countryCode, region: a.region.trim(), anchor: placeAnchor(a.countryCode, a.region),
      chapter: covering((x) => x.countryCode === a.countryCode && kindOf(x) === 'region' && fold(x.region) === fold(a.region)),
    });
  }
  return steps;
}

/**
 * For a countrywide or statewide chapter, the other chapters whose areas fall inside one of its whole-country or
 * whole-region areas, in the list's order. Empty for a chapter that only covers cities.
 */
export function localChaptersIn(list: readonly Chapter[], ch: Chapter): Chapter[] {
  const wide = ch.areas.filter((a) => kindOf(a) !== 'city');
  if (!wide.length) return [];
  // Narrower places only: inside a country, its regions and cities; inside a region, its cities.
  const inside = (x: Place) => wide.some((w) => w.countryCode === x.countryCode
    && (kindOf(w) === 'country' ? kindOf(x) !== 'country' : kindOf(x) === 'city' && fold(w.region) === fold(x.region)));
  return list.filter((x) => x.id !== ch.id && x.areas.some(inside));
}

/** A place with members and no chapter (the "No chapter yet" hints): counts only. */
export interface ChapterGap { countryCode: string; region: string; city: string; members: number }
