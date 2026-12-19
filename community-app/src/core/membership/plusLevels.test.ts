// PLUS-001: levels in Admin › Modules. Every module has a level; with Collective+ levels off a kit module's level reads the
// ladder exactly as the older modules' rules do, and the owner's saved level replaces the module.json one.
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, getModuleAccessRule, setModuleAccess } from '@/core/api/mockApi';
import { levelAllows } from './levels';
import { defaultAccess, isAccessModule, isKitAccessModule, tierAllowed, type AccessRule, type TierId } from './moduleAccess';
import { KIT_IN_BUILD } from '../modules/kit';

const LEVELS: TierId[] = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const RULES: AccessRule[] = [
  { kind: 'min', tier: 'community', below: 'locked' }, { kind: 'min', tier: 'storyteller', below: 'view' },
  { kind: 'min', tier: 'talent', below: 'locked' }, { kind: 'min', tier: 'filmmaker', below: 'locked' },
  { kind: 'min', tier: 'studio', below: 'view' }, { kind: 'pick', tiers: ['talent', 'studio'], below: 'locked' },
  { kind: 'pick', tiers: [], below: 'locked' },
];

describe('module levels (PLUS-001)', () => {
  afterEach(() => { adminStore.replaceModuleAccess({}); adminStore.replaceModules({ collective_plus: false }); });

  it('switch off: a kit module’s level gives the same answer as the older modules’ rule, for every level and rule', () => {
    for (const rule of RULES) for (const level of LEVELS) {
      expect(levelAllows(rule, [level], false), `${level} ${JSON.stringify(rule)}`).toBe(tierAllowed(rule, level));
    }
  });

  it('switch on: Talent and Creator are separate, Emerging is the base, Studio has all', () => {
    const talentUp: AccessRule = { kind: 'min', tier: 'talent', below: 'locked' };
    expect(levelAllows(talentUp, ['filmmaker'], true)).toBe(false);
    expect(levelAllows(talentUp, ['talent'], true)).toBe(true);
    expect(levelAllows(talentUp, ['studio'], true)).toBe(true);
    expect(levelAllows({ kind: 'min', tier: 'filmmaker', below: 'locked' }, ['talent', 'filmmaker'], true)).toBe(true);
  });

  it('every module with a level setting is an older module or a kit module, and kit modules start from module.json', () => {
    for (const m of KIT_IN_BUILD) {
      expect(isAccessModule(m.id)).toBe(true);
      expect(isKitAccessModule(m.id)).toBe(true);
      expect(defaultAccess(m.id)).toEqual(m.rule);
      expect(getModuleAccessRule(m.id)).toEqual(m.rule);
    }
    expect(isAccessModule('lab_applications')).toBe(false);
  });

  it('the owner’s level for a kit module is saved, read back and logged; setting it leaves the switch off', async () => {
    const id = 'example_hello' as const;
    const rule: AccessRule = { kind: 'min', tier: 'filmmaker', below: 'view' };
    const r = await setModuleAccess(buildViewer('m-joseph'), id, rule);
    expect(r).toEqual({ ok: true, value: rule });
    expect(getModuleAccessRule(id)).toEqual(rule);
    expect(adminStore.isModuleSwitchOn(id)).toBe(false);
    expect(adminStore.audit().some((a) => a.summary === 'Changed who can use Example hello')).toBe(true);
    expect((await setModuleAccess(buildViewer('m-maya'), id, rule)).ok).toBe(false);
  });
});
