/** learning_paths' manifest and its step links. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { levelAllows, type LevelRule } from '@/core/public';
import { stepHref } from '../../client/api';

const rule: LevelRule = { kind: 'min', tier: 'storyteller', below: 'locked' }; // module.json's { "min": "emerging" }

describe('learning_paths manifest', () => {
  it('starts off, folds under Lab applications and owns its four tables in block 0200–0209', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('lab_applications');
    expect(manifest.level).toEqual({ min: 'emerging', below: 'locked' });
    expect(manifest.migrations.block).toEqual([200, 209]);
    expect(manifest.tables).toEqual(['learning_paths', 'learning_path_steps', 'learning_path_progress', 'learning_path_step_done']);
  });

  it('lets Emerging and up in, and keeps Community out', () => {
    for (const plusOn of [false, true]) {
      expect(levelAllows(rule, ['community'], plusOn)).toBe(false);
      for (const tier of ['storyteller', 'talent', 'filmmaker', 'studio'] as const) expect(levelAllows(rule, [tier], plusOn)).toBe(true);
    }
  });
});

describe('stepHref', () => {
  it('opens what a step points at, and nothing for a lesson', () => {
    expect(stepHref({ kind: 'event', title: 'x', refId: 'e1' })).toBe('/events/e1');
    expect(stepHref({ kind: 'challenge', title: 'x', refId: 'c 1' })).toBe('/challenges/c%201');
    expect(stepHref({ kind: 'resource', title: 'x', refId: 'r1' })).toBe('/resources?item=r1');
    expect(stepHref({ kind: 'video', title: 'x', url: 'https://vimeo.com/1' })).toBe('https://vimeo.com/1');
    expect(stepHref({ kind: 'lesson', title: 'x', body: 'Read this' })).toBeNull();
  });
});
