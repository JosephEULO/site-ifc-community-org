/**
 * Changing which modules ONE member level opens, without changing what any other level opens (MOD-001).
 *
 * A module's rule (module_access) names the lowest level that opens it ('min') or a pick of levels. What a rule means
 * depends on collective_plus: the ladder while it is off, separate options while it is on (levelRules.ts levelAllows, the same
 * answer as the data service's collectivePlus.js). So a change never edits the rule's wording. It works out which of the
 * five stored levels the rule opens now, under the way in force, flips only the edited level, and saves exactly that set.
 *
 * Collective+ Talent & Creator is not a stored level: it holds Talent and Creator, and with separate options a module opens
 * for it when either of the two opens it. So it can't be changed on its own, and turning a module on or off for Talent or
 * Creator can change it too: that is returned as `alsoTalentCreator` for the screen to say, never done silently. On the
 * ladder a Talent & Creator member counts as Creator.
 */
import { ADMINS_ONLY_MODULES, type AccessModuleId, type AccessRule, type TierId } from './moduleAccess';
import { levelAllows } from './levelRules';

export const STORED_LEVELS: readonly TierId[] = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
/** The levels a Talent & Creator member holds: a main level of Creator, with Talent added. */
export const TALENT_CREATOR_HELD: readonly TierId[] = ['filmmaker', 'talent'];

/** The stored levels a rule opens a module to, under the way in force. */
export const levelsOf = (rule: AccessRule, plusOn: boolean): TierId[] => STORED_LEVELS.filter((id) => levelAllows(rule, [id], plusOn));
const talentCreatorHas = (rule: AccessRule, plusOn: boolean) => levelAllows(rule, TALENT_CREATOR_HELD, plusOn);

/** Sets of levels a "this level and up" rule gives both on the ladder and as separate options, so either wording is the same. */
const SAME_BOTH_WAYS: readonly TierId[] = ['community', 'storyteller', 'studio'];

/** A rule that opens a module to exactly these levels: "and up" where that means the same both ways, else the levels by name. */
export function ruleFor(levels: readonly TierId[], below: AccessRule['below']): AccessRule {
  const tiers = STORED_LEVELS.filter((id) => levels.includes(id));
  const lowest = tiers[0];
  if (lowest && SAME_BOTH_WAYS.includes(lowest) && tiers.length === STORED_LEVELS.length - STORED_LEVELS.indexOf(lowest)) return { kind: 'min', tier: lowest, below };
  return { kind: 'pick', tiers, below };
}

export type LevelChange =
  /** The rule already says this for the level. */
  | { kind: 'same' }
  /** The rule to save. alsoTalentCreator: Talent & Creator gains or loses the module with it. */
  | { kind: 'change'; rule: AccessRule; alsoTalentCreator: boolean }
  /** No level would be left: only Live can be closed to every level; any other module is switched off instead. */
  | { kind: 'lastLevel' };

export function changeForLevel(moduleId: AccessModuleId, rule: AccessRule, level: TierId, opens: boolean, plusOn: boolean): LevelChange {
  const now = levelsOf(rule, plusOn);
  if (now.includes(level) === opens) return { kind: 'same' };
  const next = opens ? [...now, level] : now.filter((id) => id !== level);
  if (!next.length && !(ADMINS_ONLY_MODULES as readonly string[]).includes(moduleId)) return { kind: 'lastLevel' };
  const changed = ruleFor(next, rule.below);
  // On the ladder a Talent & Creator member is a Creator, so Creator's own change is theirs by definition.
  return { kind: 'change', rule: changed, alsoTalentCreator: plusOn && talentCreatorHas(rule, plusOn) !== talentCreatorHas(changed, plusOn) };
}
