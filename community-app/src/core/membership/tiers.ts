/**
 * Membership tiers (Joey, 2026-11-11). Each tier includes everything in the tiers below it.
 * Indie Film Lab is separate from every tier: Lab access always needs Joseph's approval.
 * Prototype only: tiers are shown, not charged. Stripe and hand-assigned tiers arrive in Phase 2.
 * Names, prices and what each tier opens are worded in the member's language when read (core.json, Tiers).
 */
import { fmtMoney, t } from '@/core/i18n';
import { viewAsTierFor } from '../viewAs';

export interface Tier {
  id: 'community' | 'storyteller' | 'talent' | 'filmmaker' | 'studio';
  name: string;
  price: string;
  unlocks: string[];
}

/** Monthly price in dollars (null: free), and the keys of what each tier opens (core.json, Tiers.<id>.unlocks). */
const TIER_DATA: { id: Tier['id']; dollars: number | null; unlocks: string[] }[] = [
  { id: 'community', dollars: null, unlocks: ['profile', 'lounge', 'openGroups', 'events', 'directory'] },
  { id: 'storyteller', dollars: 9.99, unlocks: ['resources', 'workshopDiscounts', 'challenges'] },
  { id: 'talent', dollars: 19.99, unlocks: ['listing', 'castingApply'] },
  { id: 'filmmaker', dollars: 29.99, unlocks: ['castingPost', 'search', 'roughCuts'] },
  { id: 'studio', dollars: 49.99, unlocks: ['teamSeats', 'featured'] },
];

/**
 * Level names (owner, Dec 18, 2026; PLUS-001): Community (free), Collective+ Emerging, Collective+ Talent, Collective+
 * Creator, Collective+ Talent & Creator and Studio, whatever the collective_plus switch says (it only decides whether
 * Talent and Creator are separate options). The stored ids never change: Emerging is `storyteller`, Creator is
 * `filmmaker`. Names come from core.json Tiers.<id>.name, in the member's language.
 */
export function tierName(id: Tier['id']): string {
  return t(`core:Tiers.${id}.name`);
}
/** Collective+ Talent & Creator: a member's level with the other of Talent and Creator as an extra (not a stored level). */
export function talentCreatorName(): string {
  return t('core:Tiers.talentCreatorName');
}

/**
 * Collective+ Talent & Creator's list price (owner, Dec 19, 2026: $39.99 a month, a saving on Talent plus Creator,
 * $49.98). Shown only: it is not a stored level, so there is no plan row and nothing is charged until checkout
 * (plus_dual_checkout) exists. The other list prices are TIER_DATA above (the owner kept them).
 */
export const TALENT_CREATOR_DOLLARS = 39.99;
export function talentCreatorPrice(): string {
  return t('core:Tiers.perMonth', { amount: fmtMoney(TALENT_CREATOR_DOLLARS) });
}

export const TIERS: Tier[] = TIER_DATA.map(({ id, dollars, unlocks }) => ({
  id,
  get name() { return tierName(id); },
  get price() { return dollars === null ? t('core:Tiers.free') : t('core:Tiers.perMonth', { amount: fmtMoney(dollars) }); },
  get unlocks() { return unlocks.map((k) => t(`core:Tiers.${id}.unlocks.${k}`)); },
}));

/** Demo tiers for the test accounts; everyone else is on the free Community level. */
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

/** The member's own tier, ignoring View as (for keeping the demo's stored tiers in step). */
export function baseTierFor(memberId: string): Tier {
  const id = overrides[memberId] ?? DEMO_TIERS[memberId] ?? 'community';
  return TIERS.find((t) => t.id === id)!;
}

/** The tier the site treats this member as: the level a Super Admin is viewing as (core/viewAs), else their own. */
export function tierFor(memberId: string): Tier {
  const viewing = viewAsTierFor(memberId);
  return viewing ? TIERS.find((t) => t.id === viewing)! : baseTierFor(memberId);
}

/** Where a tier sits in the ladder (0 = free). Each tier includes everything below it. */
export function tierRank(id: Tier['id']): number {
  return TIERS.findIndex((t) => t.id === id);
}
