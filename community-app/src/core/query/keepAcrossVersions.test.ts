import { describe, expect, it } from 'vitest';
import { keepAcrossVersions } from './keepAcrossVersions';

describe('keepAcrossVersions', () => {
  it('keeps the last answer when only the version moved, and starts fresh otherwise', () => {
    const keep = keepAcrossVersions(['spaces', 'maya', 3]);
    expect(keep(['old'], { queryKey: ['spaces', 'maya', 2] })).toEqual(['old']);
    expect(keep(['old'], { queryKey: ['spaces', 'sam', 2] })).toBeUndefined();
    expect(keep(['old'], undefined)).toBeUndefined();
  });
});
