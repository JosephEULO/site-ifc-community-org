/** mentorship's manifest and its small helpers. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';
import { splitList } from '../../client/api';

const rule: LevelRule = { kind: 'min', tier: 'storyteller', below: 'locked' };

describe('mentorship manifest', () => {
  it('starts off, is its own module and owns its five tables in block 0210–0219', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('module');
    expect(manifest.parent).toBeNull();
    expect(manifest.level).toEqual({ min: 'emerging', below: 'locked' });
    expect(manifest.migrations.block).toEqual([210, 219]);
    expect(manifest.tables).toEqual(['mentor_profiles', 'mentorship_requests', 'mentorships', 'mentorship_messages', 'mentorship_reports']);
  });

  it('serves Emerging and Talent alike (one module for both), and keeps Community out', () => {
    for (const plusOn of [false, true]) {
      expect(levelAllows(rule, ['community'], plusOn)).toBe(false);
      expect(levelAllows(rule, ['storyteller'], plusOn)).toBe(true);
      expect(levelAllows(rule, ['talent'], plusOn)).toBe(true);
    }
  });
});

describe('splitList', () => {
  it('tidies a comma list', () => {
    expect(splitList(' directing, producing,,directing , editing ')).toEqual(['directing', 'producing', 'editing']);
    expect(splitList('a,b,c', 2)).toEqual(['a', 'b']);
  });
});
