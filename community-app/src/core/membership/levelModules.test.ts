/** Every rule, every level, both ways: changing one level never changes another (MOD-001). */
import { describe, expect, it } from 'vitest';
import type { AccessRule, TierId } from './moduleAccess';
import { levelAllows } from './levelRules';
import { changeForLevel, levelsOf, ruleFor, STORED_LEVELS, TALENT_CREATOR_HELD } from './levelModules';
// @ts-expect-error plain JavaScript, no types
import { heldAllows, LADDER, ladderMeets } from '../../../cloudflare/data/src/modules/collectivePlus.js';

const picks: TierId[][] = Array.from({ length: 32 }, (_, n) => STORED_LEVELS.filter((_l, i) => n & (1 << i)));
const RULES: AccessRule[] = (['locked', 'view'] as const).flatMap((below) => [
  ...STORED_LEVELS.map((tier): AccessRule => ({ kind: 'min', tier, below })),
  ...picks.map((tiers): AccessRule => ({ kind: 'pick', tiers, below })),
]);
/** The data service's own answer, so the maths is checked against what decides, not only against the app's copy. */
const service = (rule: AccessRule, held: readonly TierId[], plusOn: boolean): boolean => plusOn ? heldAllows([...held], rule)
  : rule.kind === 'min' ? ladderMeets(held[0]!, rule.tier) : rule.tiers.includes(held[0]!);

describe.each([['the ladder (collective_plus off)', false], ['separate options (collective_plus on)', true]] as const)('%s', (_n, plusOn) => {
  it('changes only the edited level, for every rule', () => {
    expect([...LADDER]).toEqual([...STORED_LEVELS]);
    let changes = 0;
    for (const rule of RULES) for (const level of STORED_LEVELS) for (const opens of [true, false]) {
      const had = levelAllows(rule, [level], plusOn);
      expect(service(rule, [level], plusOn)).toBe(had);
      const r = changeForLevel('jobs', rule, level, opens, plusOn);
      if (had === opens) { expect(r.kind).toBe('same'); continue; }
      if (r.kind === 'lastLevel') { expect(levelsOf(rule, plusOn)).toEqual([level]); continue; }
      if (r.kind !== 'change') throw new Error('expected a change');
      changes += 1;
      expect(r.rule.below).toBe(rule.below);
      expect(service(r.rule, [level], plusOn)).toBe(opens);
      for (const other of STORED_LEVELS.filter((x) => x !== level)) {
        expect(service(r.rule, [other], plusOn), `${JSON.stringify(rule)}: ${level} ${opens}, ${other}`).toBe(service(rule, [other], plusOn));
      }
      // Talent & Creator: either unchanged, or said out loud. On the ladder it is Creator.
      const both = service(rule, TALENT_CREATOR_HELD, plusOn) !== service(r.rule, TALENT_CREATOR_HELD, plusOn);
      if (plusOn) expect(r.alsoTalentCreator).toBe(both);
      else { expect(r.alsoTalentCreator).toBe(false); expect(both).toBe(level === 'filmmaker'); }
      if (level !== 'talent' && level !== 'filmmaker') expect(both).toBe(false);
    }
    expect(changes).toBeGreaterThan(300);
  });
});

it('keeps Creator out of a Talent and up module when separate options are on, and says when Talent & Creator changes', () => {
  const talentUp: AccessRule = { kind: 'min', tier: 'talent', below: 'view' };
  // Separate options: Creator doesn't open it today, so adding Emerging must not give it to Creator.
  expect(changeForLevel('talent', talentUp, 'storyteller', true, true)).toEqual({ kind: 'change', rule: { kind: 'pick', tiers: ['storyteller', 'talent', 'studio'], below: 'view' }, alsoTalentCreator: false });
  // The ladder: Creator does open it today, and keeps it.
  expect(changeForLevel('talent', talentUp, 'storyteller', true, false)).toEqual({ kind: 'change', rule: { kind: 'min', tier: 'storyteller', below: 'view' }, alsoTalentCreator: false });
  expect(changeForLevel('talent', talentUp, 'talent', false, true)).toEqual({ kind: 'change', rule: { kind: 'min', tier: 'studio', below: 'view' }, alsoTalentCreator: true });
});

it('leaves admins only alone until a level is ticked, and only Live can go back to it', () => {
  const admins: AccessRule = { kind: 'pick', tiers: [], below: 'locked' };
  expect(changeForLevel('live', admins, 'studio', false, true)).toEqual({ kind: 'same' });
  expect(changeForLevel('live', admins, 'filmmaker', true, false)).toEqual({ kind: 'change', rule: { kind: 'pick', tiers: ['filmmaker'], below: 'locked' }, alsoTalentCreator: false });
  const one: AccessRule = { kind: 'pick', tiers: ['talent'], below: 'locked' };
  expect(changeForLevel('live', one, 'talent', false, true)).toEqual({ kind: 'change', rule: admins, alsoTalentCreator: true });
  expect(changeForLevel('jobs', one, 'talent', false, true)).toEqual({ kind: 'lastLevel' });
});

it('writes "and up" only where it means the same both ways', () => {
  expect(ruleFor(STORED_LEVELS, 'locked')).toEqual({ kind: 'min', tier: 'community', below: 'locked' });
  expect(ruleFor(['talent', 'filmmaker', 'studio'], 'locked')).toEqual({ kind: 'pick', tiers: ['talent', 'filmmaker', 'studio'], below: 'locked' });
  for (const tiers of picks) {
    const rule = ruleFor(tiers, 'locked');
    expect(levelsOf(rule, false)).toEqual(tiers);
    expect(levelsOf(rule, true)).toEqual(tiers);
  }
});
