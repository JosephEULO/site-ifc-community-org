/**
 * What a level rule gives, as pure functions: the app's copy of the data service's answer (cloudflare/data/src/modules/
 * collectivePlus.js heldAllows and ladderMeets). levels.ts has the hook that uses them for the person signed in.
 */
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
