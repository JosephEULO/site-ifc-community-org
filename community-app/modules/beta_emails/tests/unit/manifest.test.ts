/** beta_emails' manifest and its proposed words: starts off, under Onboarding, no tables of its own, every email checked. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
// @ts-expect-error plain JS of this module's worker, no types
import { BETA_EMAILS } from '../../worker/words.js';
// @ts-expect-error plain JS of this module's worker, no types
import { validateBetaWording } from '../../worker/routes.js';

interface Email { id: string; group: string; words: { subject: string; blocks: Record<string, string> } }

describe('beta_emails manifest', () => {
  it('starts off and folds under Onboarding, with no tables of its own', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('onboarding');
    expect(manifest.tables).toEqual([]);
  });
});

describe('the proposed words', () => {
  it('cover the plan: Founding 2 to 7, A to D, Pilot B0 to B7, phase starts P2 to P4', () => {
    expect((BETA_EMAILS as Email[]).map((m) => m.id)).toEqual(['2', '3', '4', '5', '6', '7', 'A', 'B', 'C', 'D', 'B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'P2', 'P3', 'P4']);
  });
  it('pass the same checks every saved draft passes', () => {
    for (const m of BETA_EMAILS as Email[]) expect(validateBetaWording(m.id, m.words.subject, m.words.blocks), m.id).toEqual([]);
  });
  it('say Pilot, never beta, and never call Collective+ a paid membership', () => {
    for (const m of BETA_EMAILS as Email[]) {
      const all = [m.words.subject, ...Object.values(m.words.blocks)].join(' ');
      expect(all, m.id).not.toMatch(/\bbeta\b/i);
      expect(all, m.id).not.toMatch(/paid membership/i);
    }
  });
});
