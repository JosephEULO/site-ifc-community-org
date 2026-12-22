/**
 * Member-level rules for kit modules (KIT-001), the app's side of the data service's requireLevel
 * (cloudflare/data/src/entitlements.js). The data service decides; this only chooses what a screen shows.
 *
 * While the collective_plus switch is off a rule reads the ladder, as every module always has: each level includes the ones
 * below it. While it is on (owner, Dec 18, 2026: "Separate options"), Talent and Creator are separate, Emerging is the base
 * both build on, and Studio includes everything: the same answer as collectivePlus.js heldAllows.
 */
import { useViewer } from '../auth/useViewer';
import { adminStore } from '../api/adminStore';
import { isSuperAdmin } from '../permissions';
import { viewAsTierFor } from '../viewAs';
import { extrasFor, tierFor } from './tiers';
import type { LevelId, LevelRule } from '../modules/kitTypes';

export type LevelAccess = 'full' | 'view' | 'locked';

const LADDER: readonly LevelId[] = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const rank = (t: LevelId) => LADDER.indexOf(t);

/** Separate options: whether any level held gives what `needed` asks for. */
function heldMeets(held: readonly LevelId[], needed: LevelId): boolean {
  if (needed === 'community' || held.includes('studio')) return true;
  if (needed === 'storyteller') return held.some((t) => rank(t) > 0);
  if (needed === 'talent' || needed === 'filmmaker') return held.includes(needed);
  return false;
}

/**
 * Whether the levels a member holds pass a rule. `held` is their main level first, then any Collective+ extras; with
 * collective_plus off only the main level counts, on the ladder.
 */
export function levelAllows(rule: LevelRule, held: readonly LevelId[], plusOn: boolean): boolean {
  const main = held[0] ?? 'community';
  if (!plusOn) return rule.kind === 'min' ? rank(main) >= rank(rule.tier) : rule.tiers.includes(main);
  const all = held.length ? held : (['community'] as const);
  return rule.kind === 'min' ? heldMeets(all, rule.tier) : all.some((t) => rule.tiers.includes(t));
}

/** What a rule gives: full use, a look only, or nothing. */
export function levelAccess(rule: LevelRule, held: readonly LevelId[], plusOn: boolean): LevelAccess {
  return levelAllows(rule, held, plusOn) ? 'full' : rule.below;
}

/**
 * The viewer's access under a rule. The Super Admin has full use, except while viewing the site as a level; visitors
 * count as Community. The app knows the Talent a paid Talent & Creator path adds (extrasFor, in the preview), not the
 * extras a Super Admin gives: the data service still lets a member with an extra in (and the screen then shows what it
 * returns).
 */
export function useLevel(rule: LevelRule): LevelAccess {
  const { viewer } = useViewer();
  const id = viewer.member?.id ?? null;
  if (isSuperAdmin(viewer) && !viewAsTierFor(id)) return 'full';
  const tier = id ? tierFor(id).id : 'community';
  return levelAccess(rule, id ? [tier, ...extrasFor(id)] : [tier], adminStore.isModuleOn('collective_plus'));
}
