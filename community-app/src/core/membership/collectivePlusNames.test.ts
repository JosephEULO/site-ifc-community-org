// Collective+ names (owner, Dec 18, 2026; PLUS-001): the levels are Community (free), Collective+ Emerging,
// Collective+ Talent, Collective+ Creator, Collective+ Talent & Creator and Studio, whatever the collective_plus
// switch says. The stored ids stay as they were (storyteller, filmmaker); the switch only changes how levels include
// each other (see moduleAccess and the ladder tests).
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { TIERS, talentCreatorName, tierName } from './tiers';

const name = (id: (typeof TIERS)[number]['id']) => TIERS.find((t) => t.id === id)!.name;

describe('Collective+ names', () => {
  afterEach(() => adminStore.replaceModules({ collective_plus: false }));

  it('uses the final names with the switch off', () => {
    expect(adminStore.isModuleSwitchOn('collective_plus')).toBe(false);
    expect(name('community')).toBe('Community');
    expect(name('storyteller')).toBe('Collective+ Emerging');
    expect(name('talent')).toBe('Collective+ Talent');
    expect(name('filmmaker')).toBe('Collective+ Creator');
    expect(name('studio')).toBe('Studio');
    expect(talentCreatorName()).toBe('Collective+ Talent & Creator');
  });

  it('uses the same names with the switch on', () => {
    adminStore.replaceModules({ collective_plus: true });
    expect(tierName('storyteller')).toBe('Collective+ Emerging');
    expect(tierName('filmmaker')).toBe('Collective+ Creator');
    expect(name('community')).toBe('Community');
  });

  it('never shows an old level name', () => {
    for (const on of [false, true]) {
      adminStore.replaceModules({ collective_plus: on });
      const all = TIERS.map((t) => t.name).join(' | ');
      expect(all).not.toMatch(/Storyteller|Filmmaker|Community Member/);
    }
  });
});
