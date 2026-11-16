/**
 * Where a member is based (Joey, Nov 16: "Build it, required", worldwide, country / state or region / city). The city
 * list is GeoNames' cities over 1,000 people with their population and first-level divisions (CC BY 4.0, credited under the picker),
 * split into small files by the first two letters of a name under public/geo/, so nothing loads until someone types.
 */
import { t } from '@/core/i18n';
import { countryName, englishCountryName, isCountryCode } from './countries';

export interface MemberPlace {
  /** ISO 3166-1 alpha-2, like US or NG. */
  countryCode: string;
  /** State, province or region; may be empty where a country has none. */
  region: string;
  city: string;
}

export interface CityOption extends MemberPlace {
  /** "Newark, New Jersey, United States". */
  label: string;
}

export const PLACE_MAX = 80;

/** Lower case, accents off, so "sao" finds São Paulo and "zurich" finds Zürich. */
export function foldText(s: string): string {
  const special: Record<string, string> = { ß: 'ss', ł: 'l', Ł: 'l', ø: 'o', Ø: 'o', æ: 'ae', Æ: 'ae', œ: 'oe', Œ: 'oe', đ: 'd', Đ: 'd', ı: 'i', þ: 'th', ð: 'd' };
  return [...s].map((c) => special[c] ?? c).join('').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The file a name lives in: its first two letters or digits. */
export function cityFileKey(name: string): string {
  const f = [...foldText(name)].filter((c) => /[a-z0-9]/.test(c)).join('');
  return f.length >= 2 ? f.slice(0, 2) : f ? `${f}_` : '__';
}

/**
 * "City, Region" for the profile line; "City, Country" where there's no region or it repeats the city. It is saved as
 * the member's location text, so the country stays in English (never the viewer's language).
 */
export function displayLocation(p: MemberPlace): string {
  const region = p.region.trim();
  const city = p.city.trim();
  return region && foldText(region) !== foldText(city) ? `${city}, ${region}` : `${city}, ${englishCountryName(p.countryCode)}`;
}

/** "Newark, New Jersey, United States" for showing, with the country in the language on screen. City and region stay as written. */
export function placeLabel(p: MemberPlace): string {
  return [p.city, p.region, countryName(p.countryCode)].map((x) => x.trim()).filter(Boolean).join(', ');
}

export function placeProblems(p: MemberPlace | null | undefined): string[] {
  if (!p) return [t('location:Errors.pickPlace')];
  const e: string[] = [];
  if (!isCountryCode(p.countryCode)) e.push(t('location:Errors.country'));
  if (p.city.trim().length < 1) e.push(t('location:Errors.city'));
  if (p.city.trim().length > PLACE_MAX) e.push(t('location:Errors.cityTooLong', { max: PLACE_MAX }));
  if (p.region.trim().length > PLACE_MAX) e.push(t('location:Errors.regionTooLong', { max: PLACE_MAX }));
  return e;
}

export const cleanPlace = (p: MemberPlace): MemberPlace => ({ countryCode: p.countryCode.trim().toUpperCase(), region: p.region.trim(), city: p.city.trim() });

// The city list ---------------------------------------------------------------------------------------------------

/** A city: its name, country, first-level division code and population (0 where GeoNames has none). */
type Row = [name: string, country: string, admin1: string, population?: number];

/** A few well-known places, for the preview (which has no city files) and if the list can't be reached. */
const SAMPLE: Row[] = [
  ['New York City', 'US', 'NY', 8175133], ['Brooklyn', 'US', 'NY', 2300664], ['Los Angeles', 'US', 'CA', 3971883], ['Chicago', 'US', 'IL', 2720546], ['Atlanta', 'US', 'GA', 463878],
  ['Austin', 'US', 'TX', 931830], ['Newark', 'US', 'NJ', 281944], ['Jersey City', 'US', 'NJ', 264290], ['Philadelphia', 'US', 'PA', 1567442], ['Elizabeth', 'US', 'NJ', 129007],
  ['Union', 'US', 'NJ', 56771], ['Montclair', 'US', 'NJ', 39701], ['Asbury Park', 'US', 'NJ', 15818], ['Ocean City', 'US', 'NJ', 11355], ['San Francisco', 'US', 'CA', 864816],
  ['Seattle', 'US', 'WA', 684451], ['Miami', 'US', 'FL', 441003], ['New Orleans', 'US', 'LA', 389617], ['Paris', 'US', 'TX', 24782], ['Toronto', 'CA', '08', 2600000],
  ['Vancouver', 'CA', '02', 600000], ['Montréal', 'CA', '10', 1600000], ['Mexico City', 'MX', '09', 12294193], ['São Paulo', 'BR', '27', 10021295], ['Buenos Aires', 'AR', '07', 13076300],
  ['London', 'GB', 'ENG', 7556900], ['Manchester', 'GB', 'ENG', 395515], ['Dublin', 'IE', 'L', 1024027], ['Paris', 'FR', '11', 2138551], ['Lyon', 'FR', '84', 472317], ['Berlin', 'DE', '16', 3426354],
  ['Madrid', 'ES', '29', 3255944], ['Barcelona', 'ES', '56', 1621537], ['Lisbon', 'PT', '14', 517802], ['Rome', 'IT', '07', 2318895], ['Amsterdam', 'NL', '07', 741636], ['Stockholm', 'SE', '26', 1515017],
  ['Lagos', 'NG', '05', 9000000], ['Nairobi', 'KE', '05', 2750547], ['Cape Town', 'ZA', '11', 3433441], ['Cairo', 'EG', '11', 7734614], ['Mumbai', 'IN', '16', 12691836], ['Delhi', 'IN', '07', 10927986],
  ['Tokyo', 'JP', '40', 8336599], ['Seoul', 'KR', '11', 10349312], ['Manila', 'PH', 'NCR', 1600000], ['Bangkok', 'TH', '40', 5104476], ['Sydney', 'AU', '02', 4627345], ['Melbourne', 'AU', '07', 4246375],
  ['Auckland', 'NZ', 'E7', 417910],
];
const SAMPLE_REGIONS: Record<string, string> = {
  'US.NY': 'New York', 'US.CA': 'California', 'US.IL': 'Illinois', 'US.GA': 'Georgia', 'US.TX': 'Texas', 'US.NJ': 'New Jersey', 'US.PA': 'Pennsylvania',
  'US.WA': 'Washington', 'US.FL': 'Florida', 'US.LA': 'Louisiana', 'CA.08': 'Ontario', 'CA.02': 'British Columbia', 'CA.10': 'Quebec', 'MX.09': 'Mexico City',
  'BR.27': 'São Paulo', 'AR.07': 'Buenos Aires F.D.', 'GB.ENG': 'England', 'IE.L': 'Leinster', 'FR.11': 'Île-de-France', 'FR.84': 'Auvergne-Rhône-Alpes',
  'DE.16': 'State of Berlin', 'ES.29': 'Madrid', 'ES.56': 'Catalonia', 'PT.14': 'Lisbon', 'IT.07': 'Lazio', 'NL.07': 'North Holland', 'SE.26': 'Stockholm',
  'NG.05': 'Lagos', 'KE.05': 'Nairobi County', 'ZA.11': 'Western Cape', 'EG.11': 'Cairo', 'IN.16': 'Maharashtra', 'IN.07': 'Delhi', 'JP.40': 'Tokyo',
  'KR.11': 'Seoul', 'PH.NCR': 'National Capital Region', 'TH.40': 'Bangkok', 'AU.02': 'New South Wales', 'AU.07': 'Victoria', 'NZ.E7': 'Auckland',
};

const base = () => (import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/');
const files = new Map<string, Promise<Row[] | null>>();
let regions: Promise<Record<string, string> | null> | null = null;

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    if (typeof fetch !== 'function') return null;
    const res = await fetch(`${base()}geo/${path}`);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function loadFile(key: string): Promise<Row[] | null> {
  let p = files.get(key);
  if (!p) { p = fetchJson<Row[]>(`cities/${key}.json`); files.set(key, p); }
  return p;
}

/** First-level divisions by "CC.code" (and the sample's, if the file can't be reached). */
export async function loadRegions(): Promise<Record<string, string>> {
  regions ??= fetchJson<Record<string, string>>('admin1.json');
  return (await regions) ?? SAMPLE_REGIONS;
}

/** The regions of one country, by name, for "My town isn't listed". */
export async function regionsOf(countryCode: string): Promise<string[]> {
  const all = await loadRegions();
  return [...new Set(Object.entries(all).filter(([k]) => k.startsWith(`${countryCode}.`)).map(([, v]) => v))].sort((a, b) => a.localeCompare(b));
}

/** Whether the full list answered (false in the preview, which searches the sample). */
export let usingSample = false;

/**
 * Cities whose name starts with what was typed (two letters or more): exact names first, then the biggest places, so
 * "Newark" lists Newark, New Jersey first and "Paris" lists Paris, France before Paris, Texas. Among places of the same
 * size, the viewer's own country comes first. Words after a comma narrow it by state, region or country, by name or
 * code: "Newark, NJ", "Paris, France".
 */
export async function searchCities(query: string, opts: { preferCountry?: string; limit?: number } = {}): Promise<CityOption[]> {
  const [cityPart = '', ...rest] = query.split(',');
  const q = foldText(cityPart.trim()).replace(/\s+/g, ' ');
  const narrow = foldText(rest.join(',').trim()).replace(/\s+/g, ' ');
  if ([...q].filter((c) => /[a-z0-9]/.test(c)).length < 2) return [];
  const rows = await loadFile(cityFileKey(q));
  usingSample = rows === null;
  const pool = rows ?? SAMPLE;
  const names = await loadRegions();
  const regionOf = (r: Row) => names[`${r[1]}.${r[2]}`] ?? '';
  // The country by its English name or its name in the language on screen ("Paris, France", "Londres, Reino Unido").
  const fits = (r: Row) => !narrow || [regionOf(r), r[2], englishCountryName(r[1]), countryName(r[1]), r[1]].some((x) => foldText(x).startsWith(narrow));
  const matches = pool.filter((r) => foldText(r[0]).startsWith(q) && fits(r));
  const exact = (r: Row) => (foldText(r[0]) === q ? 0 : 1);
  const home = (r: Row) => (opts.preferCountry && r[1] === opts.preferCountry ? 0 : 1);
  matches.sort((a, b) => exact(a) - exact(b) || (b[3] ?? 0) - (a[3] ?? 0) || home(a) - home(b)
    || foldText(a[0]).localeCompare(foldText(b[0])) || englishCountryName(a[1]).localeCompare(englishCountryName(b[1])) || regionOf(a).localeCompare(regionOf(b)));
  return matches.slice(0, opts.limit ?? 15).map((r) => {
    const place = { countryCode: r[1], region: regionOf(r), city: r[0] };
    return { ...place, label: placeLabel(place) };
  });
}

/** The viewer's own country from their browser's language (en-US gives US), to list those cities first. */
export function browserCountry(): string | undefined {
  try {
    const lang = typeof navigator !== 'undefined' ? navigator.language : '';
    const region = new Intl.Locale(lang).maximize().region;
    return region && isCountryCode(region) ? region : undefined;
  } catch {
    return undefined;
  }
}

/** For tests: forget the loaded files. */
export function resetCityCache() {
  files.clear();
  regions = null;
}
