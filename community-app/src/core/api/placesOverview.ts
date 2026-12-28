/**
 * Admin Overview's "Where members are" (Joey, Dec 3: "include all demo members and events, rooms, projects, etc"): every
 * member, demo people included, by the place on their profile, and events, projects, jobs, casting calls and Rough Cuts
 * screenings by their own place field. Only places people typed or picked, never a device's (Joey, Dec 2: "Remove location
 * tracking All together"). Rooms have no place of their own, so they aren't counted. On Cloudflare the data service's
 * GET /admin/overview/places answers (Super Admin only); the mock counts its own members and events.
 */
export const PLACE_KINDS = ['members', 'demoMembers', 'events', 'projects', 'jobs', 'castingCalls', 'screenings'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export type PlaceKindCounts = Record<PlaceKind, number>;
/** One country and state; the screen draws no cities, so none are kept. */
export interface PlaceRow extends PlaceKindCounts { countryCode: string; region: string }
export interface PlacesOverview { places: PlaceRow[]; online: PlaceKindCounts; noPlace: PlaceKindCounts }

const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
const text = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const counts = (v: unknown): PlaceKindCounts => {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return Object.fromEntries(PLACE_KINDS.map((k) => [k, num(o[k])])) as PlaceKindCounts;
};
export const noCounts = (): PlaceKindCounts => counts({});
export const totalOf = (c: PlaceKindCounts) => PLACE_KINDS.reduce((n, k) => n + c[k], 0);

/** The data service's answer, made safe to draw: whole counts of at least 0, short texts, at most 2,000 places. */
export function toPlacesOverview(raw: unknown): PlacesOverview | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const places = (Array.isArray(r.places) ? r.places : []).slice(0, 2000).map((p) => {
    const o = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
    const code = text(o.countryCode, 3).toUpperCase();
    return { countryCode: /^[A-Z]{2}$/.test(code) ? code : '', region: text(o.region), ...counts(o) };
  }).filter((p) => totalOf(p) > 0);
  return { places, online: counts(r.online), noPlace: counts(r.noPlace) };
}

const US_STATES: Record<string, string> = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
const STATE_BY_NAME = new Map(Object.values(US_STATES).map((n) => [n.toLowerCase(), n]));
/** "LA" after one of these is Louisiana; after anything else it is Los Angeles. */
const LOUISIANA_CITY = /\b(new orleans|nola|baton rouge|shreveport|lafayette|lake charles|metairie|kenner|bossier city|monroe|alexandria|houma|slidell)\b/i;
const ONLINE = /\b(online|zoom|virtual|remote|livestream|live stream)\b/i;

/**
 * The data service's placeText, for the preview: "Bergenfield, NJ" and "Brooklyn, NY 11201" are US states, "Online (Zoom)" is
 * online. A US state wins over an online word, and "LA" is Los Angeles, as film people write it, unless it follows a Louisiana city.
 */
export function placeText(value: string | undefined): { online: true } | { countryCode: string; region: string; city: string } | null {
  const t = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const parts = t.split(',').map((x) => x.trim()).filter(Boolean);
  const zipless = (x: string) => x.replace(/\s+\d{5}(-\d{4})?$/, '').replace(/^\d{5}(-\d{4})?$/, '');
  let last = zipless(parts[parts.length - 1] ?? '');
  if (parts.length > 1 && /^(usa?|united states( of america)?)$/i.test(last.replace(/\./g, ''))) { parts.pop(); last = zipless(parts[parts.length - 1] ?? ''); }
  const code = last.replace(/\./g, '').toUpperCase();
  const state = /^los angeles$/i.test(last) || (code === 'LA' && !LOUISIANA_CITY.test(parts.slice(0, -1).join(' '))) ? 'California' : US_STATES[code] ?? STATE_BY_NAME.get(last.toLowerCase());
  if (state) return { countryCode: 'US', region: state, city: parts.slice(0, -1).join(', ').slice(0, 80) };
  if (ONLINE.test(t)) return { online: true };
  return { countryCode: '', region: '', city: t.slice(0, 80) };
}
