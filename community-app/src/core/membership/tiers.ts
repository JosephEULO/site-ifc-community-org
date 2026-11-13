/**
 * Membership tiers (Joey, 2026-11-11). Each tier includes everything in the tiers below it.
 * Indie Film Lab is separate from every tier: Lab access always needs Joseph's approval.
 * Prototype only: tiers are shown, not charged. Stripe and hand-assigned tiers arrive in Phase 2.
 */
export interface Tier {
  id: 'community' | 'storyteller' | 'talent' | 'filmmaker' | 'studio';
  name: string;
  price: string;
  unlocks: string[];
}

export const TIERS: Tier[] = [
  { id: 'community', name: 'Community Member', price: 'Free forever', unlocks: ['Profile', 'Lounge', 'Open groups', 'Events', 'Member directory'] },
  { id: 'storyteller', name: 'Aspiring Storyteller', price: '$9.99/mo', unlocks: ['Member resources', 'Workshop discounts', 'Monthly challenges'] },
  { id: 'talent', name: 'Talent', price: '$19.99/mo', unlocks: ['An Actors & Crew listing', 'Applying to casting calls'] },
  { id: 'filmmaker', name: 'Filmmaker', price: '$29.99/mo', unlocks: ['Posting casting calls and projects', 'Searching Actors & Crew', 'Rough Cuts submissions'] },
  { id: 'studio', name: 'Studio', price: '$49.99/mo', unlocks: ['Team seats', 'Featured listings'] },
];

/** Demo tiers for the test accounts; everyone else is a free Community Member. */
const DEMO_TIERS: Record<string, Tier['id']> = {
  'm-joseph': 'studio',
  'm-rosa': 'filmmaker',
  'm-maya': 'talent',
  'm-sam': 'storyteller',
};

const OVERRIDES_KEY = 'ifc-demo-tiers-v1';

function loadOverrides(): Record<string, Tier['id']> {
  try {
    const raw = window.localStorage.getItem(OVERRIDES_KEY);
    if (raw) return JSON.parse(raw) as Record<string, Tier['id']>;
  } catch { /* ignore */ }
  return {};
}

/** Tiers the super-admin assigned by hand in this demo (Phase 2: stored with the member, alongside Stripe). */
let overrides = loadOverrides();

export function isTierId(id: string): id is Tier['id'] {
  return TIERS.some((t) => t.id === id);
}

/** Only the mock API's super-admin actions call this. */
export function assignTier(memberId: string, id: Tier['id']) {
  overrides = { ...overrides, [memberId]: id };
  try { window.localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides)); } catch { /* ignore */ }
}

export function resetTierOverrides() {
  overrides = {};
  try { window.localStorage.removeItem(OVERRIDES_KEY); } catch { /* ignore */ }
}

export function tierFor(memberId: string): Tier {
  const id = overrides[memberId] ?? DEMO_TIERS[memberId] ?? 'community';
  return TIERS.find((t) => t.id === id)!;
}

/** Where a tier sits in the ladder (0 = free). Each tier includes everything below it. */
export function tierRank(id: Tier['id']): number {
  return TIERS.findIndex((t) => t.id === id);
}
