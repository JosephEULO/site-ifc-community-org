/**
 * The Spaces page's demo data (Joey's mockup 07, 2026-11-16): topics, featured Spaces, read marks, Space requests and
 * personal invites, kept in this browser. The live site keeps them in Supabase (20261116170000_spaces_directory.sql).
 */
import type { OpenVisibility } from './types';

const KEY = 'ifc-demo-spaces-dir-v1';

export interface StoredRequest {
  id: string; requestedBy: string; name: string; tagline: string; description: string; visibility: OpenVisibility;
  topics: string[]; reason: string; status: 'pending' | 'approved' | 'declined'; note: string; createdAt: string; spaceId: string | null;
}
export interface StoredInvite {
  id: string; spaceId: string; inviteeId: string; invitedBy: string; note: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: string;
}
export interface SpacesDirState {
  topics: Record<string, string[]>;
  /** Staff picks in order; null until someone picks (the demo's own picks show meanwhile). */
  featured: string[] | null;
  reads: Record<string, string>;
  requests: StoredRequest[];
  invites: StoredInvite[];
}

const sample = (): SpacesDirState => ({
  topics: { 'space-actors': ['Acting', 'Casting'], 'space-writers': ['Screenwriting', 'Feedback'], 'space-crew': ['Crew', 'Gear'], 'space-ocean-city': ['Local', 'New Jersey'] },
  featured: null, reads: {}, requests: [], invites: [],
});

let state: SpacesDirState | null = null;

export function spacesDirState(): SpacesDirState {
  if (state) return state;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    state = raw ? { ...sample(), ...(JSON.parse(raw) as Partial<SpacesDirState>) } : sample();
  } catch {
    state = sample();
  }
  return state;
}

export function saveSpacesDirState(next: Partial<SpacesDirState>) {
  state = { ...spacesDirState(), ...next };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
}

export function resetDemoSpacesDir() {
  state = sample();
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export const readKey = (memberId: string, spaceId: string) => `${memberId}:${spaceId}`;
