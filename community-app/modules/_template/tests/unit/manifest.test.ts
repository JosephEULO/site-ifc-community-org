/** template_module's manifest: starts off, says who can use it. (Unit tests for the module's own logic go here too.) */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';

describe('template_module manifest', () => {
  it('starts off and has a member level', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.level).toBeTruthy();
  });
});
