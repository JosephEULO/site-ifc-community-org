/** The data service's copy of the role colours (cloudflare/data/src/roleRing.js) must match the app's defaults. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUPS, DEFAULT_RULES, NO_ROLE_COLOR } from './defaults';
// @ts-expect-error plain JS module of the data service, no types
import { RING_GROUPS, RING_RULES, NO_ROLE_RING } from '../../../cloudflare/data/src/roleRing.js';

describe('role colours on the data service', () => {
  it('uses the same groups, rules and gray as the app (update roleRing.js when defaults.ts changes)', () => {
    expect(RING_GROUPS).toEqual(DEFAULT_GROUPS.map((g) => ({ id: g.id, color: g.color })));
    expect(RING_RULES).toEqual(DEFAULT_RULES);
    expect(NO_ROLE_RING).toBe(NO_ROLE_COLOR);
  });
});
