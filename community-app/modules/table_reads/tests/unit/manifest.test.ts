/** table_reads's manifest: starts off, folds under Events, Talent, Creator and Studio, its three tables in its block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';

const rule: LevelRule = { kind: 'pick', tiers: ['talent', 'filmmaker', 'studio'], below: 'view' };

describe('table_reads manifest', () => {
  it('starts off under Events and names its tables and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('events');
    expect(manifest.group).toBe('rooms_events');
    expect(manifest.level).toEqual({ pick: ['talent', 'creator', 'studio'], below: 'view' });
    expect(manifest.tables).toEqual(['table_reads', 'table_read_roles', 'table_read_signups']);
    expect(manifest.migrations.block).toEqual([260, 269]);
  });

  it('lets Talent, Creator and Studio in and gives Community and Emerging a look only', () => {
    for (const plusOn of [false, true]) {
      expect(levelAllows(rule, ['community'], plusOn)).toBe(false);
      expect(levelAllows(rule, ['storyteller'], plusOn)).toBe(false);
      expect(levelAllows(rule, ['talent'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['filmmaker'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['studio'], plusOn)).toBe(true);
    }
  });
});
