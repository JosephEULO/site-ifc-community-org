// Collective+ names (owner, Dec 18, 2026): the paid levels are called Collective+ Emerging, Talent and Creator only while
// the collective_plus switch is on; Community Member and Studio keep their names; off, every name is as before.
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { TIERS, tierName } from './tiers';

const name = (id: (typeof TIERS)[number]['id']) => TIERS.find((t) => t.id === id)!.name;

describe('Collective+ names', () => {
  afterEach(() => adminStore.replaceModules({ collective_plus: false }));

  it('starts off, with the earlier names', () => {
    expect(adminStore.isModuleSwitchOn('collective_plus')).toBe(false);
    expect(name('storyteller')).toBe('Emerging Storyteller');
    expect(name('filmmaker')).toBe('Filmmaker');
  });

  it('on: the paid levels take their Collective+ names', () => {
    adminStore.replaceModules({ collective_plus: true });
    expect(name('storyteller')).toBe('Collective+ Emerging');
    expect(name('talent')).toBe('Collective+ Talent');
    expect(tierName('filmmaker')).toBe('Collective+ Creator');
    expect(name('community')).toBe('Community Member');
    expect(name('studio')).toBe('Studio');
  });
});
