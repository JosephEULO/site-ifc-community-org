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
import { memberAccess } from './memberAccess';
import { extrasFor, tierFor } from './tiers';
import { levelAccess, type LevelAccess } from './levelRules';
import type { LevelRule } from '../modules/kitTypes';

export { levelAccess, levelAllows, type LevelAccess } from './levelRules';

/**
 * The viewer's access under a rule. The Super Admin has full use, except while viewing the site as a level; visitors
 * count as Community. The app knows the Talent a paid Talent & Creator path adds (extrasFor, in the preview), not the
 * extras a Super Admin gives: the data service still lets a member with an extra in (and the screen then shows what it
 * returns).
 */
export function useLevel(rule: LevelRule): LevelAccess {
  const { viewer } = useViewer();
  const id = viewer.member?.id ?? null;
  // With the Member levels editor on, the levels the data service says this member holds (memberAccess.ts).
  if (adminStore.isModuleOn('member_levels_editor')) return memberAccess(rule, id, isSuperAdmin(viewer));
  if (isSuperAdmin(viewer) && !viewAsTierFor(id)) return 'full';
  const tier = id ? tierFor(id).id : 'community';
  return levelAccess(rule, id ? [tier, ...extrasFor(id)] : [tier], adminStore.isModuleOn('collective_plus'));
}
