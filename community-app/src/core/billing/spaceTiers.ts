/**
 * DEMO STORE: the tier a Space needs to join (plan 2a), set by the Super Admin. On Supabase this is
 * spaces.min_tier. Kept on its own so the mock Spaces and the mock billing can both read it.
 */
import { isTierId, tierRank, type Tier } from '../membership/tiers';

const KEY = 'ifc-demo-space-tiers-v1';

function load(): Record<string, Tier['id']> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Record<string, Tier['id']>;
  } catch { /* ignore */ }
  return {};
}

let map = load();

export const spaceTierStore = {
  get(spaceId: string): Tier['id'] | null {
    const t = map[spaceId];
    return t && isTierId(t) ? t : null;
  },
  set(spaceId: string, tier: Tier['id'] | null) {
    const next = { ...map };
    if (tier && tier !== 'community') next[spaceId] = tier;
    else delete next[spaceId];
    map = next;
    try { window.localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* ignore */ }
  },
  reset() {
    map = {};
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};

/** Whether someone of this tier may join a Space themselves. */
export function meetsSpaceTier(spaceId: string, tier: Tier['id'], isSuperAdmin = false): boolean {
  const needed = spaceTierStore.get(spaceId);
  return isSuperAdmin || !needed || tierRank(tier) >= tierRank(needed);
}
