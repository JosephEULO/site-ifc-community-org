/**
 * Which membership tiers can use each community module (Joey, 2026-11-11: "assign the community
 * modules to tiers"). The super-admin sets it in Admin, Modules. The defaults below are the
 * starting settings Joey approved on 2026-11-12 (Phase 2 plan, section 2i). Members below a module's tier see a locked page with an upgrade
 * prompt, or, if the super-admin allows it, can look around without taking part.
 * Indie Film Lab is never tier-controlled: Lab access always needs an approved application.
 */
import { TIERS, tierFor, tierRank, type Tier } from './tiers';
import { viewAsTierFor } from '../viewAs';
import { KIT_IN_BUILD, kitManifest, type KitModuleId } from '../modules/kit';

export type TierId = Tier['id'];

export type AccessRule =
  | { kind: 'min'; tier: TierId; below: 'locked' | 'view' }
  | { kind: 'pick'; tiers: TierId[]; below: 'locked' | 'view' };

export type ModuleAccess = 'full' | 'view' | 'locked';

/** Modules the tier setting applies to. (Lab applications are approval-only, so not listed.) */
export const TIERED_MODULES = ['members', 'events', 'projects', 'talent', 'messages', 'jobs', 'rough_cuts', 'screening', 'live'] as const;
export type TieredModuleId = (typeof TIERED_MODULES)[number];

export const DEFAULT_ACCESS: Record<TieredModuleId, AccessRule> = {
  members: { kind: 'min', tier: 'community', below: 'locked' },
  events: { kind: 'min', tier: 'community', below: 'locked' },
  projects: { kind: 'min', tier: 'storyteller', below: 'view' },
  talent: { kind: 'min', tier: 'talent', below: 'view' },
  messages: { kind: 'min', tier: 'community', below: 'locked' },
  jobs: { kind: 'min', tier: 'community', below: 'locked' },
  rough_cuts: { kind: 'min', tier: 'community', below: 'locked' },
  screening: { kind: 'min', tier: 'community', below: 'locked' },
  // Plan section 2i: Collective+ Emerging and up watch Live (milestone 9b).
  live: { kind: 'min', tier: 'storyteller', below: 'locked' },
};

/**
 * Second-level actions inside a module that need a higher tier than using it (approved 2026-11-12).
 * The module's own server rules check these; the prototype shows them in Admin, Modules.
 */
export const ACTION_TIERS: Partial<Record<TieredModuleId, { action: string; tier: TierId }[]>> = {
  projects: [{ action: 'Joining projects', tier: 'storyteller' }, { action: 'Applying to casting calls', tier: 'talent' }, { action: 'Posting projects and casting calls', tier: 'filmmaker' }],
  jobs: [{ action: 'Posting on the Job board', tier: 'filmmaker' }],
  rough_cuts: [{ action: 'Sharing a rough cut', tier: 'filmmaker' }],
  talent: [{ action: 'An Actors & Crew listing', tier: 'talent' }, { action: 'Searching Actors & Crew', tier: 'filmmaker' }],
};

/**
 * "Admins only" (Joey, 2026-11-14, for Live): no tier unlocks it, so only the Super Admin uses it. Stored as a pick of no
 * tiers, which the database already reads that way (private.module_access_for gives the Super Admin full use).
 */
export const isAdminsOnly = (rule: AccessRule): boolean => rule.kind === 'pick' && rule.tiers.length === 0;
export const adminsOnly = (below: AccessRule['below']): AccessRule => ({ kind: 'pick', tiers: [], below });
/** Modules that offer "Admins only". */
export const ADMINS_ONLY_MODULES: readonly TieredModuleId[] = ['live'];

export function isTieredModule(id: string): id is TieredModuleId {
  return (TIERED_MODULES as readonly string[]).includes(id);
}

/**
 * Kit modules (KIT-001, PLUS-001) take the same "who can use it" setting: their module.json level is the default, and the
 * owner's saved rule (module_access) wins. The older modules keep DEFAULT_ACCESS.
 */
export type AccessModuleId = TieredModuleId | KitModuleId;
export const isKitAccessModule = (id: string): id is KitModuleId => KIT_IN_BUILD.some((m) => m.id === id);
export const isAccessModule = (id: string): id is AccessModuleId => isTieredModule(id) || isKitAccessModule(id);
const EVERYONE: AccessRule = { kind: 'min', tier: 'community', below: 'locked' };
/** The rule a module starts with, before the owner changes it. */
export function defaultAccess(id: AccessModuleId): AccessRule {
  if (isTieredModule(id)) return DEFAULT_ACCESS[id];
  return (kitManifest(id)?.rule as AccessRule | undefined) ?? EVERYONE;
}

export function tierAllowed(rule: AccessRule, tier: TierId): boolean {
  return rule.kind === 'min' ? tierRank(tier) >= tierRank(rule.tier) : rule.tiers.includes(tier);
}

/** The lowest tier that unlocks a rule, for upgrade prompts. */
export function unlockingTier(rule: AccessRule): Tier | undefined {
  if (rule.kind === 'min') return TIERS.find((t) => t.id === rule.tier);
  return TIERS.find((t) => rule.tiers.includes(t.id));
}

/** Plain words for a rule: "Everyone", "Talent and up", "Talent and Studio". */
export function describeRule(rule: AccessRule): string {
  const name = (id: TierId) => TIERS.find((t) => t.id === id)!.name;
  if (rule.kind === 'min') return rule.tier === 'community' ? 'Everyone' : `${name(rule.tier)} and up`;
  if (!rule.tiers.length) return 'Admins only';
  return rule.tiers.map(name).join(', ');
}

/**
 * What a member can do with a module. The super-admin always has full use, except while viewing the site as a member
 * level (core/viewAs), when the chosen tier decides. People who aren't signed in count as the free tier.
 */
export function accessFor(rule: AccessRule, memberId: string | null, isSuperAdmin: boolean): ModuleAccess {
  if (isSuperAdmin && !viewAsTierFor(memberId)) return 'full';
  const tier = memberId ? tierFor(memberId).id : 'community';
  if (tierAllowed(rule, tier)) return 'full';
  return rule.below;
}

/** A rule the super-admin sent is checked before it's saved. */
export function validRule(rule: AccessRule): boolean {
  const ids = TIERS.map((t) => t.id) as string[];
  if (rule.below !== 'locked' && rule.below !== 'view') return false;
  if (rule.kind === 'min') return ids.includes(rule.tier);
  return rule.kind === 'pick' && Array.isArray(rule.tiers) && rule.tiers.every((t) => ids.includes(t));
}
