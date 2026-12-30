/**
 * What a member can do under a module's rule while the Member levels editor is on (MOD-001): the same answer as the data
 * service, by the levels it says they hold and the way in force (the ladder, or separate options with collective_plus).
 *
 * Without the editor the app's page gate stays as it always was (moduleAccess.ts accessFor): one level, on the ladder. On the
 * live site that level is Community for everyone, since no member's level reached the app; so a page opened to a paid level
 * would have stayed locked on screen for the members who have it. ModuleSync reads the signed-in member's own levels
 * (setMyLevels), and the preview uses its own. The data service decides every read and change either way.
 */
import { adminStore } from '../api/adminStore';
import { viewAsTierFor } from '../viewAs';
import { accessFor, type AccessRule, type TierId } from './moduleAccess';
import { levelAccess, type LevelAccess } from './levelRules';
import type { LevelRule } from '../modules/kitTypes';
import { extrasFor, tierFor } from './tiers';

let mine: { memberId: string; held: readonly TierId[] } | null = null;
/** The levels the data service says the signed-in member holds: the main one first, then any added to it. */
export function setMyLevels(memberId: string | null, held: readonly TierId[] = []) {
  mine = memberId && held.length ? { memberId, held } : null;
}

export function memberAccess(rule: LevelRule, memberId: string | null, isSuperAdmin: boolean): LevelAccess {
  if (!adminStore.isModuleOn('member_levels_editor')) return accessFor(rule as AccessRule, memberId, isSuperAdmin);
  const viewing = viewAsTierFor(memberId);
  if (isSuperAdmin && !viewing) return 'full';
  const held: readonly TierId[] = viewing ? [viewing] : !memberId ? ['community'] : mine?.memberId === memberId ? mine.held : [tierFor(memberId).id, ...extrasFor(memberId)];
  return levelAccess(rule, held, adminStore.isModuleOn('collective_plus'));
}
