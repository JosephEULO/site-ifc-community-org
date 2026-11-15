import { describe, expect, it } from 'vitest';
import { buildLabel } from './BuildInfo';

describe('build indicator (Joey, 2026-11-15)', () => {
  it('reads site · version · commit · build time in Eastern', () => {
    expect(buildLabel({ env: 'staging', version: '0.1.0', commit: 'a1b2c3d', builtAt: '2026-11-15T21:52:00Z' })).toBe('Staging · v0.1.0 · a1b2c3d · Nov 15, 4:52 PM ET');
    expect(buildLabel({ env: 'preview', version: '0.1.0', commit: '', builtAt: '2026-07-04T16:05:00Z' })).toBe('Preview · v0.1.0 · Jul 4, 12:05 PM ET');
  });
  it('is baked into every build', () => {
    expect(typeof __BUILD_INFO__.builtAt).toBe('string');
    expect(buildLabel()).toMatch(/v\d+\.\d+\.\d+/);
  });
});
