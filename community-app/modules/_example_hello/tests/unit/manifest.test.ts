/** example_hello's manifest: starts off, test-only, Emerging and up, its one table in its test-only block. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';

const rule: LevelRule = { kind: 'min', tier: 'storyteller', below: 'locked' }; // module.json's { "min": "emerging" }

describe('example_hello manifest', () => {
  it('starts off, is a test-only sample and names its table and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.sample).toBe(true);
    expect(manifest.level).toEqual({ min: 'emerging', below: 'locked' });
    expect(manifest.tables).toEqual(['example_hello_greetings']);
    expect(manifest.migrations.block).toEqual([9900, 9909]);
  });

  it('lets Emerging and up in, on the ladder and with separate options alike', () => {
    for (const plusOn of [false, true]) {
      expect(levelAllows(rule, ['community'], plusOn)).toBe(false);
      expect(levelAllows(rule, ['storyteller'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['talent'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['filmmaker'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['studio'], plusOn)).toBe(true);
    }
  });
});
