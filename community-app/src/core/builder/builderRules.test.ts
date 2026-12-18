/** The app's copy of the Beta Builder rules matches the data service's (cloudflare/data/src/modules/builder.js). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAILY_CAP, LEVELS, MAX_FREE_MONTHS, PARTICIPATION, PARTICIPATION_LOOKBACK_DAYS, POINTS, UPVOTE_CAP } from './types';

const worker = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/builder.js'), 'utf8');

describe('Beta Builder rules', () => {
  it('points per reason match', () => {
    for (const [reason, points] of Object.entries(POINTS)) expect(worker).toMatch(new RegExp(`\\b${reason}: ${points},`));
  });
  it('caps match', () => {
    expect(worker).toContain(`export const UPVOTE_CAP = ${UPVOTE_CAP};`);
    expect(worker).toContain(`export const DAILY_CAP = ${DAILY_CAP};`);
    expect(worker).toContain(`export const MAX_FREE_MONTHS = ${MAX_FREE_MONTHS};`);
    expect(worker).toContain(`export const PARTICIPATION_LOOKBACK_DAYS = ${PARTICIPATION_LOOKBACK_DAYS};`);
  });
  it('participation points and caps per day match', () => {
    for (const [reason, p] of Object.entries(PARTICIPATION)) expect(worker).toContain(`${reason}: { points: ${p.points}, perDay: ${p.perDay} },`);
  });
  it('paid membership is earned: each level is N months of a paid tier, 12 months at most in all', () => {
    expect(LEVELS.reduce((n, l) => n + l.months, 0)).toBeLessThanOrEqual(MAX_FREE_MONTHS);
    for (const l of LEVELS) expect(['storyteller', 'talent', 'filmmaker', 'studio']).toContain(l.tier);
  });
  it('levels, perks and rewards match', () => {
    for (const l of LEVELS) {
      expect(worker).toContain(`{ id: '${l.id}', points: ${l.points}, perks: [${l.perks.map((p) => `'${p}'`).join(', ')}], tier: '${l.tier}', months: ${l.months} }`);
    }
  });
});
