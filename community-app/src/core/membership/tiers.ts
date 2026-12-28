/**
 * Membership tiers (Joey, 2026-11-11). Each tier includes everything in the tiers below it.
 * Indie Film Lab is separate from every tier: Lab access always needs Joseph's approval.
 * Prototype only: tiers are shown, not charged. Stripe and hand-assigned tiers arrive in Phase 2.
 * Names, prices and what each tier opens are worded in the member's language when read (core.json, Tiers).
 */
import { fmtMoney, t } from '@/core/i18n';
import { viewAsTierFor } from '../viewAs';
import { editedLevelName, editedLevelPrice, editedLevelUnlocks, type LevelWordId } from './levelWords';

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
 * `filmmaker`. Names come from core.json Tiers.<id>.name, in the member's language, unless a Super Admin edited them
 * (levelWords.ts, MOD-001).
 */
export function tierName(id: Tier['id']): string {
  return editedLevelName(id) ?? builtInLevelName(id);
}
/** Collective+ Talent & Creator: a member's level with the other of Talent and Creator as an extra (not a stored level). */
export function talentCreatorName(): string {
  return editedLevelName('talent_creator') ?? builtInLevelName('talent_creator');
}
/** A level's built-in name and list in the member's language, whatever a Super Admin edited (the levels editor compares with them). */
export const builtInLevelName = (id: LevelWordId): string => (id === 'talent_creator' ? t('core:Tiers.talentCreatorName') : t(`core:Tiers.${id}.name`));
export const builtInUnlocks = (id: LevelWordId): string[] => (TIER_DATA.find((x) => x.id === id)?.unlocks ?? []).map((k) => t(`core:Tiers.${id}.unlocks.${k}`));
/** Talent & Creator's own Unlocks list: only one a Super Admin wrote; otherwise it is Talent's and Creator's. */
export const talentCreatorUnlocks = (): string[] => editedLevelUnlocks('talent_creator') ?? [];
/** "$9.99/mo", from cents. */
export const perMonth = (cents: number): string => t('core:Tiers.perMonth', { amount: fmtMoney(cents / 100) });

/**
 * Collective+ Talent & Creator's price (owner, Dec 19 and Dec 22, 2026: $39.99 a month, a saving on Talent plus Creator,
 * $49.98). Since PLUS-002 it is a path a member can pay for (plan talent_creator), while collective_plus is on. It is a
 * plan, not a stored level: the member's level is Creator, and Talent is added to it (levelOfPlan, extrasFor). The other
 * list prices are TIER_DATA above (the owner kept them).
 */
export const TALENT_CREATOR_DOLLARS = 39.99;
/** The plan id of Collective+ Talent & Creator (billing tier_plans and subscriptions.plan). */
export const TALENT_CREATOR_PLAN = 'talent_creator' as const;
/** The member level a plan gives: Creator for Talent & Creator, else the plan's own level. */
export function levelOfPlan<T extends string>(plan: T): Exclude<T, typeof TALENT_CREATOR_PLAN> | 'filmmaker' {
  return (plan === TALENT_CREATOR_PLAN ? 'filmmaker' : plan) as Exclude<T, typeof TALENT_CREATOR_PLAN> | 'filmmaker';
}
/**
 * Paths members can't choose or pay for yet (owner, Dec 22, 2026: "Studio is not available yet"). Members who already have
 * Studio keep it; the Super Admin can still set it by hand. The data Worker refuses the same (billing.js NOT_AVAILABLE_PLANS).
 */
export const NOT_AVAILABLE_PLANS: readonly string[] = ['studio'];
export function talentCreatorPrice(): string {
  return perMonth(editedLevelPrice(TALENT_CREATOR_PLAN) ?? Math.round(TALENT_CREATOR_DOLLARS * 100));
}

export const TIERS: Tier[] = TIER_DATA.map(({ id, dollars }) => ({
  id,
  get name() { return tierName(id); },
  get price() { return dollars === null ? t('core:Tiers.free') : perMonth(editedLevelPrice(id) ?? Math.round(dollars * 100)); },
  get unlocks() { return editedLevelUnlocks(id) ?? builtInUnlocks(id); },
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
  extras = {};
  try { window.localStorage.removeItem(OVERRIDES_KEY); window.localStorage.removeItem(EXTRAS_KEY); } catch { /* ignore */ }
}

/** The member's own tier, ignoring View as (for keeping the demo's stored tiers in step). */
export function baseTierFor(memberId: string): Tier {
  const id = overrides[memberId] ?? DEMO_TIERS[memberId] ?? 'community';
  return TIERS.find((t) => t.id === id)!;
}

const EXTRAS_KEY = 'ifc-demo-tier-extras-v1';
function loadExtras(): Record<string, Tier['id'][]> {
  try {
    const raw = window.localStorage.getItem(EXTRAS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, Tier['id'][]>;
  } catch { /* ignore */ }
  return {};
}
/** Levels a paid path adds to a member's level in this demo (Talent, for Collective+ Talent & Creator). */
let extras = loadExtras();

/** Only the mock billing calls this, when a member's paid path changes. */
export function assignPlanExtras(memberId: string, ids: Tier['id'][]) {
  const { [memberId]: _old, ...rest } = extras;
  extras = ids.length ? { ...rest, [memberId]: ids } : rest;
  try { window.localStorage.setItem(EXTRAS_KEY, JSON.stringify(extras)); } catch { /* ignore */ }
}

/** The levels a member's paid path adds to their own (none while a Super Admin is viewing the site as a level). */
export function extrasFor(memberId: string): Tier['id'][] {
  return viewAsTierFor(memberId) ? [] : extras[memberId] ?? [];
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
