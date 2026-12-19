// The app's teen rules match the data service's word for word (TEEN-001 module 01).
import { describe, expect, it } from 'vitest';
import * as app from '@/core/teen/teenRules';
// @ts-expect-error plain JS module from the data service
import * as worker from '../../../cloudflare/data/src/rules/teen.js';

const CONTEXTS = [
  {}, { staff: true }, { vetted: true }, { vetted: true, sharedTeenSpace: true },
  { audience: 'teens', hasAlcohol: false, online: true }, { audience: 'all_ages', hasAlcohol: false, online: false },
  { audience: 'all_ages', hasAlcohol: false, online: false, guardianConfirmed: true }, { audience: 'adults', hasAlcohol: true },
  { audience: 'teens' }, { spaceKind: 'teen' }, { spaceKind: 'teen', vetted: true }, { spaceKind: 'lounge' },
] as const;
const BANDS = [...app.AGE_BANDS, 'unknown', undefined];

describe('teen rules', () => {
  it('lists the same bands, actions and prerequisites', () => {
    expect([...app.AGE_BANDS]).toEqual([...worker.AGE_BANDS]);
    expect([...app.TEEN_ACTIONS]).toEqual([...worker.TEEN_ACTIONS]);
    expect([...app.TEEN_PREREQUISITES]).toEqual([...worker.TEEN_PREREQUISITES]);
  });

  it('gives the same answer as the data service for every action, band pair and context', () => {
    for (const action of [...app.TEEN_ACTIONS, 'not_an_action']) {
      for (const a of BANDS) for (const t of BANDS) for (const ctx of CONTEXTS) {
        expect(app.teenRule(action, a, t, ctx)).toEqual(worker.teenRule(action, a, t, ctx));
      }
    }
  });

  it('keeps adults and teens out of each other’s private messages and fails closed on unknown bands', () => {
    expect(app.teenRule('message', 'adult', 'teen').allowed).toBe(false);
    expect(app.teenRule('message', 'adult', 'mystery').allowed).toBe(false);
    expect(app.normalizeBand(undefined)).toBe('adult');
    expect(app.isTeenBand('mystery')).toBe(true);
  });
});
