/**
 * Membership tiers (Joey, 2026-11-11). Each tier includes everything in the tiers below it.
 * The Lab is separate from every tier: Lab access always needs Joseph's approval.
 * Prototype only: tiers are shown, not charged. Stripe and hand-assigned tiers arrive in Phase 2.
 */
export interface Tier {
  id: 'community' | 'storyteller' | 'talent' | 'filmmaker' | 'studio';
  name: string;
  price: string;
  unlocks: string[];
}

export const TIERS: Tier[] = [
  { id: 'community', name: 'Community Member', price: 'Free forever', unlocks: ['Profile', 'The Lounge', 'Open groups', 'Events', 'Member directory'] },
  { id: 'storyteller', name: 'Aspiring Storyteller', price: '$9.99/mo', unlocks: ['Member resources', 'Workshop discounts', 'Monthly challenges'] },
  { id: 'talent', name: 'Talent', price: '$19.99/mo', unlocks: ['A Talent Pool listing', 'Applying to casting calls'] },
  { id: 'filmmaker', name: 'Filmmaker', price: '$29.99/mo', unlocks: ['Posting casting calls and projects', 'Searching the Talent Pool', 'Rough Cuts submissions'] },
  { id: 'studio', name: 'Studio', price: '$49.99/mo', unlocks: ['Team seats', 'Featured listings'] },
];

/** Demo tiers for the test accounts; everyone else is a free Community Member. */
const DEMO_TIERS: Record<string, Tier['id']> = {
  'm-joseph': 'studio',
  'm-rosa': 'filmmaker',
  'm-maya': 'talent',
  'm-sam': 'storyteller',
};

export function tierFor(memberId: string): Tier {
  const id = DEMO_TIERS[memberId] ?? 'community';
  return TIERS.find((t) => t.id === id)!;
}
