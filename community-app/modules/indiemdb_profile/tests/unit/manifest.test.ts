/** indiemdb_profile's manifest: off, under the connector, for Talent and Creator (and Studio), its one table in its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';

const rule: LevelRule = { kind: 'pick', tiers: ['talent', 'filmmaker', 'studio'], below: 'view' };

describe('indiemdb_profile manifest', () => {
  it('starts off, folds under the connector and names its table and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect([manifest.kind, manifest.parent]).toEqual(['feature', 'indiemdb_connector']);
    expect(manifest.level).toEqual({ pick: ['talent', 'creator', 'studio'], below: 'view' });
    expect(manifest.tables).toEqual(['indiemdb_profile_publish']);
    expect(manifest.migrations.block).toEqual([340, 349]);
  });

  it('lets Talent, Creator and Studio in with separate options on', () => {
    expect(levelAllows(rule, ['community'], true)).toBe(false);
    expect(levelAllows(rule, ['storyteller'], true)).toBe(false);
    for (const tier of ['talent', 'filmmaker', 'studio'] as const) expect(levelAllows(rule, [tier], true)).toBe(true);
  });
});
