/**
 * The Members page's demo data (Joey's mockup, 2026-11-16): availability, verified checks, saved members, the Member
 * Spotlight and the stats threshold, kept in this browser. The live site keeps them in Supabase (20261116140000).
 * It imports nothing from the mock API, so the API can enrich member cards from it.
 */
import type { Member, MemberAvailability } from '../types';

const KEY = 'ifc-demo-directory-v1';

export interface DirectoryDemoState {
  availability: Record<string, MemberAvailability>;
  verified: string[];
  bookmarks: Record<string, string[]>;
  spotlight: { memberId: string; blurb: string }[];
  statsMin: number;
}

function sample(): DirectoryDemoState {
  return {
    availability: { 'm-sam': 'available', 'm-rosa': 'open', 'm-theo': 'available', 'm-amara': 'open', 'm-joseph': 'open' },
    verified: ['m-joseph', 'm-sam'],
    bookmarks: {},
    spotlight: [{ memberId: 'm-sam', blurb: '' }],
    statsMin: 50,
  };
}

let state: DirectoryDemoState | null = null;

export function directoryState(): DirectoryDemoState {
  if (state) return state;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    state = raw ? { ...sample(), ...(JSON.parse(raw) as Partial<DirectoryDemoState>) } : sample();
  } catch {
    state = sample();
  }
  return state;
}

export function saveDirectoryState(next: DirectoryDemoState): void {
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* the demo still works for this visit */ }
}

export function resetDemoDirectory(): void {
  state = null;
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}

export function directoryStatsMin(): number {
  return directoryState().statsMin;
}

/** A member card with the demo's verified check and availability. Availability shows only on full profiles. */
export function withDirectory(m: Member): Member {
  const s = directoryState();
  const availability = m.cardOnly ? undefined : s.availability[m.id];
  return {
    ...m,
    ...(s.verified.includes(m.id) ? { verified: true } : {}),
    ...(availability ? { availability } : {}),
  };
}

const STATES = new Set(['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR']);

/** Where a location points: a US state ("Elizabeth, NJ") or, after a comma, a country. Same rules as the database. */
export function locationPlace(location: string | undefined): { state?: string; country?: string } {
  const text = location ?? '';
  const part = (text.includes(',') ? text.slice(text.lastIndexOf(',') + 1) : text).trim().toUpperCase();
  if (STATES.has(part)) return { state: part, country: 'US' };
  if (['USA', 'US', 'UNITED STATES'].includes(part)) return { country: 'US' };
  return text.includes(',') && part ? { country: part } : {};
}
