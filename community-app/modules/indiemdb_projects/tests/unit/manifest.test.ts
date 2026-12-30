/** indiemdb_projects' manifest: off, under the connector, for Creator (and Studio), its two tables in its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';

const rule: LevelRule = { kind: 'pick', tiers: ['filmmaker', 'studio'], below: 'view' };

describe('indiemdb_projects manifest', () => {
  it('starts off, folds under the connector and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect([manifest.kind, manifest.parent]).toEqual(['feature', 'indiemdb_connector']);
    expect(manifest.level).toEqual({ pick: ['creator', 'studio'], below: 'view' });
    expect(manifest.tables).toEqual(['indiemdb_projects_published', 'indiemdb_projects_credits']);
    expect(manifest.migrations.block).toEqual([350, 359]);
  });

  it('lets Creator and Studio in, and not Talent, with separate options on', () => {
    expect(levelAllows(rule, ['talent'], true)).toBe(false);
    expect(levelAllows(rule, ['filmmaker'], true)).toBe(true);
    expect(levelAllows(rule, ['studio'], true)).toBe(true);
  });
});
